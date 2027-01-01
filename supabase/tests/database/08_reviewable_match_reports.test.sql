-- Regression suite: report/replay integrity, exact dual confirmation and dispute evidence.
BEGIN;
SET LOCAL search_path TO public, extensions, pg_catalog;
SELECT plan(13);

INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
 ('00000000-0000-0000-0000-000000000801', 'authenticated', 'authenticated', 'report_a@pdlm.test', '{}', '{}', now(), now()),
 ('00000000-0000-0000-0000-000000000802', 'authenticated', 'authenticated', 'report_b@pdlm.test', '{}', '{}', now(), now()),
 ('00000000-0000-0000-0000-000000000803', 'authenticated', 'authenticated', 'report_ref@pdlm.test', '{}', '{}', now(), now());
INSERT INTO public.profiles (id, username, display_name)
VALUES
 ('00000000-0000-0000-0000-000000000801','report_a','A'),
 ('00000000-0000-0000-0000-000000000802','report_b','B'),
 ('00000000-0000-0000-0000-000000000803','report_ref','Ref');
INSERT INTO public.leagues (id, slug, name, regulation_id, created_by, status, config)
VALUES ('00000000-0000-0000-0000-000000000811', 'report-qa-league', 'Report QA',
  '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000801', 'active', '{}');
INSERT INTO public.league_members (id, league_id, user_id, role, is_playing, team_name)
VALUES
 ('00000000-0000-0000-0000-000000000821','00000000-0000-0000-0000-000000000811','00000000-0000-0000-0000-000000000801','commissioner',TRUE,'Coach A'),
 ('00000000-0000-0000-0000-000000000822','00000000-0000-0000-0000-000000000811','00000000-0000-0000-0000-000000000802','coach',TRUE,'Coach B'),
 ('00000000-0000-0000-0000-000000000823','00000000-0000-0000-0000-000000000811','00000000-0000-0000-0000-000000000803','co_commissioner',FALSE,'Ref');
INSERT INTO public.rounds (id, league_id, stage, round_number, label)
VALUES ('00000000-0000-0000-0000-000000000831','00000000-0000-0000-0000-000000000811','regular',1,'Week 1');
INSERT INTO public.matches (id, league_id, round_id, coach_a_member_id, coach_b_member_id, best_of)
VALUES ('00000000-0000-0000-0000-000000000841','00000000-0000-0000-0000-000000000811','00000000-0000-0000-0000-000000000831','00000000-0000-0000-0000-000000000821','00000000-0000-0000-0000-000000000822',3);

SELECT ok(NOT has_function_privilege('authenticated', 'public.apply_match_result_internal(uuid,jsonb,text)', 'EXECUTE'),
  'Internal legacy mutation is not directly executable');
SELECT ok(NOT has_column_privilege('authenticated','public.matches','winner_member_id','UPDATE')
          AND NOT has_table_privilege('authenticated','public.match_games','UPDATE')
          AND has_column_privilege('authenticated','public.matches','scheduled_time','UPDATE'),
  'Only schedule fields, not results or game records, can be updated directly');

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000801';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000801","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[{"game_number":1,"winner_member_id":"00000000-0000-0000-0000-000000000821"}]', 'report')
$$,'22023',NULL,'Incomplete BO3 is rejected');

SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[{"game_number":1,"winner_member_id":"00000000-0000-0000-0000-000000000821","replay_url":"https://replay.pokemonshowdown.com.evil.test/foo"},
      {"game_number":2,"winner_member_id":"00000000-0000-0000-0000-000000000821"}]', 'report')
$$,'22023',NULL,'Replay URLs must be on the HTTPS Showdown origin');

SELECT lives_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[{"game_number":1,"winner_member_id":"00000000-0000-0000-0000-000000000821","replay_url":"https://replay.pokemonshowdown.com/qa-game-1"},
      {"game_number":2,"winner_member_id":"00000000-0000-0000-0000-000000000821"}]', 'report')
$$,'Complete series is submitted as a reviewable report');

SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[]','confirm',(SELECT result_revision FROM public.matches WHERE id='00000000-0000-0000-0000-000000000841'))
$$,'42501',NULL,'Reporting coach cannot self-confirm');
RESET ROLE;

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000802';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000802","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[]','confirm','00000000-0000-0000-0000-000000000000')
$$,'55000',NULL,'Stale confirmation is rejected');
SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[{"game_number":1,"winner_member_id":"00000000-0000-0000-0000-000000000822"},
      {"game_number":2,"winner_member_id":"00000000-0000-0000-0000-000000000822"}]', 'report')
$$,'55000',NULL,'Opponent cannot silently overwrite a pending submission');
SELECT lives_ok($$
  SELECT public.dispute_match_result('00000000-0000-0000-0000-000000000841',
    (SELECT result_revision FROM public.matches WHERE id='00000000-0000-0000-0000-000000000841'),
    'The reported first game winner does not match the replay.',
    'https://replay.pokemonshowdown.com/qa-evidence-2')
$$,'Opponent can dispute a report instead of overwriting it');
SELECT is((SELECT status FROM public.matches WHERE id='00000000-0000-0000-0000-000000000841'),
 'disputed','Dispute freezes match result');
SELECT ok((SELECT evidence_urls @> ARRAY['https://replay.pokemonshowdown.com/qa-game-1','https://replay.pokemonshowdown.com/qa-evidence-2']
  FROM public.disputes WHERE match_id='00000000-0000-0000-0000-000000000841'),
 'Submitted replay evidence is preserved in commissioner case');
SELECT throws_ok($$
  SELECT public.report_and_confirm_match_result('00000000-0000-0000-0000-000000000841',
    '[]','confirm',(SELECT result_revision FROM public.matches WHERE id='00000000-0000-0000-0000-000000000841'))
$$,'55000',NULL,'Open dispute blocks confirmation');
RESET ROLE;

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000803';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000803","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT lives_ok($$
  SELECT public.resolve_dispute_ruling((SELECT id FROM public.disputes WHERE match_id='00000000-0000-0000-0000-000000000841'),
    'overturn_result','Replay reviewed by uninvolved commissioner.',
    '00000000-0000-0000-0000-000000000822',0,2)
$$,'Uninvolved commissioner uses existing ruling RPC to adjudicate result');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
