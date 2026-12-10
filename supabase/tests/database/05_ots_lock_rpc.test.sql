-- ============================================================================
-- pgTAP Suite 05: Open Team Sheet (OTS) Dual-Lock & Simultaneous Reveal RPC
-- Coverage: Milestone B1 (`lock_and_evaluate_ots` + Playing-Comm Blindness)
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(10);

-- Fixture Users:
--   Coach A (Playing Comm): 00000000-0000-0000-0000-000000000511
--   Coach B (Opponent):     00000000-0000-0000-0000-000000000512
--   Coach C (Uninvolved):   00000000-0000-0000-0000-000000000513
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000511', 'authenticated', 'authenticated', 'ots_comm_a@pdlm.test',  '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000512', 'authenticated', 'authenticated', 'ots_coach_b@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000513', 'authenticated', 'authenticated', 'ots_coach_c@pdlm.test', '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000511', 'ots_comm_a',  'OTS Playing Comm A'),
  ('00000000-0000-0000-0000-000000000512', 'ots_coach_b', 'OTS Coach B'),
  ('00000000-0000-0000-0000-000000000513', 'ots_coach_c', 'OTS Uninvolved C');

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status)
VALUES (
  '00000000-0000-0000-0000-000000000521',
  'qa-ots-rpc-league',
  'QA OTS RPC League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000511',
  'active'
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name)
VALUES
  ('00000000-0000-0000-0000-000000000531', '00000000-0000-0000-0000-000000000521', '00000000-0000-0000-0000-000000000511', 'commissioner', TRUE, 'Comm A Squad'),
  ('00000000-0000-0000-0000-000000000532', '00000000-0000-0000-0000-000000000521', '00000000-0000-0000-0000-000000000512', 'coach',        TRUE, 'Coach B Squad'),
  ('00000000-0000-0000-0000-000000000533', '00000000-0000-0000-0000-000000000521', '00000000-0000-0000-0000-000000000513', 'coach',        TRUE, 'Coach C Squad');

INSERT INTO public.rounds (id, league_id, round_number, stage, label)
VALUES (
  '00000000-0000-0000-0000-000000000541',
  '00000000-0000-0000-0000-000000000521',
  1,
  'regular',
  'Week 1'
);

INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, scheduled_time, status)
VALUES (
  '00000000-0000-0000-0000-000000000551',
  '00000000-0000-0000-0000-000000000521',
  '00000000-0000-0000-0000-000000000541',
  '00000000-0000-0000-0000-000000000531',
  '00000000-0000-0000-0000-000000000532',
  NOW() + interval '4 hours',
  'scheduled'
);

-- 1. Non-participant Coach C rejected
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000513';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000513","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.lock_and_evaluate_ots(
      '00000000-0000-0000-0000-000000000551',
      'Incineroar @ Safety Goggles',
      '[]'::jsonb,
      TRUE
    );
  $$,
  '42501',
  NULL,
  'QA-OTS-RPC-01: Non-participant coach cannot lock OTS for match'
);
RESET ROLE;

-- 2. Invalid sheet rejected (p_is_valid = FALSE)
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000512';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000512","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.lock_and_evaluate_ots(
      '00000000-0000-0000-0000-000000000551',
      'Bad Paste',
      '[]'::jsonb,
      FALSE
    );
  $$,
  '22023',
  NULL,
  'QA-OTS-RPC-02: Invalid team sheet (p_is_valid = FALSE) is rejected'
);
RESET ROLE;

-- 3. Coach B locks first -> sealed, NOT revealed yet
CREATE TEMP TABLE _qa_ots_b (
  sheet_id uuid,
  locked_at timestamptz,
  is_revealed boolean,
  both_locked boolean
);

DO $$
DECLARE
  v_row record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000512', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000512","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT * INTO v_row
  FROM public.lock_and_evaluate_ots(
    '00000000-0000-0000-0000-000000000551',
    'Rillaboom @ Assault Vest',
    '[{"speciesName":"Rillaboom"}]'::jsonb,
    TRUE
  );
  EXECUTE 'RESET ROLE';

  INSERT INTO _qa_ots_b VALUES (v_row.sheet_id, v_row.locked_at, v_row.is_revealed, v_row.both_locked);
END;
$$;

SELECT is((SELECT is_revealed FROM _qa_ots_b), FALSE, 'QA-OTS-RPC-03: First lock remains unrevealed (is_revealed = FALSE)');
SELECT is((SELECT both_locked FROM _qa_ots_b), FALSE, 'QA-OTS-RPC-04: First lock reports both_locked = FALSE');

-- Playing Commissioner (Coach A) sees 0 rows for Coach B sheet before locking
DO $$
DECLARE
  v_seen int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000511', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000511","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT COUNT(*)::int INTO v_seen
  FROM public.team_sheets
  WHERE match_id = '00000000-0000-0000-0000-000000000551';
  EXECUTE 'RESET ROLE';
  PERFORM set_config('pdlm.qa_ots_comm_seen', v_seen::text, true);
END;
$$;

SELECT is(
  current_setting('pdlm.qa_ots_comm_seen')::int,
  0,
  'QA-OTS-RPC-05: Playing Commissioner (Coach A) sees 0 opponent sheets prior to dual lock'
);

-- 4. Coach B cannot overwrite already locked sheet
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000512';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000512","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.lock_and_evaluate_ots(
      '00000000-0000-0000-0000-000000000551',
      'Tampered Paste',
      '[]'::jsonb,
      TRUE
    );
  $$,
  '55000',
  NULL,
  'QA-OTS-RPC-06: Locked OTS sheet cannot be overwritten or unlocked'
);
RESET ROLE;

-- 5. Coach A locks second -> simultaneous reveal triggers
CREATE TEMP TABLE _qa_ots_a (
  sheet_id uuid,
  locked_at timestamptz,
  is_revealed boolean,
  both_locked boolean
);

DO $$
DECLARE
  v_row record;
  v_visible_after int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000511', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000511","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT * INTO v_row
  FROM public.lock_and_evaluate_ots(
    '00000000-0000-0000-0000-000000000551',
    'Incineroar @ Safety Goggles',
    '[{"speciesName":"Incineroar"}]'::jsonb,
    TRUE
  );
  SELECT COUNT(*)::int INTO v_visible_after
  FROM public.team_sheets
  WHERE match_id = '00000000-0000-0000-0000-000000000551';
  EXECUTE 'RESET ROLE';

  INSERT INTO _qa_ots_a VALUES (v_row.sheet_id, v_row.locked_at, v_row.is_revealed, v_row.both_locked);
  PERFORM set_config('pdlm.qa_ots_visible_after', v_visible_after::text, true);
END;
$$;

SELECT is((SELECT is_revealed FROM _qa_ots_a), TRUE, 'QA-OTS-RPC-07: Second lock triggers simultaneous reveal (is_revealed = TRUE)');
SELECT is((SELECT both_locked FROM _qa_ots_a), TRUE, 'QA-OTS-RPC-08: Second lock reports both_locked = TRUE');
SELECT is(current_setting('pdlm.qa_ots_visible_after')::int, 2, 'QA-OTS-RPC-09: Both team sheets become visible once both coaches lock');
SELECT is(
  (
    SELECT COUNT(*)::int FROM public.league_audit_logs
    WHERE league_id = '00000000-0000-0000-0000-000000000521'
      AND action IN ('ots_sheet_locked', 'ots_simultaneous_reveal')
  ),
  3,
  'QA-OTS-RPC-10: Audit log records 2 ots_sheet_locked entries and 1 ots_simultaneous_reveal entry'
);

SELECT * FROM finish();

ROLLBACK;
