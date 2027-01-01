-- ============================================================================
-- pgTAP Suite 06: Milestone B2 Season, Disputes, Orphaned Transfers, Trades & Waivers
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(10);

-- Fixture Users:
--   Playing Comm:   00000000-0000-0000-0000-000000000601
--   Co-Comm (Uninv):00000000-0000-0000-0000-000000000602
--   Coach B:        00000000-0000-0000-0000-000000000603
--   Replacement U:  00000000-0000-0000-0000-000000000604
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000601', 'authenticated', 'authenticated', 'b2_playcomm@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000602', 'authenticated', 'authenticated', 'b2_cocomm@pdlm.test',   '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000603', 'authenticated', 'authenticated', 'b2_coachb@pdlm.test',   '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000604', 'authenticated', 'authenticated', 'b2_replace@pdlm.test',  '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000601', 'b2_playcomm', 'B2 Playing Comm'),
  ('00000000-0000-0000-0000-000000000602', 'b2_cocomm',   'B2 Uninvolved CoComm'),
  ('00000000-0000-0000-0000-000000000603', 'b2_coachb',   'B2 Coach B'),
  ('00000000-0000-0000-0000-000000000604', 'b2_replace',  'B2 Replacement Coach');

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status, config)
VALUES (
  '00000000-0000-0000-0000-000000000611',
  'qa-b2-rpc-league',
  'QA B2 RPC League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000601',
  'active',
  '{"scoring":{"indirect_ko_attribution":true},"governance":{"waiver_system":"fab","fab_budget":100}}'::jsonb
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name, draft_budget_remaining)
VALUES
  ('00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000601', 'commissioner',    TRUE,  'Comm Alpha', 100),
  ('00000000-0000-0000-0000-000000000622', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000602', 'co_commissioner', FALSE, 'Ref Desk',   100),
  ('00000000-0000-0000-0000-000000000623', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000603', 'coach',           TRUE,  'Coach Beta', 100);

INSERT INTO public.rosters (id, league_id, member_id, species_id, acquisition_source, point_cost, is_active)
VALUES
  ('00000000-0000-0000-0000-000000000631', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000621', '30000000-0000-0000-0000-000000000001', 'draft', 15, TRUE),
  ('00000000-0000-0000-0000-000000000632', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000623', '30000000-0000-0000-0000-000000000002', 'draft', 15, TRUE);

INSERT INTO public.rounds (id, league_id, round_number, stage, label, status)
VALUES (
  '00000000-0000-0000-0000-000000000641',
  '00000000-0000-0000-0000-000000000611',
  1, 'regular', 'Week 1', 'active'
);

-- Match 1 (for report/confirm), Match 2 (for Emergency Rematch Valve dispute), Match 3 (for Anti-Skew Forfeit dispute)
INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, best_of, status)
VALUES
  ('00000000-0000-0000-0000-000000000651', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000641', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000623', 3, 'scheduled'),
  ('00000000-0000-0000-0000-000000000652', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000641', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000623', 3, 'disputed'),
  ('00000000-0000-0000-0000-000000000653', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000641', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000623', 3, 'disputed');

-- Preserved Game 1 inside Match 2 for Emergency Rematch Valve check
INSERT INTO public.match_games (match_id, league_id, game_number, winner_member_id, coach_a_kos, coach_b_kos, coach_a_indirect_kos, coach_b_indirect_kos)
VALUES (
  '00000000-0000-0000-0000-000000000652',
  '00000000-0000-0000-0000-000000000611',
  1,
  '00000000-0000-0000-0000-000000000621',
  4, 2, 1, 0
);

INSERT INTO public.disputes (id, league_id, match_id, opened_by_member_id, reason, status)
VALUES
  ('00000000-0000-0000-0000-000000000661', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000652', '00000000-0000-0000-0000-000000000623', 'Server crashed mid-Game 2 after Game 1 finished.', 'open'),
  ('00000000-0000-0000-0000-000000000662', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000653', '00000000-0000-0000-0000-000000000621', 'Opponent missed two scheduled windows cleanly.', 'open');

-- Seed a private draft trade by Coach B + competing blind pending waiver claims
INSERT INTO public.trades (id, league_id, proposer_member_id, recipient_member_id, status, fairness_score)
VALUES
  ('00000000-0000-0000-0000-000000000671', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000623', '00000000-0000-0000-0000-000000000621', 'draft', 90.00),
  ('00000000-0000-0000-0000-000000000672', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000623', 'proposed', 92.50);

INSERT INTO public.trade_items (trade_id, league_id, from_member_id, to_member_id, roster_id, species_id)
VALUES
  ('00000000-0000-0000-0000-000000000672', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000623', '00000000-0000-0000-0000-000000000631', '30000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000672', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000623', '00000000-0000-0000-0000-000000000621', '00000000-0000-0000-0000-000000000632', '30000000-0000-0000-0000-000000000002');

INSERT INTO public.waiver_claims (id, league_id, member_id, add_species_id, faab_bid, priority_rank, status)
VALUES
  ('00000000-0000-0000-0000-000000000681', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000621', '30000000-0000-0000-0000-000000000004', 25, 1, 'pending'),
  ('00000000-0000-0000-0000-000000000682', '00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000623', '30000000-0000-0000-0000-000000000004', 40, 1, 'pending');

-- 1. Playing Commissioner blindness on Coach B draft trade & pending waiver claim
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000601';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT COUNT(*) FROM public.trades WHERE id = '00000000-0000-0000-0000-000000000671')::int,
  0,
  'QA-TXN-RLS-01: Playing Commissioner cannot read Coach B draft trade'
);

RESET ROLE;

-- 2. Match report (by Playing Comm) -> awaiting_confirmation, then confirm (by Coach B) -> completed with Indirect KOs
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000601', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.report_and_confirm_match_result(
    '00000000-0000-0000-0000-000000000651',
    '[
      {"game_number":1,"winner_member_id":"00000000-0000-0000-0000-000000000621","coach_a_kos":4,"coach_b_kos":2,"coach_a_indirect_kos":1,"coach_b_indirect_kos":0},
      {"game_number":2,"winner_member_id":"00000000-0000-0000-0000-000000000621","coach_a_kos":4,"coach_b_kos":1,"coach_a_indirect_kos":0,"coach_b_indirect_kos":1}
    ]'::jsonb,
    'report'
  );
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000603', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000603","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.report_and_confirm_match_result(
    '00000000-0000-0000-0000-000000000651',
    '[]'::jsonb,
    'confirm',
    (SELECT result_revision FROM public.matches WHERE id = '00000000-0000-0000-0000-000000000651')
  );
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status || ':' || coach_a_games_won || ':' || coach_a_ko_diff FROM public.matches WHERE id = '00000000-0000-0000-0000-000000000651'),
  'completed:2:5',
  'QA-SEA-RPC-02: report + confirm calculates Direct+Indirect KO diff (+5) and completes match'
);

-- 3. Self-dispute recusal: Playing Comm participating in Match 2 is rejected (42501)
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000601';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT public.resolve_dispute_ruling(
      '00000000-0000-0000-0000-000000000661',
      'overturn_result',
      'Attempting self-ruling on own match should be recused.'
    );
  $$,
  '42501',
  NULL,
  'QA-DIS-03: Self-dispute recusal blocks Playing Commissioner from ruling own match'
);
RESET ROLE;

-- 4. Short justification (< 15 chars) rejected (22023) even by uninvolved Co-Commissioner
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000602';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT public.resolve_dispute_ruling(
      '00000000-0000-0000-0000-000000000661',
      'desync_replay',
      'too short'
    );
  $$,
  '22023',
  NULL,
  'QA-DIS-04: Justification shorter than 15 chars is rejected'
);
RESET ROLE;

-- 5. Emergency Rematch Valve mints RMV-* token, preserves Game 1, logs emergency_rematch_minted
CREATE TEMP TABLE _qa_rematch_res (payload jsonb);
DO $$
DECLARE
  v_res jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000602', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_res := public.resolve_dispute_ruling(
    '00000000-0000-0000-0000-000000000661',
    'emergency_rematch_valve',
    'Server outage verified mid-Game 2; preserving Game 1 and issuing emergency rematch token.'
  );
  EXECUTE 'RESET ROLE';
  INSERT INTO _qa_rematch_res VALUES (v_res);
END $$;

SELECT ok(
  (SELECT (payload->>'rematch_token') LIKE 'RMV-%' AND (payload->>'preserved_games_count')::int = 1 FROM _qa_rematch_res),
  'QA-DIS-05: Emergency Rematch Valve mints RMV token and preserves completed Game 1'
);

-- 6. Anti-Skew Forfeit ruling caps game diff (+1/-1) and KO diff (+2/-2)
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000602', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.resolve_dispute_ruling(
    '00000000-0000-0000-0000-000000000662',
    'anti_skew_forfeit',
    'Scheduling inactivity verified via match activity logs; applying Anti-Skew Forfeit win.',
    '00000000-0000-0000-0000-000000000621'
  );
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status || ':' || coach_a_games_won || ':' || coach_a_ko_diff FROM public.matches WHERE id = '00000000-0000-0000-0000-000000000653'),
  'forfeit:1:2',
  'QA-SEA-06: Anti-Skew Forfeit caps win differential to 1-0 and +2 KO diff'
);

-- 7. Atomic multi-asset trade execution swaps rosters.member_id
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000603', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000603","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.execute_accepted_trade('00000000-0000-0000-0000-000000000672', TRUE);
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT member_id::text FROM public.rosters WHERE id = '00000000-0000-0000-0000-000000000631'),
  '00000000-0000-0000-0000-000000000623',
  'QA-TXN-07: execute_accepted_trade atomically swaps rosters.member_id to recipient'
);

-- 8. Blind FAB waiver processing awards species to highest bid (40 > 25) and rejects lower bid
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000602', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.process_waiver_claims('00000000-0000-0000-0000-000000000611');
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT (SELECT status FROM public.waiver_claims WHERE id = '00000000-0000-0000-0000-000000000682')
          || ':' || (SELECT status FROM public.waiver_claims WHERE id = '00000000-0000-0000-0000-000000000681')
          || ':' || (SELECT draft_budget_remaining FROM public.league_members WHERE id = '00000000-0000-0000-0000-000000000623')),
  'approved:rejected:60',
  'QA-TXN-08: Highest FAB waiver bid wins, lower claim rejected, and FAB balance decremented'
);

-- 9. Orphaned Roster Transfer reassigns user_id while preserving rosters & completed matches
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000602', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.transfer_orphaned_roster(
    '00000000-0000-0000-0000-000000000611',
    '00000000-0000-0000-0000-000000000623',
    '00000000-0000-0000-0000-000000000604',
    'Replacement Beta',
    'Original coach dropped mid-season; transferring roster with all match history intact.'
  );
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT user_id::text FROM public.league_members WHERE id = '00000000-0000-0000-0000-000000000623'),
  '00000000-0000-0000-0000-000000000604',
  'QA-DIS-09: transfer_orphaned_roster reassigns slot while keeping member_id rosters & matches intact'
);

-- 10. Audit logs generated by B2 RPCs remain strictly append-only (DELETE blocked 55000)
SELECT throws_ok(
  $$
    DELETE FROM public.league_audit_logs
    WHERE league_id = '00000000-0000-0000-0000-000000000611'
      AND action = 'emergency_rematch_minted';
  $$,
  '55000',
  NULL,
  'QA-AUD-10: Append-only trigger blocks deleting B2 emergency_rematch_minted audit log'
);

SELECT * FROM finish();

ROLLBACK;
