-- ============================================================================
-- PokeDraft League Manager (PDLM) — Milestone B2 Season, Disputes & Transactions
-- File: 20260329000004_season_and_transactions_rpc.sql
--
-- Atomic SECURITY DEFINER RPCs (always invoked with caller's user JWT):
--   1. report_and_confirm_match_result
--   2. resolve_dispute_ruling (Play! Pokemon presets + Emergency Rematch Valve)
--   3. transfer_orphaned_roster
--   4. execute_accepted_trade
--   5. process_waiver_claims
-- ============================================================================

BEGIN;

-- 1. Match Result Reporting & Opponent Confirmation (with Direct + Indirect KOs)
CREATE OR REPLACE FUNCTION public.report_and_confirm_match_result(
  p_match_id uuid,
  p_games jsonb DEFAULT '[]'::jsonb,
  p_action text DEFAULT 'report'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_match record;
  v_caller_member_id uuid;
  v_indirect_enabled boolean := FALSE;
  v_game jsonb;
  v_idx int;
  v_game_num int;
  v_winner_id uuid;
  v_kos_a int;
  v_kos_b int;
  v_ind_a int;
  v_ind_b int;
  v_wins_a int := 0;
  v_wins_b int := 0;
  v_ko_diff_a int := 0;
  v_final_winner uuid := NULL;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('report', 'confirm') THEN
    RAISE EXCEPTION 'Invalid match result action: %', p_action
      USING ERRCODE = '22023';
  END IF;

  SELECT m.*
  INTO v_match
  FROM public.matches m
  WHERE m.id = p_match_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % not found.', p_match_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_match.is_bye THEN
    RAISE EXCEPTION 'Cannot report scores for a Bye match.'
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
    RAISE EXCEPTION 'Unauthorized: only match participants may report or confirm results.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE((l.config->'scoring'->>'indirect_ko_attribution')::boolean, FALSE)
  INTO v_indirect_enabled
  FROM public.leagues l
  WHERE l.id = v_match.league_id;

  IF p_action = 'report' THEN
    IF jsonb_typeof(p_games) <> 'array' OR jsonb_array_length(p_games) = 0 THEN
      RAISE EXCEPTION 'At least one game record must be provided when reporting a match result.'
        USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.match_games mg
    WHERE mg.match_id = p_match_id;

    FOR v_idx IN 0 .. jsonb_array_length(p_games) - 1 LOOP
      v_game := p_games->v_idx;
      v_game_num := COALESCE((v_game->>'game_number')::int, v_idx + 1);
      v_winner_id := NULLIF(trim(COALESCE(v_game->>'winner_member_id', '')), '')::uuid;
      v_kos_a := GREATEST(0, COALESCE((v_game->>'coach_a_kos')::int, 0));
      v_kos_b := GREATEST(0, COALESCE((v_game->>'coach_b_kos')::int, 0));
      v_ind_a := GREATEST(0, COALESCE((v_game->>'coach_a_indirect_kos')::int, 0));
      v_ind_b := GREATEST(0, COALESCE((v_game->>'coach_b_indirect_kos')::int, 0));

      IF v_winner_id IS NOT NULL
         AND v_winner_id <> v_match.coach_a_member_id
         AND v_winner_id <> v_match.coach_b_member_id
      THEN
        RAISE EXCEPTION 'Invalid game winner member ID: %', v_winner_id
          USING ERRCODE = '22023';
      END IF;

      IF v_winner_id = v_match.coach_a_member_id THEN
        v_wins_a := v_wins_a + 1;
      ELSIF v_winner_id = v_match.coach_b_member_id THEN
        v_wins_b := v_wins_b + 1;
      END IF;

      v_ko_diff_a := v_ko_diff_a + (v_kos_a - v_kos_b);
      IF v_indirect_enabled THEN
        v_ko_diff_a := v_ko_diff_a + (v_ind_a - v_ind_b);
      END IF;

      INSERT INTO public.match_games (
        match_id,
        league_id,
        game_number,
        winner_member_id,
        coach_a_kos,
        coach_b_kos,
        coach_a_indirect_kos,
        coach_b_indirect_kos,
        replay_url
      )
      VALUES (
        p_match_id,
        v_match.league_id,
        v_game_num,
        v_winner_id,
        v_kos_a,
        v_kos_b,
        v_ind_a,
        v_ind_b,
        NULLIF(trim(COALESCE(v_game->>'replay_url', '')), '')
      );
    END LOOP;

    IF v_wins_a > v_wins_b THEN
      v_final_winner := v_match.coach_a_member_id;
    ELSIF v_wins_b > v_wins_a THEN
      v_final_winner := v_match.coach_b_member_id;
    ELSE
      v_final_winner := NULL;
    END IF;

    UPDATE public.matches
    SET
      status = 'awaiting_confirmation',
      winner_member_id = v_final_winner,
      coach_a_games_won = v_wins_a,
      coach_b_games_won = v_wins_b,
      coach_a_ko_diff = v_ko_diff_a,
      coach_b_ko_diff = -v_ko_diff_a,
      coach_a_confirmed_at = CASE WHEN v_caller_member_id = coach_a_member_id THEN NOW() ELSE NULL END,
      coach_b_confirmed_at = CASE WHEN v_caller_member_id = coach_b_member_id THEN NOW() ELSE NULL END,
      completed_at = NULL
    WHERE id = p_match_id;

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
      'match_result_reported',
      'match',
      p_match_id,
      'Coach submitted match games awaiting opponent confirmation.',
      jsonb_build_object(
        'games_a', v_wins_a,
        'games_b', v_wins_b,
        'ko_diff_a', v_ko_diff_a,
        'indirect_ko_enabled', v_indirect_enabled
      )
    );

    RETURN jsonb_build_object(
      'match_id', p_match_id,
      'status', 'awaiting_confirmation',
      'winner_member_id', v_final_winner,
      'coach_a_games_won', v_wins_a,
      'coach_b_games_won', v_wins_b,
      'coach_a_ko_diff', v_ko_diff_a,
      'coach_b_ko_diff', -v_ko_diff_a
    );
  END IF;

  -- p_action = 'confirm'
  IF v_match.status <> 'awaiting_confirmation' THEN
    RAISE EXCEPTION 'Match is not awaiting confirmation (status: %).', v_match.status
      USING ERRCODE = '55000';
  END IF;

  IF (v_caller_member_id = v_match.coach_a_member_id AND v_match.coach_a_confirmed_at IS NOT NULL)
     OR (v_caller_member_id = v_match.coach_b_member_id AND v_match.coach_b_confirmed_at IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Waiting for opponent confirmation; reporting coach cannot self-confirm.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.matches
  SET
    coach_a_confirmed_at = CASE WHEN v_caller_member_id = coach_a_member_id THEN NOW() ELSE coach_a_confirmed_at END,
    coach_b_confirmed_at = CASE WHEN v_caller_member_id = coach_b_member_id THEN NOW() ELSE coach_b_confirmed_at END,
    status = 'completed',
    completed_at = NOW()
  WHERE id = p_match_id;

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
    'match_result_confirmed',
    'match',
    p_match_id,
    'Opponent confirmed reported match result.',
    jsonb_build_object(
      'winner_member_id', v_match.winner_member_id,
      'games_a', v_match.coach_a_games_won,
      'games_b', v_match.coach_b_games_won,
      'ko_diff_a', v_match.coach_a_ko_diff
    )
  );

  RETURN jsonb_build_object(
    'match_id', p_match_id,
    'status', 'completed',
    'winner_member_id', v_match.winner_member_id,
    'coach_a_games_won', v_match.coach_a_games_won,
    'coach_b_games_won', v_match.coach_b_games_won,
    'coach_a_ko_diff', v_match.coach_a_ko_diff,
    'coach_b_ko_diff', v_match.coach_b_ko_diff
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_and_confirm_match_result(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_and_confirm_match_result(uuid, jsonb, text) TO authenticated;

-- 2. Commissioner Dispute Ruling Console + Emergency Rematch Valve
CREATE OR REPLACE FUNCTION public.resolve_dispute_ruling(
  p_dispute_id uuid,
  p_ruling_type text,
  p_justification text,
  p_override_winner_member_id uuid DEFAULT NULL,
  p_override_games_a int DEFAULT NULL,
  p_override_games_b int DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_dispute record;
  v_match record;
  v_comm_member_id uuid;
  v_preserved_games int := 0;
  v_rematch_token text := NULL;
  v_new_match_status text;
  v_games_a int;
  v_games_b int;
  v_ko_diff_a int;
  v_winner uuid;
  v_resolution_note text;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to resolve disputes.'
      USING ERRCODE = '42501';
  END IF;

  IF p_ruling_type NOT IN (
    'double_game_loss',
    'game_loss_disconnect',
    'desync_replay',
    'anti_skew_forfeit',
    'overturn_result',
    'emergency_rematch_valve'
  ) THEN
    RAISE EXCEPTION 'Unsupported ruling type: %', p_ruling_type
      USING ERRCODE = '22023';
  END IF;

  IF p_justification IS NULL OR char_length(trim(p_justification)) < 15 THEN
    RAISE EXCEPTION 'Commissioner ruling justification must be at least 15 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT d.*
  INTO v_dispute
  FROM public.disputes d
  WHERE d.id = p_dispute_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found.', p_dispute_id
      USING ERRCODE = 'P0002';
  END IF;

  SELECT m.*
  INTO v_match
  FROM public.matches m
  WHERE m.id = v_dispute.match_id
  FOR UPDATE;

  -- Self-Dispute Recusal Guard: commissioner cannot adjudicate a match they played in
  IF v_caller_uid IN (
    SELECT lm.user_id
    FROM public.league_members lm
    WHERE lm.id IN (v_match.coach_a_member_id, v_match.coach_b_member_id)
  ) THEN
    RAISE EXCEPTION 'Self-dispute recusal violation: a commissioner participating in this match cannot issue rulings.'
      USING ERRCODE = '42501';
  END IF;

  SELECT lm.id
  INTO v_comm_member_id
  FROM public.league_members lm
  WHERE lm.league_id = v_dispute.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only an uninvolved commissioner may resolve this dispute.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::int
  INTO v_preserved_games
  FROM public.match_games mg
  WHERE mg.match_id = v_match.id;

  v_games_a := v_match.coach_a_games_won;
  v_games_b := v_match.coach_b_games_won;
  v_ko_diff_a := v_match.coach_a_ko_diff;
  v_winner := v_match.winner_member_id;

  IF p_ruling_type = 'double_game_loss' THEN
    v_new_match_status := 'forfeit';
    v_winner := NULL;
    v_games_a := 0;
    v_games_b := 0;
    v_ko_diff_a := 0;
    UPDATE public.matches
    SET
      status = 'forfeit',
      winner_member_id = NULL,
      coach_a_games_won = 0,
      coach_b_games_won = 0,
      coach_a_ko_diff = 0,
      coach_b_ko_diff = 0,
      completed_at = NOW()
    WHERE id = v_match.id;

  ELSIF p_ruling_type = 'anti_skew_forfeit' THEN
    IF p_override_winner_member_id IS NULL
       OR (p_override_winner_member_id <> v_match.coach_a_member_id
           AND p_override_winner_member_id <> v_match.coach_b_member_id)
    THEN
      RAISE EXCEPTION 'Anti-Skew Forfeit requires specifying one competing coach as winner.'
        USING ERRCODE = '22023';
    END IF;
    v_new_match_status := 'forfeit';
    v_winner := p_override_winner_member_id;
    -- Anti-Skew caps: 1-0 game diff (+/-1), +/-2 KO diff
    IF v_winner = v_match.coach_a_member_id THEN
      v_games_a := 1;
      v_games_b := 0;
      v_ko_diff_a := 2;
    ELSE
      v_games_a := 0;
      v_games_b := 1;
      v_ko_diff_a := -2;
    END IF;
    UPDATE public.matches
    SET
      status = 'forfeit',
      winner_member_id = v_winner,
      coach_a_games_won = v_games_a,
      coach_b_games_won = v_games_b,
      coach_a_ko_diff = v_ko_diff_a,
      coach_b_ko_diff = -v_ko_diff_a,
      completed_at = NOW()
    WHERE id = v_match.id;

  ELSIF p_ruling_type = 'game_loss_disconnect' THEN
    IF p_override_winner_member_id = v_match.coach_a_member_id THEN
      v_games_a := COALESCE(p_override_games_a, v_games_a + 1);
      v_games_b := COALESCE(p_override_games_b, v_games_b);
    ELSIF p_override_winner_member_id = v_match.coach_b_member_id THEN
      v_games_a := COALESCE(p_override_games_a, v_games_a);
      v_games_b := COALESCE(p_override_games_b, v_games_b + 1);
    ELSE
      v_games_a := COALESCE(p_override_games_a, v_games_a);
      v_games_b := COALESCE(p_override_games_b, v_games_b);
    END IF;

    IF v_games_a > v_match.best_of / 2 THEN
      v_new_match_status := 'completed';
      v_winner := v_match.coach_a_member_id;
    ELSIF v_games_b > v_match.best_of / 2 THEN
      v_new_match_status := 'completed';
      v_winner := v_match.coach_b_member_id;
    ELSE
      v_new_match_status := 'in_progress';
      v_winner := NULL;
    END IF;

    UPDATE public.matches
    SET
      status = v_new_match_status,
      winner_member_id = v_winner,
      coach_a_games_won = v_games_a,
      coach_b_games_won = v_games_b,
      completed_at = CASE WHEN v_new_match_status = 'completed' THEN NOW() ELSE NULL END
    WHERE id = v_match.id;

  ELSIF p_ruling_type = 'desync_replay' THEN
    v_new_match_status := 'in_progress';
    UPDATE public.matches
    SET
      status = 'in_progress',
      completed_at = NULL
    WHERE id = v_match.id;

  ELSIF p_ruling_type = 'overturn_result' THEN
    v_new_match_status := 'completed';
    v_winner := COALESCE(p_override_winner_member_id, v_match.winner_member_id);
    v_games_a := COALESCE(p_override_games_a, v_games_a);
    v_games_b := COALESCE(p_override_games_b, v_games_b);
    UPDATE public.matches
    SET
      status = 'completed',
      winner_member_id = v_winner,
      coach_a_games_won = v_games_a,
      coach_b_games_won = v_games_b,
      completed_at = NOW()
    WHERE id = v_match.id;

  ELSIF p_ruling_type = 'emergency_rematch_valve' THEN
    -- Preserve completed match_games rows intact; mint private rematch token
    v_rematch_token := 'RMV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
    v_new_match_status := 'in_progress';

    UPDATE public.matches
    SET
      status = 'in_progress',
      completed_at = NULL
    WHERE id = v_match.id;

    INSERT INTO public.match_activity_logs (
      match_id,
      league_id,
      actor_member_id,
      event_type,
      payload
    )
    VALUES (
      v_match.id,
      v_dispute.league_id,
      v_comm_member_id,
      'emergency_rematch_valve',
      jsonb_build_object(
        'rematch_token', v_rematch_token,
        'preserved_games_count', v_preserved_games,
        'dispute_id', p_dispute_id
      )
    );
  END IF;

  v_resolution_note := CASE
    WHEN v_rematch_token IS NOT NULL THEN
      '[' || p_ruling_type || ' | token=' || v_rematch_token || ' | preserved_games=' || v_preserved_games || '] ' || trim(p_justification)
    ELSE
      '[' || p_ruling_type || '] ' || trim(p_justification)
  END;

  UPDATE public.disputes
  SET
    status = 'resolved',
    resolved_by_member_id = v_comm_member_id,
    resolution_notes = v_resolution_note,
    resolved_at = NOW()
  WHERE id = p_dispute_id;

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
    v_dispute.league_id,
    v_caller_uid,
    v_comm_member_id,
    CASE WHEN p_ruling_type = 'emergency_rematch_valve' THEN 'emergency_rematch_minted' ELSE 'dispute_resolved' END,
    'dispute',
    p_dispute_id,
    trim(p_justification),
    jsonb_build_object(
      'match_id', v_match.id,
      'ruling_type', p_ruling_type,
      'match_status', v_new_match_status,
      'winner_member_id', v_winner,
      'games_a', v_games_a,
      'games_b', v_games_b,
      'preserved_games_count', v_preserved_games,
      'rematch_token', v_rematch_token
    )
  );

  RETURN jsonb_build_object(
    'dispute_id', p_dispute_id,
    'match_id', v_match.id,
    'ruling_type', p_ruling_type,
    'match_status', v_new_match_status,
    'rematch_token', v_rematch_token,
    'preserved_games_count', v_preserved_games
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_dispute_ruling(uuid, text, text, uuid, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_dispute_ruling(uuid, text, text, uuid, int, int) TO authenticated;

-- 3. Orphaned Roster Transfer (preserves all prior legitimate match results & rosters)
CREATE OR REPLACE FUNCTION public.transfer_orphaned_roster(
  p_league_id uuid,
  p_outgoing_member_id uuid,
  p_replacement_user_id uuid,
  p_new_team_name text,
  p_justification text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_comm_member_id uuid;
  v_outgoing record;
  v_existing_replacement record;
  v_preserved_roster_count int := 0;
  v_preserved_matches_count int := 0;
  v_final_team_name text;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_justification IS NULL OR char_length(trim(p_justification)) < 15 THEN
    RAISE EXCEPTION 'Orphaned roster transfer requires at least 15 characters of justification.'
      USING ERRCODE = '22023';
  END IF;

  SELECT lm.id
  INTO v_comm_member_id
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only a commissioner may transfer an orphaned roster.'
      USING ERRCODE = '42501';
  END IF;

  SELECT lm.*
  INTO v_outgoing
  FROM public.league_members lm
  WHERE lm.id = p_outgoing_member_id
    AND lm.league_id = p_league_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Outgoing league member % not found.', p_outgoing_member_id
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_replacement_user_id) THEN
    RAISE EXCEPTION 'Replacement profile % does not exist.', p_replacement_user_id
      USING ERRCODE = 'P0002';
  END IF;

  SELECT lm.id, lm.role, lm.status
  INTO v_existing_replacement
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = p_replacement_user_id;

  IF FOUND THEN
    IF v_existing_replacement.role IN ('coach', 'commissioner', 'co_commissioner')
       AND v_existing_replacement.status = 'active'
    THEN
      RAISE EXCEPTION 'Replacement user is already an active participant in this league.'
        USING ERRCODE = '22023';
    ELSE
      -- Clean up spectator or dropped prior membership before reassigning slot
      DELETE FROM public.league_members WHERE id = v_existing_replacement.id;
    END IF;
  END IF;

  v_final_team_name := COALESCE(NULLIF(trim(COALESCE(p_new_team_name, '')), ''), v_outgoing.team_name);

  UPDATE public.league_members
  SET
    user_id = p_replacement_user_id,
    team_name = v_final_team_name,
    status = 'active',
    is_playing = TRUE
  WHERE id = p_outgoing_member_id;

  SELECT COUNT(*)::int INTO v_preserved_roster_count
  FROM public.rosters r
  WHERE r.member_id = p_outgoing_member_id
    AND r.is_active = TRUE;

  SELECT COUNT(*)::int INTO v_preserved_matches_count
  FROM public.matches m
  WHERE m.league_id = p_league_id
    AND (m.coach_a_member_id = p_outgoing_member_id OR m.coach_b_member_id = p_outgoing_member_id);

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
    p_league_id,
    v_caller_uid,
    v_comm_member_id,
    'orphaned_roster_transferred',
    'league_member',
    p_outgoing_member_id,
    trim(p_justification),
    jsonb_build_object(
      'outgoing_user_id', v_outgoing.user_id,
      'replacement_user_id', p_replacement_user_id,
      'previous_team_name', v_outgoing.team_name,
      'new_team_name', v_final_team_name,
      'preserved_roster_count', v_preserved_roster_count,
      'preserved_matches_count', v_preserved_matches_count
    )
  );

  RETURN jsonb_build_object(
    'member_id', p_outgoing_member_id,
    'outgoing_user_id', v_outgoing.user_id,
    'replacement_user_id', p_replacement_user_id,
    'team_name', v_final_team_name,
    'preserved_roster_count', v_preserved_roster_count,
    'preserved_matches_count', v_preserved_matches_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_orphaned_roster(uuid, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_orphaned_roster(uuid, uuid, uuid, text, text) TO authenticated;

-- 4. Atomic Multi-Asset Trade Execution
CREATE OR REPLACE FUNCTION public.execute_accepted_trade(
  p_trade_id uuid,
  p_auto_complete boolean DEFAULT TRUE
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_trade record;
  v_caller_member_id uuid;
  v_is_commissioner boolean := FALSE;
  v_item record;
  v_items_swapped int := 0;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to execute a trade.'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.*
  INTO v_trade
  FROM public.trades t
  WHERE t.id = p_trade_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trade % not found.', p_trade_id
      USING ERRCODE = 'P0002';
  END IF;

  SELECT lm.id, (lm.role IN ('commissioner', 'co_commissioner'))
  INTO v_caller_member_id, v_is_commissioner
  FROM public.league_members lm
  WHERE lm.league_id = v_trade.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
  LIMIT 1;

  IF v_caller_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: caller is not an active member of this league.'
      USING ERRCODE = '42501';
  END IF;

  IF v_trade.status = 'proposed' THEN
    IF v_caller_member_id <> v_trade.recipient_member_id THEN
      RAISE EXCEPTION 'Only the recipient coach may accept a proposed trade.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_trade.status = 'accepted' THEN
    IF NOT v_is_commissioner THEN
      RAISE EXCEPTION 'Only a commissioner may finalize an accepted trade.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Trade % cannot be executed from status %.', p_trade_id, v_trade.status
      USING ERRCODE = '55000';
  END IF;

  -- Verify all trade items exist and are actively owned by their respective sender
  FOR v_item IN
    SELECT ti.*
    FROM public.trade_items ti
    WHERE ti.trade_id = p_trade_id
    ORDER BY ti.created_at ASC
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.rosters r
      WHERE r.id = v_item.roster_id
        AND r.league_id = v_trade.league_id
        AND r.member_id = v_item.from_member_id
        AND r.is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Roster asset % is no longer active or owned by sending coach.', v_item.roster_id
        USING ERRCODE = '55000';
    END IF;
    v_items_swapped := v_items_swapped + 1;
  END LOOP;

  IF v_items_swapped = 0 THEN
    RAISE EXCEPTION 'Trade % has no trade items.', p_trade_id
      USING ERRCODE = '22023';
  END IF;

  IF NOT p_auto_complete AND v_trade.status = 'proposed' THEN
    UPDATE public.trades
    SET
      status = 'accepted',
      responded_at = NOW()
    WHERE id = p_trade_id;

    INSERT INTO public.league_audit_logs (
      league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
    )
    VALUES (
      v_trade.league_id, v_caller_uid, v_caller_member_id, 'trade_accepted', 'trade', p_trade_id,
      'Recipient accepted proposed trade awaiting commissioner completion.',
      jsonb_build_object('fairness_score', v_trade.fairness_score, 'item_count', v_items_swapped)
    );

    RETURN jsonb_build_object(
      'trade_id', p_trade_id,
      'status', 'accepted',
      'items_swapped', 0
    );
  END IF;

  -- Atomically transfer ownership of every traded roster slot
  FOR v_item IN
    SELECT ti.*
    FROM public.trade_items ti
    WHERE ti.trade_id = p_trade_id
  LOOP
    UPDATE public.rosters
    SET
      member_id = v_item.to_member_id,
      acquisition_source = 'trade',
      acquired_at = NOW()
    WHERE id = v_item.roster_id
      AND league_id = v_trade.league_id
      AND is_active = TRUE;
  END LOOP;

  UPDATE public.trades
  SET
    status = 'completed',
    responded_at = COALESCE(responded_at, NOW()),
    completed_at = NOW()
  WHERE id = p_trade_id;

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
    v_trade.league_id,
    v_caller_uid,
    v_caller_member_id,
    'trade_completed',
    'trade',
    p_trade_id,
    'Atomic multi-asset roster trade executed.',
    jsonb_build_object(
      'proposer_member_id', v_trade.proposer_member_id,
      'recipient_member_id', v_trade.recipient_member_id,
      'items_swapped', v_items_swapped,
      'fairness_score', v_trade.fairness_score
    )
  );

  RETURN jsonb_build_object(
    'trade_id', p_trade_id,
    'status', 'completed',
    'items_swapped', v_items_swapped
  );
END;
$$;

REVOKE ALL ON FUNCTION public.execute_accepted_trade(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.execute_accepted_trade(uuid, boolean) TO authenticated;

-- 5. Blind FAB / Rolling-Priority Waiver Batch Processor
CREATE OR REPLACE FUNCTION public.process_waiver_claims(
  p_league_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_comm_member_id uuid;
  v_waiver_system text;
  v_claim record;
  v_member_budget int;
  v_already_owned boolean;
  v_drop_valid boolean;
  v_approved int := 0;
  v_rejected int := 0;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to process waivers.'
      USING ERRCODE = '42501';
  END IF;

  SELECT lm.id
  INTO v_comm_member_id
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only a commissioner may process waiver claims.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(l.config->'governance'->>'waiver_system', 'fab')
  INTO v_waiver_system
  FROM public.leagues l
  WHERE l.id = p_league_id;

  FOR v_claim IN
    SELECT
      wc.*,
      COALESCE(lm.waiver_priority, 999) AS member_waiver_priority
    FROM public.waiver_claims wc
    JOIN public.league_members lm
      ON lm.id = wc.member_id
    WHERE wc.league_id = p_league_id
      AND wc.status = 'pending'
    ORDER BY
      CASE WHEN v_waiver_system = 'fab' THEN wc.faab_bid ELSE 0 END DESC,
      CASE WHEN v_waiver_system <> 'fab' THEN COALESCE(lm.waiver_priority, 999) ELSE 0 END ASC,
      wc.priority_rank ASC,
      wc.created_at ASC
    FOR UPDATE OF wc
  LOOP
    SELECT EXISTS (
      SELECT 1
      FROM public.rosters r
      WHERE r.league_id = p_league_id
        AND r.species_id = v_claim.add_species_id
        AND r.is_active = TRUE
    )
    INTO v_already_owned;

    SELECT lm.draft_budget_remaining
    INTO v_member_budget
    FROM public.league_members lm
    WHERE lm.id = v_claim.member_id
    FOR UPDATE;

    v_drop_valid := TRUE;
    IF v_claim.drop_roster_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.rosters r
        WHERE r.id = v_claim.drop_roster_id
          AND r.league_id = p_league_id
          AND r.member_id = v_claim.member_id
          AND r.is_active = TRUE
      )
      INTO v_drop_valid;
    END IF;

    IF v_already_owned
       OR NOT v_drop_valid
       OR (v_waiver_system = 'fab' AND v_member_budget < v_claim.faab_bid)
    THEN
      UPDATE public.waiver_claims
      SET
        status = 'rejected',
        processed_at = NOW()
      WHERE id = v_claim.id;
      v_rejected := v_rejected + 1;
      CONTINUE;
    END IF;

    IF v_claim.drop_roster_id IS NOT NULL THEN
      UPDATE public.rosters
      SET
        is_active = FALSE,
        dropped_at = NOW()
      WHERE id = v_claim.drop_roster_id;
    END IF;

    INSERT INTO public.rosters (
      league_id,
      member_id,
      species_id,
      acquisition_source,
      point_cost,
      is_active
    )
    VALUES (
      p_league_id,
      v_claim.member_id,
      v_claim.add_species_id,
      'waiver',
      v_claim.faab_bid,
      TRUE
    );

    IF v_waiver_system = 'fab' AND v_claim.faab_bid > 0 THEN
      UPDATE public.league_members
      SET draft_budget_remaining = draft_budget_remaining - v_claim.faab_bid
      WHERE id = v_claim.member_id;
    END IF;

    UPDATE public.waiver_claims
    SET
      status = 'approved',
      processed_at = NOW()
    WHERE id = v_claim.id;

    v_approved := v_approved + 1;
  END LOOP;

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
    p_league_id,
    v_caller_uid,
    v_comm_member_id,
    'waiver_processed',
    'league',
    p_league_id,
    'Processed pending league waiver claims atomically.',
    jsonb_build_object(
      'waiver_system', v_waiver_system,
      'approved_count', v_approved,
      'rejected_count', v_rejected
    )
  );

  RETURN jsonb_build_object(
    'approved_count', v_approved,
    'rejected_count', v_rejected
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_waiver_claims(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_waiver_claims(uuid) TO authenticated;

COMMIT;
