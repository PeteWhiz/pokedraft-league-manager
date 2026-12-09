-- ============================================================================
-- pgTAP Suite 02: Immutability Lock, Preset Board Lifecycle & Dispute Recusal
-- Coverage: QA-RLS-06 through QA-RLS-08
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(15);

-- ----------------------------------------------------------------------------
-- Test Fixture Setup
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000211', 'authenticated', 'authenticated', 'imm_comm_a@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000212', 'authenticated', 'authenticated', 'imm_coach_b@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000213', 'authenticated', 'authenticated', 'imm_comm_c@pdlm.test', '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000211', 'imm_comm_a',  'Playing Comm A'),
  ('00000000-0000-0000-0000-000000000212', 'imm_coach_b', 'Coach B'),
  ('00000000-0000-0000-0000-000000000213', 'imm_comm_c',  'Uninvolved Comm C');

INSERT INTO public.preset_boards (id, creator_id, regulation_id, slug, title, version, lifecycle_state, default_budget)
VALUES (
  '00000000-0000-0000-0000-000000000221',
  '00000000-0000-0000-0000-000000000211',
  '20000000-0000-0000-0000-000000000001',
  'champions-md-community-v1',
  'Champions M-D Standard Board',
  1,
  'draft',
  120
);

INSERT INTO public.preset_board_entries (id, board_id, species_id, point_cost, tier_label)
VALUES (
  '00000000-0000-0000-0000-000000000222',
  '00000000-0000-0000-0000-000000000221',
  '30000000-0000-0000-0000-000000000001',
  20,
  'S'
);

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status, config, ruleset_hash)
VALUES (
  '00000000-0000-0000-0000-000000000231',
  'qa-immutability-league',
  'QA Immutability League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000211',
  'setup',
  '{"scoring":"weighted_bo3","tiebreaker_h2h_mini_league":true}'::jsonb,
  'hash-v1-unlocked'
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name)
VALUES
  ('00000000-0000-0000-0000-000000000241', '00000000-0000-0000-0000-000000000231', '00000000-0000-0000-0000-000000000211', 'commissioner',    TRUE,  'Comm A Squad'),
  ('00000000-0000-0000-0000-000000000242', '00000000-0000-0000-0000-000000000231', '00000000-0000-0000-0000-000000000212', 'coach',           TRUE,  'Coach B Squad'),
  ('00000000-0000-0000-0000-000000000243', '00000000-0000-0000-0000-000000000231', '00000000-0000-0000-0000-000000000213', 'co_commissioner', FALSE, 'Ops Desk');

INSERT INTO public.league_board_snapshots (id, league_id, source_board_id, source_board_version, snapshot_hash, economy_model, budget_per_coach, entries, created_by)
VALUES (
  '00000000-0000-0000-0000-000000000251',
  '00000000-0000-0000-0000-000000000231',
  '00000000-0000-0000-0000-000000000221',
  1,
  'snap-hash-001',
  'point_budget',
  120,
  '[{"species":"incineroar","cost":20}]'::jsonb,
  '00000000-0000-0000-0000-000000000211'
);

INSERT INTO public.rounds (id, league_id, round_number, stage, label)
VALUES (
  '00000000-0000-0000-0000-000000000261',
  '00000000-0000-0000-0000-000000000231',
  1,
  'regular',
  'Week 1'
);

INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, status)
VALUES (
  '00000000-0000-0000-0000-000000000271',
  '00000000-0000-0000-0000-000000000231',
  '00000000-0000-0000-0000-000000000261',
  '00000000-0000-0000-0000-000000000241',
  '00000000-0000-0000-0000-000000000242',
  'disputed'
);

INSERT INTO public.disputes (id, league_id, match_id, opened_by_member_id, reason, status)
VALUES (
  '00000000-0000-0000-0000-000000000281',
  '00000000-0000-0000-0000-000000000231',
  '00000000-0000-0000-0000-000000000271',
  '00000000-0000-0000-0000-000000000242',
  'Suspected illegal move set discrepancy in Game 2 replay.',
  'open'
);

-- ============================================================================
-- QA-RLS-06: leagues.locked_at Ruleset Immutability Lock
-- ============================================================================

SELECT lives_ok(
  $$
    UPDATE public.leagues
    SET config = '{"scoring":"play_pokemon","tiebreaker_h2h_mini_league":true}'::jsonb,
        ruleset_hash = 'hash-v2-prelock'
    WHERE id = '00000000-0000-0000-0000-000000000231';
  $$,
  'QA-RLS-06a: Unlocked league allows updating config and ruleset_hash'
);

-- Lock the league
UPDATE public.leagues
SET locked_at = NOW(), locked_by = '00000000-0000-0000-0000-000000000211'
WHERE id = '00000000-0000-0000-0000-000000000231';

SELECT throws_ok(
  $$
    UPDATE public.leagues
    SET config = '{"scoring":"standard_wl"}'::jsonb
    WHERE id = '00000000-0000-0000-0000-000000000231';
  $$,
  '55000',
  NULL,
  'QA-RLS-06b: Locked league blocks UPDATE to config'
);

SELECT throws_ok(
  $$
    UPDATE public.leagues
    SET ruleset_hash = 'tampered-hash'
    WHERE id = '00000000-0000-0000-0000-000000000231';
  $$,
  '55000',
  NULL,
  'QA-RLS-06c: Locked league blocks UPDATE to ruleset_hash'
);

SELECT throws_ok(
  $$
    UPDATE public.leagues
    SET locked_at = NULL
    WHERE id = '00000000-0000-0000-0000-000000000231';
  $$,
  '55000',
  NULL,
  'QA-RLS-06d: Locked league blocks clearing locked_at back to NULL'
);

SELECT lives_ok(
  $$
    UPDATE public.leagues
    SET status = 'active'
    WHERE id = '00000000-0000-0000-0000-000000000231';
  $$,
  'QA-RLS-06e: Locked league still permits non-ruleset status transitions'
);

-- ============================================================================
-- QA-RLS-07: Preset Board 3-State Version-Locked Lifecycle & Snapshot Lock
-- ============================================================================

SELECT lives_ok(
  $$
    UPDATE public.preset_board_entries
    SET point_cost = 19
    WHERE id = '00000000-0000-0000-0000-000000000222';
  $$,
  'QA-RLS-07a: Draft preset_board_entries can be edited prior to publishing'
);

-- Publish the preset board
UPDATE public.preset_boards
SET lifecycle_state = 'published'
WHERE id = '00000000-0000-0000-0000-000000000221';

SELECT throws_ok(
  $$
    UPDATE public.preset_boards
    SET default_budget = 150
    WHERE id = '00000000-0000-0000-0000-000000000221';
  $$,
  '55000',
  NULL,
  'QA-RLS-07b: Published preset_boards blocks in-place mutation of budget/content'
);

SELECT throws_ok(
  $$
    UPDATE public.preset_board_entries
    SET point_cost = 15
    WHERE id = '00000000-0000-0000-0000-000000000222';
  $$,
  '55000',
  NULL,
  'QA-RLS-07c: Published preset_boards blocks mutation of preset_board_entries'
);

SELECT throws_ok(
  $$
    UPDATE public.preset_boards
    SET lifecycle_state = 'draft'
    WHERE id = '00000000-0000-0000-0000-000000000221';
  $$,
  '55000',
  NULL,
  'QA-RLS-07d: Published preset_boards cannot revert to draft'
);

SELECT lives_ok(
  $$
    UPDATE public.preset_boards
    SET lifecycle_state = 'archived'
    WHERE id = '00000000-0000-0000-0000-000000000221';
  $$,
  'QA-RLS-07e: Published preset_boards can transition cleanly to archived'
);

SELECT throws_ok(
  $$
    UPDATE public.league_board_snapshots
    SET budget_per_coach = 200
    WHERE id = '00000000-0000-0000-0000-000000000251';
  $$,
  '55000',
  NULL,
  'QA-RLS-07f: league_board_snapshots blocks UPDATE unconditionally'
);

-- ============================================================================
-- QA-RLS-08: Self-Dispute Recusal Enforcement on disputes
-- ============================================================================

SELECT throws_ok(
  $$
    UPDATE public.disputes
    SET assigned_commissioner_member_id = '00000000-0000-0000-0000-000000000241'
    WHERE id = '00000000-0000-0000-0000-000000000281';
  $$,
  '42501',
  NULL,
  'QA-RLS-08a: Self-dispute recusal trigger blocks assigning participating commissioner'
);

SELECT throws_ok(
  $$
    UPDATE public.disputes
    SET resolved_by_member_id = '00000000-0000-0000-0000-000000000241',
        status = 'dismissed'
    WHERE id = '00000000-0000-0000-0000-000000000281';
  $$,
  '42501',
  NULL,
  'QA-RLS-08b: Self-dispute recusal trigger blocks participating commissioner as resolver'
);

-- Playing Commissioner attempting to resolve via RLS as authenticated user updates 0 rows
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000211', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000211","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.disputes
  SET status = 'dismissed', resolution_notes = 'Self-dismissal attempt'
  WHERE id = '00000000-0000-0000-0000-000000000281';
  EXECUTE 'RESET ROLE';
END;
$$;

SELECT is(
  (SELECT status FROM public.disputes WHERE id = '00000000-0000-0000-0000-000000000281'),
  'open',
  'QA-RLS-08c: Playing Commissioner cannot resolve own match dispute via RLS'
);

-- Uninvolved Co-Commissioner C CAN assign and resolve the dispute
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000213', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000213","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.disputes
  SET assigned_commissioner_member_id = '00000000-0000-0000-0000-000000000243',
      resolved_by_member_id = '00000000-0000-0000-0000-000000000243',
      status = 'resolved',
      resolution_notes = 'Reviewed Game 2 replay; move set matches locked OTS.',
      resolved_at = NOW()
  WHERE id = '00000000-0000-0000-0000-000000000281';
  EXECUTE 'RESET ROLE';
END;
$$;

SELECT is(
  (SELECT status FROM public.disputes WHERE id = '00000000-0000-0000-0000-000000000281'),
  'resolved',
  'QA-RLS-08d: Uninvolved Co-Commissioner C can adjudicate and resolve the dispute'
);

SELECT * FROM finish();

ROLLBACK;
