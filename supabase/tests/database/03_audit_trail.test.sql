-- ============================================================================
-- pgTAP Suite 03: inspect_disputed_sheet RPC & Append-Only Audit Trail
-- Coverage: QA-RLS-09 through QA-RLS-10
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(10);

-- ----------------------------------------------------------------------------
-- Test Fixture Setup
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000311', 'authenticated', 'authenticated', 'aud_comm_a@pdlm.test',  '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000312', 'authenticated', 'authenticated', 'aud_coach_b@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000313', 'authenticated', 'authenticated', 'aud_comm_c@pdlm.test',  '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000311', 'aud_comm_a',  'Playing Comm A'),
  ('00000000-0000-0000-0000-000000000312', 'aud_coach_b', 'Coach B'),
  ('00000000-0000-0000-0000-000000000313', 'aud_comm_c',  'Uninvolved Comm C');

INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status)
VALUES (
  '00000000-0000-0000-0000-000000000321',
  'qa-audit-league',
  'QA Audit League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000311',
  'active'
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name)
VALUES
  ('00000000-0000-0000-0000-000000000331', '00000000-0000-0000-0000-000000000321', '00000000-0000-0000-0000-000000000311', 'commissioner',    TRUE,  'Comm A VGC'),
  ('00000000-0000-0000-0000-000000000332', '00000000-0000-0000-0000-000000000321', '00000000-0000-0000-0000-000000000312', 'coach',           TRUE,  'Coach B VGC'),
  ('00000000-0000-0000-0000-000000000333', '00000000-0000-0000-0000-000000000321', '00000000-0000-0000-0000-000000000313', 'co_commissioner', FALSE, 'Integrity Panel');

INSERT INTO public.rounds (id, league_id, round_number, stage, label)
VALUES (
  '00000000-0000-0000-0000-000000000341',
  '00000000-0000-0000-0000-000000000321',
  1,
  'regular',
  'Week 1'
);

INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, scheduled_time, status)
VALUES (
  '00000000-0000-0000-0000-000000000351',
  '00000000-0000-0000-0000-000000000321',
  '00000000-0000-0000-0000-000000000341',
  '00000000-0000-0000-0000-000000000331',
  '00000000-0000-0000-0000-000000000332',
  NOW() + interval '3 hours',
  'disputed'
);

-- Unrevealed sheet submitted by Coach B
INSERT INTO public.team_sheets (id, match_id, league_id, member_id, user_id, raw_pokepaste, is_valid, locked_at, is_revealed)
VALUES (
  '00000000-0000-0000-0000-000000000361',
  '00000000-0000-0000-0000-000000000351',
  '00000000-0000-0000-0000-000000000321',
  '00000000-0000-0000-0000-000000000332',
  '00000000-0000-0000-0000-000000000312',
  'Charizard-Mega-Y @ Charizardite Y',
  TRUE,
  NOW(),
  FALSE
);

INSERT INTO public.disputes (id, league_id, match_id, opened_by_member_id, reason, status)
VALUES (
  '00000000-0000-0000-0000-000000000371',
  '00000000-0000-0000-0000-000000000321',
  '00000000-0000-0000-0000-000000000351',
  '00000000-0000-0000-0000-000000000332',
  'Dispute regarding Mega Stone legality prior to match start.',
  'open'
);

-- ============================================================================
-- QA-RLS-09: inspect_disputed_sheet(p_dispute_id, p_justification) RPC
-- ============================================================================

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000313';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000313","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.inspect_disputed_sheet(
      '00000000-0000-0000-0000-000000000371',
      'Too short'
    );
  $$,
  '22023',
  NULL,
  'QA-RLS-09a: inspect_disputed_sheet rejects justification shorter than 15 chars'
);
RESET ROLE;

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000313';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000313","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.inspect_disputed_sheet(
      '00000000-0000-0000-0000-000000000371',
      '     too short     '
    );
  $$,
  '22023',
  NULL,
  'QA-RLS-09b: inspect_disputed_sheet trims whitespace before enforcing 15-char minimum'
);
RESET ROLE;

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000312';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000312","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.inspect_disputed_sheet(
      '00000000-0000-0000-0000-000000000371',
      'Regular coach attempting unauthorized sheet inspection.'
    );
  $$,
  '42501',
  NULL,
  'QA-RLS-09c: inspect_disputed_sheet rejects non-commissioner coaches'
);
RESET ROLE;

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000311';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000311","role":"authenticated"}';
    SET LOCAL ROLE authenticated;
    SELECT * FROM public.inspect_disputed_sheet(
      '00000000-0000-0000-0000-000000000371',
      'Playing commissioner attempting to inspect own match dispute.'
    );
  $$,
  '42501',
  NULL,
  'QA-RLS-09d: inspect_disputed_sheet enforces self-dispute recusal for Playing Commissioner'
);
RESET ROLE;

SELECT is(
  (SELECT COUNT(*)::int FROM public.league_audit_logs WHERE league_id = '00000000-0000-0000-0000-000000000321'),
  0,
  'QA-RLS-09e: Rejected inspection attempts write zero rows to league_audit_logs'
);

-- Uninvolved Co-Commissioner C performs a valid audited inspection
CREATE TEMP TABLE _qa_inspection_result (
  sheet_id uuid,
  raw_pokepaste text,
  audit_log_id uuid
);

DO $$
DECLARE
  v_row record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000313', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000313","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT r.sheet_id, r.raw_pokepaste, r.audit_log_id
  INTO v_row
  FROM public.inspect_disputed_sheet(
    '00000000-0000-0000-0000-000000000371',
    'Verifying Mega Stone compliance for Week 1 dispute #371.'
  ) r
  LIMIT 1;
  EXECUTE 'RESET ROLE';

  INSERT INTO _qa_inspection_result (sheet_id, raw_pokepaste, audit_log_id)
  VALUES (v_row.sheet_id, v_row.raw_pokepaste, v_row.audit_log_id);
END;
$$;

SELECT is(
  (SELECT raw_pokepaste FROM _qa_inspection_result LIMIT 1),
  'Charizard-Mega-Y @ Charizardite Y',
  'QA-RLS-09f: Uninvolved commissioner receives unrevealed disputed sheet via inspect_disputed_sheet'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.league_audit_logs lal
    JOIN _qa_inspection_result res ON res.audit_log_id = lal.id
    WHERE lal.league_id = '00000000-0000-0000-0000-000000000321'
      AND lal.actor_user_id = '00000000-0000-0000-0000-000000000313'
      AND lal.action = 'inspect_disputed_sheet'
      AND lal.target_type = 'dispute'
      AND lal.target_id = '00000000-0000-0000-0000-000000000371'
      AND lal.justification = 'Verifying Mega Stone compliance for Week 1 dispute #371.'
  ),
  'QA-RLS-09g: inspect_disputed_sheet atomically records audit entry with actor, target, and justification'
);

-- ============================================================================
-- QA-RLS-10: Append-Only league_audit_logs Immutability
-- ============================================================================

SELECT throws_ok(
  $$
    UPDATE public.league_audit_logs
    SET justification = 'Tampered justification'
    WHERE league_id = '00000000-0000-0000-0000-000000000321';
  $$,
  '55000',
  NULL,
  'QA-RLS-10a: league_audit_logs blocks UPDATE operations unconditionally'
);

SELECT throws_ok(
  $$
    DELETE FROM public.league_audit_logs
    WHERE league_id = '00000000-0000-0000-0000-000000000321';
  $$,
  '55000',
  NULL,
  'QA-RLS-10b: league_audit_logs blocks DELETE operations unconditionally'
);

-- Verify league members (e.g., Coach B) can read the audit log transparently
DO $$
DECLARE
  v_visible int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000312', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000000312","role":"authenticated"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT COUNT(*)::int INTO v_visible
  FROM public.league_audit_logs
  WHERE league_id = '00000000-0000-0000-0000-000000000321'
    AND action = 'inspect_disputed_sheet';
  EXECUTE 'RESET ROLE';
  PERFORM set_config('pdlm.qa_audit_visible_count', v_visible::text, true);
END;
$$;

SELECT is(
  current_setting('pdlm.qa_audit_visible_count')::int,
  1,
  'QA-RLS-10c: Audit log entry remains intact and transparently readable by league members'
);

SELECT * FROM finish();

ROLLBACK;
