-- ============================================================================
-- PokeDraft League Manager (PDLM) — Milestone A4 Draft War Room RPC Migration
-- File: 20260329000002_draft_war_room_rpc.sql
--
-- Adds atomic `commit_draft_pick` SECURITY DEFINER RPC preserving full
-- Playing-Commissioner Blindness:
--   - Verifies caller's JWT (`auth.uid()`) matches active `current_turn_member_id`
--   - Locks `draft_sessions FOR UPDATE`
--   - Validates species availability and coach budget
--   - Inserts `draft_picks`, `rosters`, and `league_audit_logs` atomically
--   - Counts top-3 sniped queues (`sniped_count`) WITHOUT leaking queue owners
--   - Removes drafted species from all `draft_queues` and re-compacts ranks
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.commit_draft_pick(
  p_draft_session_id uuid,
  p_species_id uuid,
  p_cost_paid int,
  p_tier_slot text,
  p_next_pick_number int,
  p_next_turn_member_id uuid,
  p_next_turn_expires_at timestamptz,
  p_is_completed boolean
)
RETURNS TABLE (
  pick_id uuid,
  pick_number int,
  round_number int,
  sniped_count int,
  remaining_budget int,
  session_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_session record;
  v_member record;
  v_pick_id uuid;
  v_round_number int;
  v_coach_count int;
  v_sniped_count int := 0;
  v_new_budget int;
  v_new_status text;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to submit a draft pick.'
      USING ERRCODE = '42501';
  END IF;

  IF p_cost_paid < 0 THEN
    RAISE EXCEPTION 'Draft pick cost cannot be negative.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_session
  FROM public.draft_sessions ds
  WHERE ds.id = p_draft_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draft session % not found.', p_draft_session_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status <> 'live' THEN
    RAISE EXCEPTION 'Draft session % is not live (status: %).', p_draft_session_id, v_session.status
      USING ERRCODE = '55000';
  END IF;

  SELECT lm.*
  INTO v_member
  FROM public.league_members lm
  WHERE lm.league_id = v_session.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
  LIMIT 1;

  IF v_member.id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: caller is not an active member of this league.'
      USING ERRCODE = '42501';
  END IF;

  IF v_session.current_turn_member_id IS DISTINCT FROM v_member.id THEN
    RAISE EXCEPTION 'Not on the clock: it is currently another coach turn.'
      USING ERRCODE = '42501';
  END IF;

  IF v_member.draft_budget_remaining < p_cost_paid THEN
    RAISE EXCEPTION 'Insufficient draft budget (% remaining, % required).',
      v_member.draft_budget_remaining, p_cost_paid
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.draft_picks dp
    WHERE dp.draft_session_id = p_draft_session_id
      AND dp.species_id = p_species_id
  ) OR EXISTS (
    SELECT 1 FROM public.rosters r
    WHERE r.league_id = v_session.league_id
      AND r.species_id = p_species_id
      AND r.is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Species % has already been drafted in this league.', p_species_id
      USING ERRCODE = '23505';
  END IF;

  v_coach_count := GREATEST(1, COALESCE(jsonb_array_length(v_session.draft_order), 1));
  v_round_number := ((v_session.current_pick_number - 1) / v_coach_count) + 1;

  INSERT INTO public.draft_picks (
    draft_session_id,
    league_id,
    member_id,
    species_id,
    pick_number,
    round_number,
    cost_paid,
    tier_slot,
    is_auto_pick
  )
  VALUES (
    p_draft_session_id,
    v_session.league_id,
    v_member.id,
    p_species_id,
    v_session.current_pick_number,
    v_round_number,
    p_cost_paid,
    p_tier_slot,
    FALSE
  )
  RETURNING id INTO v_pick_id;

  INSERT INTO public.rosters (
    league_id,
    member_id,
    species_id,
    acquisition_source,
    point_cost,
    tier_slot,
    is_active
  )
  VALUES (
    v_session.league_id,
    v_member.id,
    p_species_id,
    'draft',
    p_cost_paid,
    p_tier_slot,
    TRUE
  );

  v_new_budget := v_member.draft_budget_remaining - p_cost_paid;

  UPDATE public.league_members
  SET draft_budget_remaining = v_new_budget
  WHERE id = v_member.id;

  v_new_status := CASE WHEN p_is_completed THEN 'completed' ELSE 'live' END;

  UPDATE public.draft_sessions
  SET
    current_pick_number = CASE WHEN p_is_completed THEN v_session.current_pick_number ELSE p_next_pick_number END,
    current_turn_member_id = CASE WHEN p_is_completed THEN NULL ELSE p_next_turn_member_id END,
    turn_expires_at = CASE WHEN p_is_completed THEN NULL ELSE p_next_turn_expires_at END,
    status = v_new_status,
    completed_at = CASE WHEN p_is_completed THEN NOW() ELSE NULL END
  WHERE id = p_draft_session_id;

  -- Aggregate sniped count (top 3 in other coaches' private queues) without leaking queue ownership
  SELECT COUNT(*)::int
  INTO v_sniped_count
  FROM public.draft_queues dq
  WHERE dq.draft_session_id = p_draft_session_id
    AND dq.species_id = p_species_id
    AND dq.member_id <> v_member.id
    AND dq.rank_order <= 3;

  -- Remove drafted species from all coaches' queues and compact rank_order cleanly
  DELETE FROM public.draft_queues
  WHERE draft_session_id = p_draft_session_id
    AND species_id = p_species_id;

  WITH ranked AS (
    SELECT
      dq.id,
      row_number() OVER (PARTITION BY dq.member_id ORDER BY dq.rank_order ASC) AS new_rank
    FROM public.draft_queues dq
    WHERE dq.draft_session_id = p_draft_session_id
  )
  UPDATE public.draft_queues dq
  SET rank_order = ranked.new_rank + 100000
  FROM ranked
  WHERE dq.id = ranked.id;

  UPDATE public.draft_queues
  SET rank_order = rank_order - 100000
  WHERE draft_session_id = p_draft_session_id
    AND rank_order > 100000;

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
    v_session.league_id,
    v_caller_uid,
    v_member.id,
    'draft_pick_submitted',
    'draft_pick',
    v_pick_id,
    'Coach submitted live draft pick via War Room.',
    jsonb_build_object(
      'draft_session_id', p_draft_session_id,
      'species_id', p_species_id,
      'pick_number', v_session.current_pick_number,
      'round_number', v_round_number,
      'cost_paid', p_cost_paid,
      'remaining_budget', v_new_budget
    )
  );

  RETURN QUERY
  SELECT
    v_pick_id,
    v_session.current_pick_number,
    v_round_number,
    v_sniped_count,
    v_new_budget,
    v_new_status;
END;
$$;

REVOKE ALL ON FUNCTION public.commit_draft_pick(uuid, uuid, int, text, int, uuid, timestamptz, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.commit_draft_pick(uuid, uuid, int, text, int, uuid, timestamptz, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.commit_draft_pick(uuid, uuid, int, text, int, uuid, timestamptz, boolean) TO authenticated;

COMMIT;
