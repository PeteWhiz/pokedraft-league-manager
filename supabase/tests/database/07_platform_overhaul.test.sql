-- ============================================================================
-- pgTAP Suite 07: Overhaul Invites, Regulation Lookup, Lobby, Draft & Waivers
-- ============================================================================

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(14);

INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000701', 'authenticated', 'authenticated', 'ovh_comm@pdlm.test',   '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000702', 'authenticated', 'authenticated', 'ovh_coach2@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000703', 'authenticated', 'authenticated', 'ovh_coach3@pdlm.test', '{}', '{}', NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000704', 'authenticated', 'authenticated', 'ovh_other@pdlm.test',  '{}', '{}', NOW(), NOW());

INSERT INTO public.profiles (id, username, display_name)
VALUES
  ('00000000-0000-0000-0000-000000000701', 'ovh_comm',   'Overhaul Comm'),
  ('00000000-0000-0000-0000-000000000702', 'ovh_coach2', 'Overhaul Coach 2'),
  ('00000000-0000-0000-0000-000000000703', 'ovh_coach3', 'Overhaul Coach 3'),
  ('00000000-0000-0000-0000-000000000704', 'ovh_other',  'Overhaul Other');

-- 1. Authenticated users can SELECT both active Reg M-D and archived Reg H
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000701';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}';
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT COUNT(*) FROM public.regulations WHERE code IN ('champions_reg_md', 'sv_reg_h'))::int,
  2,
  'QA-REG-RLS-01: Authenticated coach can read both active Reg M-D and archived Reg H'
);

RESET ROLE;

-- Fixture 2-coach private league with max_uses = 1 link invite
INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status, visibility, config)
VALUES (
  '00000000-0000-0000-0000-000000000711',
  'qa-overhaul-league',
  'QA Overhaul League',
  '20000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000701',
  'setup',
  'private',
  '{"draft":{"planned_coach_count":2},"economy":{"point_budget_cap":100,"max_roster_size":8},"governance":{"waiver_system":"rolling_priority"}}'::jsonb
);

INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name, draft_budget_remaining)
VALUES (
  '00000000-0000-0000-0000-000000000721',
  '00000000-0000-0000-0000-000000000711',
  '00000000-0000-0000-0000-000000000701',
  'commissioner', TRUE, 'Comm Squad', 100
);

INSERT INTO public.draft_sessions (id, league_id, draft_type, pacing_mode, soft_reminder_hours, status, total_rounds, pick_timer_seconds)
VALUES (
  '00000000-0000-0000-0000-000000000731',
  '00000000-0000-0000-0000-000000000711',
  'snake', 'async', 8, 'scheduled', 8, 90
);

INSERT INTO public.league_invites (id, league_id, invite_type, token, max_uses, uses_count, status, created_by)
VALUES
  ('00000000-0000-0000-0000-000000000741', '00000000-0000-0000-0000-000000000711', 'link', 'OVH-LINK-CAP1', 1, 0, 'active', '00000000-0000-0000-0000-000000000701');

INSERT INTO public.league_invites (id, league_id, invite_type, token, invited_email, max_uses, uses_count, status, created_by)
VALUES
  ('00000000-0000-0000-0000-000000000742', '00000000-0000-0000-0000-000000000711', 'email', 'OVH-EMAIL-C3', 'ovh_coach3@pdlm.test', 1, 0, 'active', '00000000-0000-0000-0000-000000000701');

-- 2. Coach 2 accepts capped link invite with onboarding branding
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000702', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000702","role":"authenticated","email":"ovh_coach2@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.accept_league_invite('OVH-LINK-CAP1', 'Neon Miraidon', NULL, '#2563EB', '#0B0D12');
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status || ':' || uses_count FROM public.league_invites WHERE id = '00000000-0000-0000-0000-000000000741'),
  'exhausted:1',
  'QA-INV-02: Link invite transitions to exhausted immediately at max_uses'
);

-- 3. Wrong user cannot redeem exhausted link invite
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000704';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000704","role":"authenticated","email":"ovh_other@pdlm.test"}';
    SET LOCAL ROLE authenticated;
    SELECT public.accept_league_invite('OVH-LINK-CAP1', 'Blocked Squad');
  $$,
  '55000',
  NULL,
  'QA-INV-03: Redeeming exhausted link invite raises 55000'
);
RESET ROLE;

-- 4. Wrong email cannot redeem direct email invite
SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000704';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000704","role":"authenticated","email":"ovh_other@pdlm.test"}';
    SET LOCAL ROLE authenticated;
    SELECT public.accept_league_invite('OVH-EMAIL-C3', 'Email Spoof');
  $$,
  '42501',
  NULL,
  'QA-INV-04: Email mismatch on direct invite rejected with 42501'
);
RESET ROLE;

-- 5. Commissioner removes Coach 2 in lobby -> seat & link invite reopen
DO $$
DECLARE
  v_m2 uuid;
BEGIN
  SELECT id INTO v_m2 FROM public.league_members
  WHERE league_id = '00000000-0000-0000-0000-000000000711'
    AND user_id = '00000000-0000-0000-0000-000000000702';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000701', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.remove_lobby_coach('00000000-0000-0000-0000-000000000711', v_m2);
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status || ':' || uses_count FROM public.league_invites WHERE id = '00000000-0000-0000-0000-000000000741'),
  'active:0',
  'QA-LOB-05: Removing lobby coach reopens capped link invite capacity'
);

-- The historical audit actor survives the removal rather than being nulled.
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.league_members lm
    JOIN public.league_audit_logs al ON al.actor_member_id = lm.id
    WHERE lm.league_id = '00000000-0000-0000-0000-000000000711'
      AND lm.user_id = '00000000-0000-0000-0000-000000000702'
      AND lm.status = 'removed' AND NOT lm.is_playing
      AND al.action = 'coach_joined_via_invite'
  ),
  'QA-LOB-AUDIT: Removal preserves the immutable membership audit actor'
);
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000702';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000702","role":"authenticated","email":"ovh_coach2@pdlm.test"}';
SET LOCAL ROLE authenticated;
SELECT is(public.is_league_member('00000000-0000-0000-0000-000000000711'), FALSE,
  'QA-LOB-ACCESS: Removed coach no longer has active membership');
UPDATE public.league_members SET status = 'active', is_playing = TRUE
WHERE league_id = '00000000-0000-0000-0000-000000000711'
  AND user_id = '00000000-0000-0000-0000-000000000702';
SELECT is(public.is_league_member('00000000-0000-0000-0000-000000000711'), FALSE,
  'QA-LOB-ACCESS: Removed coach cannot self-reactivate membership directly');
RESET ROLE;

DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000702', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000702","role":"authenticated","email":"ovh_coach2@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.accept_league_invite('OVH-LINK-CAP1', 'Neon Miraidon Returns');
  EXECUTE 'RESET ROLE';
END $$;
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.league_members lm
    WHERE lm.league_id = '00000000-0000-0000-0000-000000000711'
      AND lm.user_id = '00000000-0000-0000-0000-000000000702'
      AND lm.status = 'active' AND lm.is_playing
      AND (SELECT COUNT(*) FROM public.league_audit_logs al
           WHERE al.actor_member_id = lm.id AND al.action = 'coach_joined_via_invite') = 2
  ),
  'QA-LOB-REJOIN: Fresh invite reactivates the same member and preserves audit history'
);
DO $$
DECLARE v_m2 uuid;
BEGIN
  SELECT id INTO v_m2 FROM public.league_members
    WHERE league_id = '00000000-0000-0000-0000-000000000711'
      AND user_id = '00000000-0000-0000-0000-000000000702';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000701', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.remove_lobby_coach('00000000-0000-0000-0000-000000000711', v_m2);
  EXECUTE 'RESET ROLE';
END $$;
SELECT is(
  (SELECT status || ':' || uses_count FROM public.league_invites WHERE id = '00000000-0000-0000-0000-000000000741'),
  'active:0',
  'QA-LOB-REJOIN: Reopened seat returns link capacity exactly once'
);

-- 6. Coach 3 accepts direct email invite -> lobby full -> Commissioner starts randomized async draft (7-day deadline set)
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000703', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000703","role":"authenticated","email":"ovh_coach3@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.accept_league_invite('OVH-EMAIL-C3', 'Coach 3 Squad');
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000701', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.start_randomized_draft('00000000-0000-0000-0000-000000000711');
  EXECUTE 'RESET ROLE';
END $$;

SELECT ok(
  (SELECT status = 'live' AND jsonb_array_length(draft_order) = 2 AND hard_deadline_at > NOW() + interval '6 days'
   FROM public.draft_sessions WHERE id = '00000000-0000-0000-0000-000000000731'),
  'QA-DFT-06: start_randomized_draft sets 2-coach order and 7-day async hard deadline'
);

-- 7. Commissioner pause & resume draft
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000701', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.pause_or_resume_draft('00000000-0000-0000-0000-000000000731', 'pause');
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status FROM public.draft_sessions WHERE id = '00000000-0000-0000-0000-000000000731'),
  'paused',
  'QA-DFT-07: Commissioner can pause live draft'
);

-- 8. Inverse-standings waiver processing prioritizes worst-standings coach ahead of first-place coach
DO $$
DECLARE
  v_m3 uuid;
BEGIN
  SELECT id INTO v_m3 FROM public.league_members
  WHERE league_id = '00000000-0000-0000-0000-000000000711'
    AND user_id = '00000000-0000-0000-0000-000000000703';

  INSERT INTO public.waiver_claims (id, league_id, member_id, add_species_id, faab_bid, priority_rank, status)
  VALUES
    ('00000000-0000-0000-0000-000000000751', '00000000-0000-0000-0000-000000000711', '00000000-0000-0000-0000-000000000721', '30000000-0000-0000-0000-000000000009', 50, 1, 'pending'),
    ('00000000-0000-0000-0000-000000000752', '00000000-0000-0000-0000-000000000711', v_m3,                                   '30000000-0000-0000-0000-000000000009', 0,  1, 'pending');

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000701', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.process_waiver_claims(
    '00000000-0000-0000-0000-000000000711',
    ARRAY[v_m3, '00000000-0000-0000-0000-000000000721'::uuid]
  );
  EXECUTE 'RESET ROLE';
END $$;

SELECT is(
  (SELECT status FROM public.waiver_claims WHERE id = '00000000-0000-0000-0000-000000000752')
  || ':' ||
  (SELECT status FROM public.waiver_claims WHERE id = '00000000-0000-0000-0000-000000000751'),
  'approved:rejected',
  'QA-WAV-08: Inverse standings waiver order awards contested claim to lower-ranked coach'
);

-- 9. Self-recusal on commissioner_override_match_result verified
DO $$
DECLARE
  v_m3 uuid;
BEGIN
  SELECT id INTO v_m3 FROM public.league_members
  WHERE league_id = '00000000-0000-0000-0000-000000000711'
    AND user_id = '00000000-0000-0000-0000-000000000703';

  INSERT INTO public.rounds (id, league_id, round_number, stage, label, status)
  VALUES ('00000000-0000-0000-0000-000000000761', '00000000-0000-0000-0000-000000000711', 1, 'regular', 'Week 1', 'active');

  INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, best_of, status)
  VALUES ('00000000-0000-0000-0000-000000000762', '00000000-0000-0000-0000-000000000711', '00000000-0000-0000-0000-000000000761', '00000000-0000-0000-0000-000000000721', v_m3, 3, 'disputed');
END $$;

SELECT throws_ok(
  $$
    SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000701';
    SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated","email":"ovh_comm@pdlm.test"}';
    SET LOCAL ROLE authenticated;
    SELECT public.commissioner_override_match_result(
      '00000000-0000-0000-0000-000000000762',
      '00000000-0000-0000-0000-000000000721',
      2, 0,
      'Attempting self override should trigger recusal guard.'
    );
  $$,
  '42501',
  NULL,
  'QA-OVR-09: Self-dispute recusal blocks commissioner overriding own match'
);
RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
