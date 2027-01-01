-- Freeze submitted game reports while the opponent reviews the exact revision.
-- No replay downloads: URLs are optional evidence and never treated as proof of a result.
BEGIN;

ALTER TABLE public.matches
  ADD COLUMN result_revision uuid NOT NULL DEFAULT gen_random_uuid();

-- Player/commissioner mutations to scores and games must use the audited RPCs.
-- Scheduling still uses the existing participant/commissioner RLS policy.
REVOKE INSERT, UPDATE, DELETE ON public.matches FROM authenticated, anon, PUBLIC;
GRANT UPDATE (scheduled_time, calendar_event_id) ON public.matches TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.match_games FROM authenticated, anon, PUBLIC;
REVOKE INSERT ON public.disputes FROM authenticated, anon, PUBLIC;

ALTER FUNCTION public.report_and_confirm_match_result(uuid, jsonb, text)
  RENAME TO apply_match_result_internal;
REVOKE ALL ON FUNCTION public.apply_match_result_internal(uuid, jsonb, text)
  FROM PUBLIC, authenticated, anon;

CREATE FUNCTION public.valid_showdown_replay_url(p_url text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT p_url IS NOT NULL AND char_length(p_url) <= 400
    AND p_url ~ '^https://replay[.]pokemonshowdown[.]com/[A-Za-z0-9][A-Za-z0-9-]*$'
$$;

-- Run while holding the match row lock; the inner RPC writes games, score, and
-- audit log atomically. Validate in the database too, not just in the client.
CREATE FUNCTION public.report_and_confirm_match_result(
  p_match_id uuid,
  p_games jsonb DEFAULT '[]'::jsonb,
  p_action text DEFAULT 'report',
  p_expected_revision uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_member uuid;
  v_game jsonb;
  v_winner uuid;
  v_wins_a int := 0;
  v_wins_b int := 0;
  v_clinch int;
  v_index int;
  v_url text;
  v_seen_urls text[] := '{}';
  v_k text;
  v_result jsonb;
  v_revision uuid;
  v_games jsonb;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT id INTO v_member FROM public.league_members
    WHERE league_id = v_match.league_id AND user_id = auth.uid()
      AND status = 'active' AND id IN (v_match.coach_a_member_id, v_match.coach_b_member_id);
  IF v_member IS NULL THEN
    RAISE EXCEPTION 'Only match participants may report or confirm.' USING ERRCODE = '42501';
  END IF;
  IF v_match.is_bye OR v_match.coach_b_member_id IS NULL THEN
    RAISE EXCEPTION 'Cannot report a bye.' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes
    WHERE match_id = p_match_id AND status IN ('open', 'under_review')) THEN
    RAISE EXCEPTION 'An open dispute must be resolved first.' USING ERRCODE = '55000';
  END IF;

  IF p_action = 'report' THEN
    IF v_match.status NOT IN ('scheduled', 'ready', 'in_progress') THEN
      RAISE EXCEPTION 'This result cannot be replaced; review, confirm or dispute the submitted result.'
        USING ERRCODE = '55000';
    END IF;
    v_games := p_games;
  ELSIF p_action = 'confirm' THEN
    IF v_match.status <> 'awaiting_confirmation' THEN
      RAISE EXCEPTION 'Match is not awaiting confirmation.' USING ERRCODE = '55000';
    END IF;
    IF p_expected_revision IS DISTINCT FROM v_match.result_revision THEN
      RAISE EXCEPTION 'Report changed; refresh and review the current report before confirming.'
        USING ERRCODE = '55000';
    END IF;
    IF (v_member = v_match.coach_a_member_id AND v_match.coach_a_confirmed_at IS NOT NULL)
       OR (v_member = v_match.coach_b_member_id AND v_match.coach_b_confirmed_at IS NOT NULL)
       OR (v_match.coach_a_confirmed_at IS NULL AND v_match.coach_b_confirmed_at IS NULL) THEN
      RAISE EXCEPTION 'Only the reporting coach''s opponent may confirm.' USING ERRCODE = '42501';
    END IF;
    SELECT jsonb_agg(jsonb_build_object(
        'game_number', game_number, 'winner_member_id', winner_member_id,
        'coach_a_kos', coach_a_kos, 'coach_b_kos', coach_b_kos,
        'coach_a_indirect_kos', coach_a_indirect_kos, 'coach_b_indirect_kos', coach_b_indirect_kos,
        'replay_url', replay_url
      ) ORDER BY game_number)
      INTO v_games FROM public.match_games WHERE match_id = p_match_id;
  ELSE
    RAISE EXCEPTION 'Invalid match result action.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_games) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expected game records.' USING ERRCODE = '22023';
  END IF;
  v_clinch := v_match.best_of / 2 + 1;
  IF jsonb_array_length(v_games) NOT BETWEEN v_clinch AND v_match.best_of THEN
    RAISE EXCEPTION 'Report must contain a complete best-of-% series.', v_match.best_of USING ERRCODE = '22023';
  END IF;

  FOR v_index IN 0 .. jsonb_array_length(v_games) - 1 LOOP
    v_game := v_games->v_index;
    IF jsonb_typeof(v_game) IS DISTINCT FROM 'object'
       OR (v_game->>'game_number') IS DISTINCT FROM (v_index + 1)::text THEN
      RAISE EXCEPTION 'Game numbers must be consecutive from 1.' USING ERRCODE = '22023';
    END IF;
    IF v_wins_a = v_clinch OR v_wins_b = v_clinch THEN
      RAISE EXCEPTION 'No games may be reported after the series is clinched.' USING ERRCODE = '22023';
    END IF;
    v_winner := (v_game->>'winner_member_id')::uuid;
    IF v_winner = v_match.coach_a_member_id THEN
      v_wins_a := v_wins_a + 1;
    ELSIF v_winner = v_match.coach_b_member_id THEN
      v_wins_b := v_wins_b + 1;
    ELSE
      RAISE EXCEPTION 'Every game must have a participating winner.' USING ERRCODE = '22023';
    END IF;
    FOREACH v_k IN ARRAY ARRAY['coach_a_kos','coach_b_kos','coach_a_indirect_kos','coach_b_indirect_kos'] LOOP
      IF COALESCE(v_game->>v_k,'0') !~ '^[0-6]$' THEN
        RAISE EXCEPTION 'KO counts must be integers between 0 and 6.' USING ERRCODE = '22023';
      END IF;
    END LOOP;
    v_url := NULLIF(trim(v_game->>'replay_url'), '');
    IF v_url IS NOT NULL THEN
      IF NOT public.valid_showdown_replay_url(v_url) OR v_url = ANY(v_seen_urls) THEN
        RAISE EXCEPTION 'Use a distinct HTTPS Pokémon Showdown replay URL for each game.' USING ERRCODE = '22023';
      END IF;
      v_seen_urls := array_append(v_seen_urls, v_url);
    END IF;
  END LOOP;
  IF v_wins_a <> v_clinch AND v_wins_b <> v_clinch THEN
    RAISE EXCEPTION 'Report must contain a completed series.' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'confirm' AND (
    v_wins_a <> v_match.coach_a_games_won OR v_wins_b <> v_match.coach_b_games_won
    OR v_match.winner_member_id IS DISTINCT FROM
      CASE WHEN v_wins_a > v_wins_b THEN v_match.coach_a_member_id ELSE v_match.coach_b_member_id END
  ) THEN
    RAISE EXCEPTION 'Stored score and game records disagree; dispute the result.' USING ERRCODE = '55000';
  END IF;
  v_result := public.apply_match_result_internal(p_match_id, p_games, p_action);
  IF p_action = 'report' THEN
    UPDATE public.matches SET result_revision = gen_random_uuid()
      WHERE id = p_match_id RETURNING result_revision INTO v_revision;
  ELSE
    v_revision := v_match.result_revision;
  END IF;
  RETURN v_result || jsonb_build_object('result_revision', v_revision);
END;
$$;
REVOKE ALL ON FUNCTION public.report_and_confirm_match_result(uuid, jsonb, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_and_confirm_match_result(uuid, jsonb, text, uuid)
  TO authenticated;

CREATE FUNCTION public.dispute_match_result(
  p_match_id uuid, p_expected_revision uuid, p_reason text,
  p_replay_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_member uuid;
  v_evidence text[];
  v_dispute_id uuid;
  v_url text := NULLIF(trim(p_replay_url), '');
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT id INTO v_member FROM public.league_members
    WHERE league_id = v_match.league_id AND user_id = auth.uid()
      AND status = 'active' AND id IN (v_match.coach_a_member_id, v_match.coach_b_member_id);
  IF v_member IS NULL THEN
    RAISE EXCEPTION 'Only match participants may dispute.' USING ERRCODE = '42501';
  END IF;
  IF v_match.status <> 'awaiting_confirmation'
      OR p_expected_revision IS DISTINCT FROM v_match.result_revision THEN
    RAISE EXCEPTION 'Report changed; refresh before opening a dispute.' USING ERRCODE = '55000';
  END IF;
  IF p_reason IS NULL OR char_length(trim(p_reason)) NOT BETWEEN 10 AND 1000 THEN
    RAISE EXCEPTION 'Describe the disagreement in 10–1000 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_url IS NOT NULL AND NOT public.valid_showdown_replay_url(v_url) THEN
    RAISE EXCEPTION 'Use an HTTPS Pokémon Showdown replay URL.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes
    WHERE match_id = p_match_id AND status IN ('open', 'under_review')) THEN
    RAISE EXCEPTION 'A dispute already exists.' USING ERRCODE = '55000';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT replay_url), '{}') INTO v_evidence
    FROM public.match_games
    WHERE match_id = p_match_id AND public.valid_showdown_replay_url(replay_url);
  IF v_url IS NOT NULL AND NOT (v_url = ANY(v_evidence)) THEN
    v_evidence := array_append(v_evidence, v_url);
  END IF;
  INSERT INTO public.disputes (league_id, match_id, opened_by_member_id, reason, evidence_urls)
    VALUES (v_match.league_id, p_match_id, v_member, trim(p_reason), v_evidence)
    RETURNING id INTO v_dispute_id;
  UPDATE public.matches SET status = 'disputed', completed_at = NULL WHERE id = p_match_id;
  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  ) VALUES (
    v_match.league_id, auth.uid(), v_member, 'match_result_disputed', 'dispute', v_dispute_id,
    trim(p_reason), jsonb_build_object('match_id', p_match_id, 'result_revision', p_expected_revision)
  );
  RETURN jsonb_build_object('dispute_id', v_dispute_id, 'status', 'disputed');
END;
$$;
REVOKE ALL ON FUNCTION public.dispute_match_result(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispute_match_result(uuid, uuid, text, text) TO authenticated;

-- Active disputes are resolved through the existing recused, audited ruling
-- path, not the convenience score override.
ALTER FUNCTION public.commissioner_override_match_result(uuid, uuid, int, int, text)
  RENAME TO commissioner_override_match_result_internal;
REVOKE ALL ON FUNCTION public.commissioner_override_match_result_internal(uuid, uuid, int, int, text)
  FROM PUBLIC, authenticated, anon;
CREATE FUNCTION public.commissioner_override_match_result(
  p_match_id uuid, p_winner_member_id uuid, p_games_a int, p_games_b int,
  p_justification text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.league_members
    WHERE league_id = v_match.league_id AND user_id = auth.uid() AND status = 'active'
      AND role IN ('commissioner', 'co_commissioner')
      AND id NOT IN (v_match.coach_a_member_id, COALESCE(v_match.coach_b_member_id, v_match.coach_a_member_id))
  ) THEN
    RAISE EXCEPTION 'Only an uninvolved commissioner may override a result.' USING ERRCODE = '42501';
  END IF;
  IF v_match.status IN ('disputed', 'bye', 'forfeit', 'completed')
    OR EXISTS (SELECT 1 FROM public.disputes WHERE match_id = p_match_id AND status IN ('open', 'under_review')) THEN
    RAISE EXCEPTION 'Use the dispute ruling workflow for this match.' USING ERRCODE = '55000';
  END IF;
  RETURN public.commissioner_override_match_result_internal(
    p_match_id, p_winner_member_id, p_games_a, p_games_b, p_justification
  );
END;
$$;
REVOKE ALL ON FUNCTION public.commissioner_override_match_result(uuid, uuid, int, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commissioner_override_match_result(uuid, uuid, int, int, text) TO authenticated;

COMMIT;
