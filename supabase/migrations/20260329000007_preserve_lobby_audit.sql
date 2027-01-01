-- Preserve append-only audit records while reopening pre-draft lobby seats.
-- The removed membership row is retained; the regular validated invite RPC
-- may reactivate it, preserving identity and avoiding a duplicate unique key.
-- Do not disable audit triggers or change the foreign key relationship.
DROP POLICY league_members_update ON public.league_members;
CREATE POLICY league_members_update ON public.league_members FOR UPDATE TO authenticated
  USING (public.is_league_commissioner(league_id) OR (user_id = auth.uid() AND status = 'active'))
  WITH CHECK (public.is_league_commissioner(league_id) OR (user_id = auth.uid() AND status = 'active'));

CREATE OR REPLACE FUNCTION public.accept_league_invite(
  p_token text,
  p_team_name text,
  p_team_logo_url text DEFAULT NULL,
  p_primary_color text DEFAULT '#D92D3A',
  p_secondary_color text DEFAULT '#1A202C'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_caller_email text;
  v_invite record;
  v_league record;
  v_planned int;
  v_joined int;
  v_budget int;
  v_member_id uuid;
  v_next_uses int;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to accept a league invite.'
      USING ERRCODE = '42501';
  END IF;

  IF p_team_name IS NULL OR char_length(trim(p_team_name)) < 2 THEN
    RAISE EXCEPTION 'Team name must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT li.*
  INTO v_invite
  FROM public.league_invites li
  WHERE li.token = trim(COALESCE(p_token, ''))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite link or code does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_invite.status <> 'active' OR v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite capacity reached or invite is no longer active (%).', v_invite.status
      USING ERRCODE = '55000';
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= NOW() THEN
    RAISE EXCEPTION 'This league invite has expired.'
      USING ERRCODE = '55000';
  END IF;

  IF v_invite.invite_type = 'email' THEN
    v_caller_email := NULLIF(trim(COALESCE(auth.jwt()->>'email', '')), '');
    IF v_caller_email IS NULL THEN
      SELECT u.email INTO v_caller_email FROM auth.users u WHERE u.id = v_caller_uid;
    END IF;
    IF v_caller_email IS NULL OR lower(v_caller_email) <> lower(v_invite.invited_email) THEN
      RAISE EXCEPTION 'This direct invitation was issued for %, not your signed-in account.', v_invite.invited_email
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT l.*
  INTO v_league
  FROM public.leagues l
  WHERE l.id = v_invite.league_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.league_members lm
    WHERE lm.league_id = v_league.id
      AND lm.user_id = v_caller_uid
      AND lm.status = 'active'
  ) THEN
    RETURN jsonb_build_object(
      'already_member', TRUE,
      'league_id', v_league.id,
      'league_slug', v_league.slug
    );
  END IF;

  v_planned := COALESCE((v_league.config->'draft'->>'planned_coach_count')::int, 8);
  SELECT COUNT(*)::int INTO v_joined
  FROM public.league_members lm
  WHERE lm.league_id = v_league.id
    AND lm.status = 'active'
    AND lm.is_playing = TRUE;

  IF v_joined >= v_planned THEN
    UPDATE public.league_invites
    SET status = 'exhausted'
    WHERE id = v_invite.id;
    RAISE EXCEPTION 'League is full (%/% coaches joined).', v_joined, v_planned
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.profiles (id, display_name)
  VALUES (v_caller_uid, trim(p_team_name))
  ON CONFLICT (id) DO NOTHING;

  v_budget := COALESCE((v_league.config->'economy'->>'point_budget_cap')::int, 100);

  INSERT INTO public.league_members (
    league_id,
    user_id,
    role,
    is_playing,
    team_name,
    team_logo_url,
    primary_color,
    secondary_color,
    seed,
    draft_budget_remaining,
    status,
    is_ready
  )
  VALUES (
    v_league.id,
    v_caller_uid,
    'coach',
    TRUE,
    trim(p_team_name),
    NULLIF(trim(COALESCE(p_team_logo_url, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_primary_color, '')), ''), '#D92D3A'),
    COALESCE(NULLIF(trim(COALESCE(p_secondary_color, '')), ''), '#1A202C'),
    v_joined + 1,
    v_budget,
    'active',
    TRUE
  )
  ON CONFLICT (league_id, user_id) DO UPDATE
  SET role = 'coach',
      is_playing = TRUE,
      team_name = EXCLUDED.team_name,
      team_logo_url = EXCLUDED.team_logo_url,
      primary_color = EXCLUDED.primary_color,
      secondary_color = EXCLUDED.secondary_color,
      team_abbreviation = NULL,
      conference = NULL,
      division = NULL,
      seed = EXCLUDED.seed,
      draft_budget_remaining = EXCLUDED.draft_budget_remaining,
      waiver_priority = NULL,
      status = 'active',
      is_ready = TRUE,
      joined_at = NOW()
  WHERE league_members.status = 'removed' AND v_league.status = 'setup'
  RETURNING id INTO v_member_id;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Existing inactive membership cannot be reactivated by this invite.'
      USING ERRCODE = '55000';
  END IF;

  v_next_uses := v_invite.uses_count + 1;
  UPDATE public.league_invites
  SET
    uses_count = v_next_uses,
    status = CASE
      WHEN v_invite.invite_type = 'email' THEN 'accepted'
      WHEN v_next_uses >= max_uses THEN 'exhausted'
      ELSE 'active'
    END
  WHERE id = v_invite.id;

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  )
  VALUES (
    v_league.id,
    v_caller_uid,
    v_member_id,
    'coach_joined_via_invite',
    'league_invite',
    v_invite.id,
    'Coach completed team onboarding and joined league via invite.',
    jsonb_build_object(
      'invite_type', v_invite.invite_type,
      'team_name', trim(p_team_name),
      'uses_count', v_next_uses,
      'max_uses', v_invite.max_uses
    )
  );

  RETURN jsonb_build_object(
    'already_member', FALSE,
    'league_id', v_league.id,
    'league_slug', v_league.slug,
    'member_id', v_member_id,
    'joined_coaches', v_joined + 1,
    'planned_coaches', v_planned
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_league_invite(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_league_invite(text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. SECURITY DEFINER RPC: Commissioner Remove / Reopen Seat in Lobby
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_lobby_coach(
  p_league_id uuid,
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_comm_id uuid;
  v_league record;
  v_target record;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT lm.id INTO v_comm_id
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: commissioner access required.' USING ERRCODE = '42501';
  END IF;

  SELECT l.* INTO v_league
  FROM public.leagues l
  WHERE l.id = p_league_id
  FOR UPDATE;

  IF NOT FOUND OR v_league.status <> 'setup' THEN
    RAISE EXCEPTION 'Lobby seats can only be reopened before the draft starts.' USING ERRCODE = '55000';
  END IF;

  SELECT lm.* INTO v_target
  FROM public.league_members lm
  WHERE lm.id = p_member_id
    AND lm.league_id = p_league_id
    AND lm.status = 'active'
    AND lm.is_playing = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target.role = 'commissioner' THEN
    RAISE EXCEPTION 'League commissioner cannot be removed from lobby.' USING ERRCODE = '55000';
  END IF;

  -- Preserve the historical member identifier. A physical DELETE attempts
  -- ON DELETE SET NULL on immutable audit rows and aborts the transaction.
  UPDATE public.league_members
  SET status = 'removed', is_playing = FALSE, is_ready = FALSE
  WHERE id = p_member_id;

  -- Reopen one slot on the primary link invite
  UPDATE public.league_invites
  SET
    uses_count = GREATEST(0, uses_count - 1),
    status = 'active'
  WHERE id = (
    SELECT li.id
    FROM public.league_invites li
    WHERE li.league_id = p_league_id
      AND li.invite_type = 'link'
      AND li.status IN ('active', 'exhausted')
    ORDER BY li.created_at DESC
    LIMIT 1
  );

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  )
  VALUES (
    p_league_id,
    v_caller_uid,
    v_comm_id,
    'lobby_seat_reopened',
    'league_member',
    p_member_id,
    'Commissioner reopened coach seat in pre-draft lobby.',
    jsonb_build_object('removed_team', v_target.team_name)
  );

  RETURN jsonb_build_object('removed', TRUE, 'member_id', p_member_id);
END;
$$;

REVOKE ALL ON FUNCTION public.remove_lobby_coach(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_lobby_coach(uuid, uuid) TO authenticated;
