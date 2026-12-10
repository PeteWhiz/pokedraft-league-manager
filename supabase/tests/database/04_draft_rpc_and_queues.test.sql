-- ============================================================================
-- pgTAP Suite 04: Draft War Room RPC, Snipe Compaction & Queue Blindness
-- Coverage: Milestone A4 (commit_draft_pick & draft_queues RLS parity)
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(9);

-- ----------------------------------------------------------------------------
-- Fixture Setup
--   Coach A (Regular Coach, Pick #1): 00000000-0000-0000-0000-000000000411
--   Coach B (Regular Coach, Pick #2): 00000000-0000-0000-0000-000000000412
--   Comm  C (Playing Comm, Pick #3):  00000000-0000-0000-0000-000000000413
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000411', 'authenticated', 'authenticated', 'dft_coach_a@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000412', 'authenticated', 'authenticated', 'dft_coach_b@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000413', 'authenticated', 'authenticated', 'dft_comm_c@pdlm.test',  '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000411', 'dft_coach_a', 'Draft Coach A'),
  ('00000000-0000-0000-0000-000000000412', 'dft_coach_b', 'Draft Coach B'),
  ('00000000-0000-0000-0000-000000000413', 'dft_comm_c',  'Playing Comm C');

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status)
VALUES (
  '00000000-0000-0000-0000-000000000421',
  'qa-draft-rpc-league',
  'QA Draft RPC League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000413',
  'drafting'
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name, draft_budget_remaining)
VALUES
  ('00000000-0000-0000-0000-000000000431', '00000000-0000-0000-0000-000000000421', '00000000-0000-0000-0000-000000000411', 'coach',        TRUE, 'Alpha', 100),
  ('00000000-0000-0000-0000-000000000432', '00000000-0000-0000-0000-000000000421', '00000000-0000-0000-0000-000000000412', 'coach',        TRUE, 'Beta',  100),
  ('00000000-0000-0000-0000-000000000433', '00000000-0000-0000-0000-000000000421', '00000000-0000-0000-0000-000000000413', 'commissioner', TRUE, 'Gamma', 100);

INSERT INTO public.draft_sessions (
  id, league_id, draft_type, status, total_rounds, pick_timer_seconds,
  current_pick_number, current_turn_member_id, turn_expires_at, draft_order
)
VALUES (
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000421',
  'snake',
  'live',
  10,
  120,
  1,
  '00000000-0000-0000-0000-000000000431',
  NOW() + interval '2 minutes',
  '["00000000-0000-0000-0000-000000000431","00000000-0000-0000-0000-000000000432","00000000-0000-0000-0000-000000000433"]'::jsonb
);

-- Coach B queues Incineroar (#1) and Rillaboom (#2)
INSERT INTO public.draft_queues (draft_session_id, league_id, member_id, user_id, species_id, rank_order)
VALUES
  ('00000000-0000-0000-0000-000000000441', '00000000-0000-0000-0000-000000000421', '00000000-0000-0000-0000-000000000432', '00000000-0000-0000-0000-000000000412', '30000000-0000-0000-0000-000000000001', 1),
  ('00000000-0000-0000-0000-000000000441', '00000000-0000-0000-0000-000000000421', '00000000-0000-0000-0000-000000000432', '00000000-0000-0000-0000-000000000412', '30000000-0000-0000-0000-000000000002', 2);

-- 1. Out-of-turn coach (Coach B) rejected
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000412';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000412","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.commit_draft_pick(
      '00000000-0000-0000-0000-000000000441',
      '30000000-0000-0000-0000-000000000001',
      20,
      'S',
      2,
      '00000000-0000-0000-0000-000000000433',
      NOW() + interval '2 minutes',
      FALSE
    );
  $$,
  '42501',
  NULL,
  'QA-DFT-RPC-01: Out-of-turn coach cannot submit a draft pick'
);
RESET ROLE;

-- 2. Over-budget pick rejected
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000411';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000411","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.commit_draft_pick(
      '00000000-0000-0000-0000-000000000441',
      '30000000-0000-0000-0000-000000000001',
      150,
      'S',
      2,
      '00000000-0000-0000-0000-000000000432',
      NOW() + interval '2 minutes',
      FALSE
    );
  $$,
  '22023',
  NULL,
  'QA-DFT-RPC-02: Over-budget draft pick is rejected cleanly'
);
RESET ROLE;

-- 3. On-the-clock Coach A picks Incineroar (20 pts) -> snipes Coach B (#1)
CREATE TEMP TABLE _qa_commit_res (
  pick_id uuid,
  pick_number int,
  round_number int,
  sniped_count int,
  remaining_budget int,
  session_status text
);

DO $$
DECLARE
  v_row record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000411', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000411","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT * INTO v_row
  FROM public.commit_draft_pick(
    '00000000-0000-0000-0000-000000000441',
    '30000000-0000-0000-0000-000000000001',
    20,
    'S',
    2,
    '00000000-0000-0000-0000-000000000432',
    NOW() + interval '2 minutes',
    FALSE
  );
  EXECUTE 'RESET ROLE';

  INSERT INTO _qa_commit_res VALUES (
    v_row.pick_id, v_row.pick_number, v_row.round_number,
    v_row.sniped_count, v_row.remaining_budget, v_row.session_status
  );
END;
$$;

SELECT is((SELECT pick_number FROM _qa_commit_res), 1, 'QA-DFT-RPC-03: Commit records pick_number = 1');
SELECT is((SELECT sniped_count FROM _qa_commit_res), 1, 'QA-DFT-RPC-04: Commit detects 1 sniped queue without leaking queue owner');
SELECT is((SELECT remaining_budget FROM _qa_commit_res), 80, 'QA-DFT-RPC-05: Coach A budget decremented from 100 to 80');

SELECT is(
  (SELECT current_turn_member_id FROM public.draft_sessions WHERE id = '00000000-0000-0000-0000-000000000441'),
  '00000000-0000-0000-0000-000000000432'::uuid,
  'QA-DFT-RPC-06: Draft session advances turn to Coach B'
);

SELECT is(
  (
    SELECT rank_order
    FROM public.draft_queues
    WHERE draft_session_id = '00000000-0000-0000-0000-000000000441'
      AND member_id = '00000000-0000-0000-0000-000000000432'
      AND species_id = '30000000-0000-0000-0000-000000000002'
  ),
  1,
  'QA-DFT-RPC-07: Remaining queued species (Rillaboom) re-compacts cleanly to rank_order = 1'
);

SELECT is(
  (
    SELECT COUNT(*)::int FROM public.league_audit_logs
    WHERE league_id = '00000000-0000-0000-0000-000000000421'
      AND action = 'draft_pick_submitted'
  ),
  1,
  'QA-DFT-RPC-08: Draft pick writes audit record in league_audit_logs'
);

-- Playing Commissioner C still cannot see Coach B remaining queue
DO $$
DECLARE
  v_seen int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000413', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000413","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT COUNT(*)::int INTO v_seen FROM public.draft_queues WHERE member_id = '00000000-0000-0000-0000-000000000432';
  EXECUTE 'RESET ROLE';
  PERFORM set_config('pdlm.qa_comm_queue_seen', v_seen::text, true);
END;
$$;

SELECT is(
  current_setting('pdlm.qa_comm_queue_seen')::int,
  0,
  'QA-DFT-RPC-09: Playing Commissioner remains blind to Coach B compacted draft_queues'
);

SELECT * FROM finish();

ROLLBACK;
