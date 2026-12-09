-- ============================================================================
-- pgTAP Suite 01: RLS Governance & Playing-Commissioner Blindness
-- Coverage: QA-RLS-01 through QA-RLS-05
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(19);

-- Helper: execute a scalar integer query as a given authenticated user UUID
CREATE FUNCTION pg_temp.query_count_as(p_user_id uuid, p_sql text)
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE
  v_count int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v_count;
  EXECUTE 'RESET ROLE';
  RETURN v_count;
EXCEPTION WHEN OTHERS THEN
  EXECUTE 'RESET ROLE';
  RAISE;
END;
$$;

-- ----------------------------------------------------------------------------
-- Test Fixture Setup (run as superuser / postgres)
-- Users:
--   Coach A (Playing Commissioner): 00000000-0000-0000-0000-000000000101
--   Coach B (Regular Coach):        00000000-0000-0000-0000-000000000102
--   Comm  C (Non-playing Co-Comm):  00000000-0000-0000-0000-000000000103
--   Coach D (Regular Coach):        00000000-0000-0000-0000-000000000104
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000101', 'authenticated', 'authenticated', 'coach_a@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000102', 'authenticated', 'authenticated', 'coach_b@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000103', 'authenticated', 'authenticated', 'comm_c@pdlm.test',  '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000104', 'authenticated', 'authenticated', 'coach_d@pdlm.test', '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000101', 'coach_a_comm', 'Coach A (Playing Comm)'),
  ('00000000-0000-0000-0000-000000000102', 'coach_b',      'Coach B'),
  ('00000000-0000-0000-0000-000000000103', 'comm_c',       'Commissioner C'),
  ('00000000-0000-0000-0000-000000000104', 'coach_d',      'Coach D');

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status, visibility)
VALUES (
  '00000000-0000-0000-0000-000000000201',
  'qa-rls-champions-league',
  'QA RLS Champions League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000101',
  'active',
  'private'
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name)
VALUES
  ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000101', 'commissioner',    TRUE,  'Alpha VGC'),
  ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000102', 'coach',           TRUE,  'Beta VGC'),
  ('00000000-0000-0000-0000-000000000303', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000103', 'co_commissioner', FALSE, 'League Ops'),
  ('00000000-0000-0000-0000-000000000304', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000104', 'coach',           TRUE,  'Delta VGC');

INSERT INTO public.draft_sessions (id, league_id, draft_type, status)
VALUES (
  '00000000-0000-0000-0000-000000000401',
  '00000000-0000-0000-0000-000000000201',
  'snake',
  'live'
);

INSERT INTO public.draft_queues (draft_session_id, league_id, member_id, user_id, species_id, rank_order)
VALUES
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000101', '30000000-0000-0000-0000-000000000001', 1),
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000102', '30000000-0000-0000-0000-000000000002', 1);

INSERT INTO public.rosters (id, league_id, member_id, species_id, point_cost)
VALUES
  ('00000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000302', '30000000-0000-0000-0000-000000000002', 19),
  ('00000000-0000-0000-0000-000000000502', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000304', '30000000-0000-0000-0000-000000000003', 17);

INSERT INTO public.rounds (id, league_id, round_number, stage, label)
VALUES (
  '00000000-0000-0000-0000-000000000601',
  '00000000-0000-0000-0000-000000000201',
  1,
  'regular',
  'Week 1'
);

-- Match 1: Future scheduled_time (Coach A vs Coach B) — tests simultaneous lock gate
-- Match 2: Past scheduled_time (Coach A vs Coach B) — tests match-start reveal gate
INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, scheduled_time)
VALUES
  ('00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000601', '00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000302', NOW() + interval '4 hours'),
  ('00000000-0000-0000-0000-000000000702', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000601', '00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000302', NOW() - interval '10 minutes');

-- Coach B locks sheet on Match 1 (Coach A has NOT locked yet)
INSERT INTO public.team_sheets (id, match_id, league_id, member_id, user_id, raw_pokepaste, is_valid, locked_at, is_revealed)
VALUES
  ('00000000-0000-0000-0000-000000000801', '00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000102', 'Rillaboom @ Assault Vest', TRUE, NOW(), FALSE),
  ('00000000-0000-0000-0000-000000000802', '00000000-0000-0000-0000-000000000702', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000102', 'Rillaboom @ Miracle Seed', TRUE, NULL, FALSE);

-- Coach B creates a draft trade with Coach D
INSERT INTO public.trades (id, league_id, proposer_member_id, recipient_member_id, status, proposer_notes)
VALUES (
  '00000000-0000-0000-0000-000000000901',
  '00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000302',
  '00000000-0000-0000-0000-000000000304',
  'draft',
  'Secret exploration of Rillaboom for Amoonguss'
);

INSERT INTO public.trade_items (trade_id, league_id, from_member_id, to_member_id, roster_id, species_id)
VALUES (
  '00000000-0000-0000-0000-000000000901',
  '00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000302',
  '00000000-0000-0000-0000-000000000304',
  '00000000-0000-0000-0000-000000000501',
  '30000000-0000-0000-0000-000000000002'
);

-- Coach B OAuth token vault record
INSERT INTO public.oauth_token_vault (user_id, provider, access_token_encrypted)
VALUES (
  '00000000-0000-0000-0000-000000000102',
  'google_calendar',
  'enc:coach-b-secret-gcal-token'
);

-- ============================================================================
-- QA-RLS-01: auto_enable_rls DDL Event Trigger & Universal RLS Coverage
-- ============================================================================

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_event_trigger
    WHERE evtname = 'auto_enable_rls' AND evtenabled = 'O'
  ),
  'QA-RLS-01a: auto_enable_rls DDL event trigger exists and is enabled'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity = FALSE
  ),
  0,
  'QA-RLS-01b: zero tables in public schema have RLS disabled'
);

CREATE TABLE public._qa_rls_probe (id uuid PRIMARY KEY DEFAULT gen_random_uuid());

SELECT ok(
  (
    SELECT c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = '_qa_rls_probe'
  ),
  'QA-RLS-01c: newly created public table automatically has RLS enabled via auto_enable_rls'
);

-- ============================================================================
-- QA-RLS-02: draft_queues Playing-Commissioner Blindness
-- ============================================================================

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000102',
    'SELECT COUNT(*)::int FROM public.draft_queues WHERE user_id = ''00000000-0000-0000-0000-000000000102'''
  ),
  1,
  'QA-RLS-02a: Coach B can read their own draft_queues row'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.draft_queues WHERE user_id = ''00000000-0000-0000-0000-000000000102'''
  ),
  0,
  'QA-RLS-02b: Playing Commissioner (Coach A) cannot read Coach B draft_queues'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000103',
    'SELECT COUNT(*)::int FROM public.draft_queues'
  ),
  0,
  'QA-RLS-02c: Non-playing Commissioner C has zero read privilege on coaches draft_queues'
);

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000101';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    INSERT INTO public.draft_queues (draft_session_id, league_id, member_id, user_id, species_id, rank_order)
    VALUES (
      '00000000-0000-0000-0000-000000000401',
      '00000000-0000-0000-0000-000000000201',
      '00000000-0000-0000-0000-000000000302',
      '00000000-0000-0000-0000-000000000102',
      '30000000-0000-0000-0000-000000000004',
      2
    );
  $$,
  '42501',
  NULL,
  'QA-RLS-02d: Playing Commissioner cannot INSERT into another coach draft_queues'
);
RESET ROLE;

-- ============================================================================
-- QA-RLS-03: team_sheets Blindness, Simultaneous Lock Gate & Match-Start Gate
-- ============================================================================

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000102',
    'SELECT COUNT(*)::int FROM public.team_sheets WHERE match_id = ''00000000-0000-0000-0000-000000000701'''
  ),
  1,
  'QA-RLS-03a: Coach B can view their own unrevealed locked team sheet'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.team_sheets WHERE match_id = ''00000000-0000-0000-0000-000000000701'''
  ),
  0,
  'QA-RLS-03b: Playing Commissioner (Coach A) is blind to Coach B locked sheet before Coach A locks'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000103',
    'SELECT COUNT(*)::int FROM public.team_sheets WHERE match_id = ''00000000-0000-0000-0000-000000000701'''
  ),
  0,
  'QA-RLS-03c: Non-playing Commissioner C cannot directly SELECT unrevealed team_sheets'
);

-- Now Coach A submits and locks their sheet on Match 1 -> triggers simultaneous OTS reveal
INSERT INTO public.team_sheets (match_id, league_id, member_id, user_id, raw_pokepaste, is_valid, locked_at, is_revealed)
VALUES (
  '00000000-0000-0000-0000-000000000701',
  '00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000301',
  '00000000-0000-0000-0000-000000000101',
  'Incineroar @ Safety Goggles',
  TRUE,
  NOW(),
  FALSE
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.team_sheets WHERE match_id = ''00000000-0000-0000-0000-000000000701'''
  ),
  2,
  'QA-RLS-03d: Simultaneous lock gate reveals both team sheets once both coaches lock'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.team_sheets WHERE match_id = ''00000000-0000-0000-0000-000000000702'''
  ),
  1,
  'QA-RLS-03e: Match-start reveal gate (scheduled_time <= NOW()) reveals opponent team sheet'
);

-- ============================================================================
-- QA-RLS-04: Trade Offer Blindness (draft -> proposed -> accepted)
-- ============================================================================

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000102',
    'SELECT COUNT(*)::int FROM public.trades WHERE id = ''00000000-0000-0000-0000-000000000901'''
  ),
  1,
  'QA-RLS-04a: Proposing coach (Coach B) sees their own draft trade'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.trades WHERE id = ''00000000-0000-0000-0000-000000000901'''
  ),
  0,
  'QA-RLS-04b: Playing Commissioner (Coach A) cannot read another coach draft trade'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.trade_items WHERE trade_id = ''00000000-0000-0000-0000-000000000901'''
  ),
  0,
  'QA-RLS-04c: Playing Commissioner cannot read trade_items of a draft trade'
);

-- Move draft -> proposed: recipient Coach D sees it, Playing Commissioner still does not
UPDATE public.trades
SET status = 'proposed', proposed_at = NOW()
WHERE id = '00000000-0000-0000-0000-000000000901';

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000104',
    'SELECT COUNT(*)::int FROM public.trades WHERE id = ''00000000-0000-0000-0000-000000000901'''
  ),
  1,
  'QA-RLS-04d: Recipient Coach D can read trade once moved to proposed'
);

-- ============================================================================
-- QA-RLS-05: Legacy Gimmick Quarantine & OAuth Token Vault Isolation
-- ============================================================================

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000102',
    'SELECT COUNT(*)::int FROM public.gimmick_definitions WHERE slug IN (''terastallization'', ''dynamax'', ''z_moves'')'
  ),
  0,
  'QA-RLS-05a: Legacy gimmicks (is_public_v1 = FALSE) are hidden from authenticated users'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000102',
    'SELECT COUNT(*)::int FROM public.gimmick_definitions WHERE slug = ''mega_evolution'''
  ),
  1,
  'QA-RLS-05b: Pokémon Champions Mega Evolution (is_public_v1 = TRUE) is visible to authenticated users'
);

SELECT is(
  pg_temp.query_count_as(
    '00000000-0000-0000-0000-000000000101',
    'SELECT COUNT(*)::int FROM public.oauth_token_vault WHERE user_id = ''00000000-0000-0000-0000-000000000102'''
  ),
  0,
  'QA-RLS-05c: Playing Commissioner cannot access another user oauth_token_vault records'
);

SELECT * FROM finish();

ROLLBACK;
