-- ============================================================================
-- PokeDraft League Manager (PDLM) — Milestone B1 OTS Lock & Simultaneous Reveal
-- File: 20260329000003_ots_reveal_and_match_rpc.sql
--
-- Adds atomic `lock_and_evaluate_ots` SECURITY DEFINER RPC:
--   - Authenticates caller (`auth.uid()`) as match participant (`coach_a` or `coach_b`)
--   - Prevents overwriting an already locked OTS sheet (`locked_at IS NOT NULL`)
--   - Upserts and seals caller's `team_sheets` row (`locked_at = NOW()`)
--   - Evaluates simultaneous reveal gate (both coaches locked OR `scheduled_time <= NOW()`)
--   - Atomically flips `is_revealed = TRUE` on both sheets when triggered
--   - Appends `ots_sheet_locked` (and `ots_simultaneous_reveal`) to `league_audit_logs`
--     without leaking unrevealed sheet payloads into audit metadata.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.lock_and_evaluate_ots(
  p_match_id uuid,
  p_raw_pokepaste text,
  p_parsed_team jsonb,
  p_is_valid boolean
)
RETURNS TABLE (
  sheet_id uuid,
  locked_at timestamptz,
  is_revealed boolean,
  both_locked boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_match record;
  v_caller_member_id uuid;
  v_existing record;
  v_sheet_id uuid;
  v_locked_at timestamptz;
  v_both_locked boolean := FALSE;
  v_should_reveal boolean := FALSE;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to lock an Open Team Sheet.'
      USING ERRCODE = '42501';
  END IF;

  IF p_is_valid IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Cannot lock an invalid Open Team Sheet.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_match
  FROM public.matches m
  WHERE m.id = p_match_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % not found.', p_match_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_match.is_bye THEN
    RAISE EXCEPTION 'Bye matches do not accept Open Team Sheets.'
      USING ERRCODE = '55000';
  END IF;

  SELECT lm.id
  INTO v_caller_member_id
  FROM public.league_members lm
  WHERE lm.league_id = v_match.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND (lm.id = v_match.coach_a_member_id OR lm.id = v_match.coach_b_member_id)
  LIMIT 1;

  IF v_caller_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only competing coaches in this match may lock an OTS sheet.'
      USING ERRCODE = '42501';
  END IF;

  SELECT ts.id, ts.locked_at
  INTO v_existing
  FROM public.team_sheets ts
  WHERE ts.match_id = p_match_id
    AND ts.member_id = v_caller_member_id;

  IF FOUND AND v_existing.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Open Team Sheet is already locked and immutable.'
      USING ERRCODE = '55000';
  END IF;

  v_locked_at := NOW();

  INSERT INTO public.team_sheets (
    match_id,
    league_id,
    member_id,
    user_id,
    raw_pokepaste,
    parsed_team,
    validation_errors,
    is_valid,
    locked_at,
    is_revealed,
    revealed_at
  )
  VALUES (
    p_match_id,
    v_match.league_id,
    v_caller_member_id,
    v_caller_uid,
    p_raw_pokepaste,
    COALESCE(p_parsed_team, '[]'::jsonb),
    '[]'::jsonb,
    TRUE,
    v_locked_at,
    FALSE,
    NULL
  )
  ON CONFLICT (match_id, member_id)
  DO UPDATE SET
    raw_pokepaste = EXCLUDED.raw_pokepaste,
    parsed_team = EXCLUDED.parsed_team,
    validation_errors = '[]'::jsonb,
    is_valid = TRUE,
    locked_at = EXCLUDED.locked_at
  RETURNING id INTO v_sheet_id;

  -- Check if both Coach A and Coach B now have locked sheets
  v_both_locked := (
    v_match.coach_a_member_id IS NOT NULL
    AND v_match.coach_b_member_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.team_sheets ts_a
      WHERE ts_a.match_id = p_match_id
        AND ts_a.member_id = v_match.coach_a_member_id
        AND ts_a.locked_at IS NOT NULL
    )
    AND EXISTS (
      SELECT 1 FROM public.team_sheets ts_b
      WHERE ts_b.match_id = p_match_id
        AND ts_b.member_id = v_match.coach_b_member_id
        AND ts_b.locked_at IS NOT NULL
    )
  );

  v_should_reveal :=
    v_both_locked
    OR (v_match.scheduled_time IS NOT NULL AND v_match.scheduled_time <= NOW());

  INSERT INTO public.league_audit_logs (
    league_id,
    actor_user_id,
    actor_member_id,
    action,
    target_type,
    target_id,
    justification,
    metadata
  )
  VALUES (
    v_match.league_id,
    v_caller_uid,
    v_caller_member_id,
    'ots_sheet_locked',
    'team_sheet',
    v_sheet_id,
    'Coach cryptographically sealed Open Team Sheet for match.',
    jsonb_build_object(
      'match_id', p_match_id,
      'both_locked', v_both_locked,
      'revealed', v_should_reveal
    )
  );

  IF v_should_reveal THEN
    UPDATE public.team_sheets
    SET
      is_revealed = TRUE,
      revealed_at = COALESCE(revealed_at, NOW())
    WHERE match_id = p_match_id;

    IF v_match.status = 'scheduled' THEN
      UPDATE public.matches
      SET status = 'ready'
      WHERE id = p_match_id;
    END IF;

    INSERT INTO public.league_audit_logs (
      league_id,
      actor_user_id,
      actor_member_id,
      action,
      target_type,
      target_id,
      justification,
      metadata
    )
    VALUES (
      v_match.league_id,
      v_caller_uid,
      v_caller_member_id,
      'ots_simultaneous_reveal',
      'match',
      p_match_id,
      'Simultaneous OTS reveal gate triggered for both competing coaches.',
      jsonb_build_object(
        'match_id', p_match_id,
        'both_locked', v_both_locked
      )
    );
  END IF;

  RETURN QUERY
  SELECT
    v_sheet_id,
    v_locked_at,
    v_should_reveal,
    v_both_locked;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_and_evaluate_ots(uuid, text, jsonb, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lock_and_evaluate_ots(uuid, text, jsonb, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.lock_and_evaluate_ots(uuid, text, jsonb, boolean) TO authenticated;

COMMIT;
