-- ============================================================================
-- PokeDraft League Manager (PDLM) — Milestone A1 Core Schema Migration
-- File: 20260329000001_pdlm_core_schema.sql
--
-- Covers all 8 architectural domains, automated RLS event trigger,
-- Playing-Commissioner blindness policies, immutability & recusal triggers,
-- append-only league_audit_logs, SECURITY DEFINER inspect_disputed_sheet RPC,
-- materialized usage analytics view, and composite RLS foreign-key indexes.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 0. Global Utility Triggers & Automated RLS DDL Event Trigger
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- Automated RLS enforcement on every new table created in the public schema
CREATE OR REPLACE FUNCTION public.auto_enable_rls()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  obj record;
BEGIN
  FOR obj IN SELECT * FROM pg_event_trigger_ddl_commands()
  LOOP
    IF obj.object_type = 'table'
       AND obj.schema_name = 'public'
       AND NOT obj.in_extension
    THEN
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', obj.object_identity);
    END IF;
  END LOOP;
END;
$$;

DROP EVENT TRIGGER IF EXISTS auto_enable_rls;
CREATE EVENT TRIGGER auto_enable_rls
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS')
  EXECUTE FUNCTION public.auto_enable_rls();

-- ============================================================================
-- DOMAIN 1: Identity & OAuth Token Vault
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE,
  display_name text NOT NULL DEFAULT '',
  avatar_url text,
  preferred_locale text NOT NULL DEFAULT 'en'
    CHECK (preferred_locale IN (
      'en', 'ja', 'de', 'es-ES', 'es-419', 'fr', 'it', 'ko', 'zh-Hans', 'zh-Hant', 'pt-BR'
    )),
  timezone text NOT NULL DEFAULT 'UTC',
  showdown_username text,
  discord_user_id text UNIQUE,
  is_platform_admin boolean NOT NULL DEFAULT FALSE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.oauth_token_vault (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google_calendar', 'discord')),
  provider_account_id text,
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);
ALTER TABLE public.oauth_token_vault ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_oauth_token_vault_updated_at
  BEFORE UPDATE ON public.oauth_token_vault
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- DOMAIN 2: Admin Format Registry (Champions Reg Set M-D & Gimmick Quarantine)
-- ============================================================================

CREATE TABLE public.gimmick_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  is_public_v1 boolean NOT NULL DEFAULT FALSE,
  max_per_roster int NOT NULL DEFAULT 1 CHECK (max_per_roster >= 0),
  requires_held_item boolean NOT NULL DEFAULT FALSE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.gimmick_definitions ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_gimmick_definitions_updated_at
  BEFORE UPDATE ON public.gimmick_definitions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.regulations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  game_platform text NOT NULL DEFAULT 'pokemon_champions',
  battle_format text NOT NULL DEFAULT 'vgc_doubles'
    CHECK (battle_format IN ('vgc_doubles', 'singles_6v6', 'singles_3v3', 'doubles_6v6')),
  level_cap int NOT NULL DEFAULT 50 CHECK (level_cap BETWEEN 1 AND 100),
  species_clause boolean NOT NULL DEFAULT TRUE,
  item_clause boolean NOT NULL DEFAULT TRUE,
  max_restricted_per_team int NOT NULL DEFAULT 0 CHECK (max_restricted_per_team >= 0),
  active_gimmick_id uuid REFERENCES public.gimmick_definitions(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT TRUE,
  is_public_v1 boolean NOT NULL DEFAULT TRUE,
  rules_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
ALTER TABLE public.regulations ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_regulations_updated_at
  BEFORE UPDATE ON public.regulations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.species_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dex_number int NOT NULL CHECK (dex_number > 0),
  slug text NOT NULL UNIQUE,
  name_en text NOT NULL,
  form_name text,
  localized_names jsonb NOT NULL DEFAULT '{}'::jsonb,
  type_primary text NOT NULL,
  type_secondary text,
  base_stats jsonb NOT NULL,
  abilities text[] NOT NULL DEFAULT '{}',
  is_restricted boolean NOT NULL DEFAULT FALSE,
  is_mythical boolean NOT NULL DEFAULT FALSE,
  is_mega boolean NOT NULL DEFAULT FALSE,
  base_species_slug text,
  sprite_path text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.species_catalog ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_species_catalog_updated_at
  BEFORE UPDATE ON public.species_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.items_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name_en text NOT NULL,
  localized_names jsonb NOT NULL DEFAULT '{}'::jsonb,
  category text NOT NULL DEFAULT 'held_item',
  is_mega_stone boolean NOT NULL DEFAULT FALSE,
  linked_species_slug text,
  is_public_v1 boolean NOT NULL DEFAULT TRUE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.items_catalog ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_items_catalog_updated_at
  BEFORE UPDATE ON public.items_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.moves_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name_en text NOT NULL,
  localized_names jsonb NOT NULL DEFAULT '{}'::jsonb,
  move_type text NOT NULL,
  category text NOT NULL CHECK (category IN ('physical', 'special', 'status')),
  base_power int CHECK (base_power IS NULL OR base_power >= 0),
  accuracy int CHECK (accuracy IS NULL OR (accuracy BETWEEN 1 AND 100)),
  pp int CHECK (pp IS NULL OR pp > 0),
  is_public_v1 boolean NOT NULL DEFAULT TRUE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.moves_catalog ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_moves_catalog_updated_at
  BEFORE UPDATE ON public.moves_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.regulation_legal_pools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regulation_id uuid NOT NULL REFERENCES public.regulations(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE CASCADE,
  is_legal boolean NOT NULL DEFAULT TRUE,
  is_restricted_override boolean,
  default_point_cost int CHECK (default_point_cost IS NULL OR default_point_cost >= 0),
  default_tier text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (regulation_id, species_id)
);
ALTER TABLE public.regulation_legal_pools ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- DOMAIN 3: Community Preset Boards (3-State Version-Locked Lifecycle)
-- ============================================================================

CREATE TABLE public.preset_boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  regulation_id uuid NOT NULL REFERENCES public.regulations(id) ON DELETE RESTRICT,
  parent_board_id uuid REFERENCES public.preset_boards(id) ON DELETE SET NULL,
  slug text NOT NULL,
  title text NOT NULL,
  description text,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  lifecycle_state text NOT NULL DEFAULT 'draft'
    CHECK (lifecycle_state IN ('draft', 'published', 'archived')),
  economy_model text NOT NULL DEFAULT 'point_budget'
    CHECK (economy_model IN ('point_budget', 'tier_slot', 'open', 'auction')),
  default_budget int NOT NULL DEFAULT 120 CHECK (default_budget >= 0),
  tier_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text,
  published_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (slug, version)
);
ALTER TABLE public.preset_boards ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_preset_boards_updated_at
  BEFORE UPDATE ON public.preset_boards
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.preset_board_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES public.preset_boards(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  point_cost int CHECK (point_cost IS NULL OR point_cost >= 0),
  tier_label text,
  is_banned boolean NOT NULL DEFAULT FALSE,
  notes text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (board_id, species_id)
);
ALTER TABLE public.preset_board_entries ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- DOMAIN 4: Leagues, Members, Amendments & Immutable Board Snapshots
-- ============================================================================

CREATE TABLE public.leagues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  regulation_id uuid NOT NULL REFERENCES public.regulations(id) ON DELETE RESTRICT,
  source_preset_board_id uuid REFERENCES public.preset_boards(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'setup'
    CHECK (status IN ('setup', 'drafting', 'active', 'playoffs', 'completed', 'archived')),
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'unlisted', 'public')),
  accent_color text NOT NULL DEFAULT '#D92D3A',
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ruleset_hash text NOT NULL DEFAULT '',
  locked_at timestamptz,
  locked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  discord_guild_id text,
  discord_channel_id text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.leagues ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_leagues_updated_at
  BEFORE UPDATE ON public.leagues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.league_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'coach'
    CHECK (role IN ('commissioner', 'co_commissioner', 'coach', 'spectator')),
  is_playing boolean NOT NULL DEFAULT TRUE,
  team_name text NOT NULL,
  team_abbreviation text,
  conference text,
  division text,
  seed int CHECK (seed IS NULL OR seed > 0),
  draft_budget_remaining int NOT NULL DEFAULT 120 CHECK (draft_budget_remaining >= 0),
  waiver_priority int CHECK (waiver_priority IS NULL OR waiver_priority > 0),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'dropped', 'removed')),
  joined_at timestamptz NOT NULL DEFAULT NOW(),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (league_id, user_id)
);
ALTER TABLE public.league_members ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_league_members_updated_at
  BEFORE UPDATE ON public.league_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.league_board_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  source_board_id uuid REFERENCES public.preset_boards(id) ON DELETE SET NULL,
  source_board_version int,
  snapshot_hash text NOT NULL,
  economy_model text NOT NULL
    CHECK (economy_model IN ('point_budget', 'tier_slot', 'open', 'auction')),
  budget_per_coach int NOT NULL DEFAULT 120 CHECK (budget_per_coach >= 0),
  entries jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.league_board_snapshots ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.league_amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  proposed_by_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE RESTRICT,
  title text NOT NULL,
  rationale text NOT NULL CHECK (char_length(trim(rationale)) >= 15),
  proposed_config jsonb NOT NULL,
  proposed_ruleset_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'applied', 'withdrawn')),
  required_signatures int NOT NULL CHECK (required_signatures > 0),
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.league_amendments ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_league_amendments_updated_at
  BEFORE UPDATE ON public.league_amendments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.league_amendment_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amendment_id uuid NOT NULL REFERENCES public.league_amendments(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  approved boolean NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (amendment_id, member_id)
);
ALTER TABLE public.league_amendment_signatures ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- DOMAIN 5: Draft Sessions, Picks, Private draft_queues, and Auction Bids
-- ============================================================================

CREATE TABLE public.draft_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  board_snapshot_id uuid REFERENCES public.league_board_snapshots(id) ON DELETE RESTRICT,
  draft_type text NOT NULL DEFAULT 'snake'
    CHECK (draft_type IN ('snake', 'linear', 'third_round_reversal', 'custom', 'auction')),
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'paused', 'completed', 'cancelled')),
  total_rounds int NOT NULL DEFAULT 10 CHECK (total_rounds > 0),
  pick_timer_seconds int NOT NULL DEFAULT 120 CHECK (pick_timer_seconds >= 0),
  current_pick_number int NOT NULL DEFAULT 1 CHECK (current_pick_number > 0),
  current_turn_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  turn_expires_at timestamptz,
  draft_order jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.draft_sessions ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_draft_sessions_updated_at
  BEFORE UPDATE ON public.draft_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.draft_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_session_id uuid NOT NULL REFERENCES public.draft_sessions(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  pick_number int NOT NULL CHECK (pick_number > 0),
  round_number int NOT NULL CHECK (round_number > 0),
  cost_paid int NOT NULL DEFAULT 0 CHECK (cost_paid >= 0),
  tier_slot text,
  is_auto_pick boolean NOT NULL DEFAULT FALSE,
  picked_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (draft_session_id, pick_number),
  UNIQUE (draft_session_id, species_id)
);
ALTER TABLE public.draft_picks ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.draft_queues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_session_id uuid NOT NULL REFERENCES public.draft_sessions(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE CASCADE,
  rank_order int NOT NULL CHECK (rank_order > 0),
  max_bid int CHECK (max_bid IS NULL OR max_bid >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (draft_session_id, member_id, species_id),
  UNIQUE (draft_session_id, member_id, rank_order)
);
ALTER TABLE public.draft_queues ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_draft_queues_updated_at
  BEFORE UPDATE ON public.draft_queues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.auction_bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_session_id uuid NOT NULL REFERENCES public.draft_sessions(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  bidder_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  bid_amount int NOT NULL CHECK (bid_amount > 0),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'outbid', 'won', 'cancelled')),
  placed_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.auction_bids ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- DOMAIN 6: Rosters, Gimmick Designations, Trades, Waivers & Analytics
-- ============================================================================

CREATE TABLE public.rosters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  acquisition_source text NOT NULL DEFAULT 'draft'
    CHECK (acquisition_source IN ('draft', 'trade', 'waiver', 'free_agency', 'commissioner_grant')),
  point_cost int NOT NULL DEFAULT 0 CHECK (point_cost >= 0),
  tier_slot text,
  is_active boolean NOT NULL DEFAULT TRUE,
  acquired_at timestamptz NOT NULL DEFAULT NOW(),
  dropped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.rosters ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_rosters_updated_at
  BEFORE UPDATE ON public.rosters
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.roster_gimmick_designations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  roster_id uuid NOT NULL REFERENCES public.rosters(id) ON DELETE CASCADE,
  gimmick_id uuid NOT NULL REFERENCES public.gimmick_definitions(id) ON DELETE RESTRICT,
  designated_value text,
  is_active boolean NOT NULL DEFAULT TRUE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (roster_id, gimmick_id)
);
ALTER TABLE public.roster_gimmick_designations ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  proposer_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  recipient_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'proposed', 'accepted', 'rejected', 'vetoed', 'cancelled', 'completed')),
  fairness_score numeric(5,2),
  proposer_notes text,
  veto_reason text,
  proposed_at timestamptz,
  responded_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (proposer_member_id <> recipient_member_id)
);
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_trades_updated_at
  BEFORE UPDATE ON public.trades
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.trade_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id uuid NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  from_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  to_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  roster_id uuid NOT NULL REFERENCES public.rosters(id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (from_member_id <> to_member_id)
);
ALTER TABLE public.trade_items ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.waiver_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  add_species_id uuid NOT NULL REFERENCES public.species_catalog(id) ON DELETE RESTRICT,
  drop_roster_id uuid REFERENCES public.rosters(id) ON DELETE SET NULL,
  priority_rank int NOT NULL DEFAULT 1 CHECK (priority_rank > 0),
  faab_bid int NOT NULL DEFAULT 0 CHECK (faab_bid >= 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'processed')),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.waiver_claims ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_waiver_claims_updated_at
  BEFORE UPDATE ON public.waiver_claims
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- DOMAIN 7: Rounds, Matches, Games, Sealed team_sheets, Availability, Disputes
-- ============================================================================

CREATE TABLE public.rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  round_number int NOT NULL CHECK (round_number > 0),
  stage text NOT NULL DEFAULT 'regular'
    CHECK (stage IN ('regular', 'swiss', 'play_in', 'playoffs', 'finals')),
  label text NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  ots_deadline timestamptz,
  status text NOT NULL DEFAULT 'upcoming'
    CHECK (status IN ('upcoming', 'active', 'completed')),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (league_id, stage, round_number)
);
ALTER TABLE public.rounds ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_rounds_updated_at
  BEFORE UPDATE ON public.rounds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  coach_a_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE RESTRICT,
  coach_b_member_id uuid REFERENCES public.league_members(id) ON DELETE RESTRICT,
  is_bye boolean NOT NULL DEFAULT FALSE,
  best_of int NOT NULL DEFAULT 3 CHECK (best_of IN (1, 3, 5)),
  scheduled_time timestamptz,
  calendar_event_id text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN (
      'scheduled', 'ready', 'in_progress', 'awaiting_confirmation',
      'disputed', 'completed', 'forfeit', 'bye'
    )),
  winner_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  coach_a_games_won int NOT NULL DEFAULT 0 CHECK (coach_a_games_won >= 0),
  coach_b_games_won int NOT NULL DEFAULT 0 CHECK (coach_b_games_won >= 0),
  coach_a_ko_diff int NOT NULL DEFAULT 0,
  coach_b_ko_diff int NOT NULL DEFAULT 0,
  coach_a_confirmed_at timestamptz,
  coach_b_confirmed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (coach_b_member_id IS NULL OR coach_a_member_id <> coach_b_member_id),
  CHECK ((is_bye = TRUE AND coach_b_member_id IS NULL) OR (is_bye = FALSE))
);
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_matches_updated_at
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.match_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  game_number int NOT NULL CHECK (game_number > 0),
  winner_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  coach_a_kos int NOT NULL DEFAULT 0 CHECK (coach_a_kos >= 0),
  coach_b_kos int NOT NULL DEFAULT 0 CHECK (coach_b_kos >= 0),
  coach_a_indirect_kos int NOT NULL DEFAULT 0 CHECK (coach_a_indirect_kos >= 0),
  coach_b_indirect_kos int NOT NULL DEFAULT 0 CHECK (coach_b_indirect_kos >= 0),
  replay_url text,
  bring_six_a uuid[] NOT NULL DEFAULT '{}',
  bring_six_b uuid[] NOT NULL DEFAULT '{}',
  brought_four_a uuid[] NOT NULL DEFAULT '{}',
  brought_four_b uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, game_number)
);
ALTER TABLE public.match_games ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_match_games_updated_at
  BEFORE UPDATE ON public.match_games
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.team_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  raw_pokepaste text NOT NULL,
  parsed_team jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_valid boolean NOT NULL DEFAULT FALSE,
  locked_at timestamptz,
  is_revealed boolean NOT NULL DEFAULT FALSE,
  revealed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, member_id)
);
ALTER TABLE public.team_sheets ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_team_sheets_updated_at
  BEFORE UPDATE ON public.team_sheets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.match_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE CASCADE,
  slot_start timestamptz NOT NULL,
  slot_end timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (slot_end > slot_start)
);
ALTER TABLE public.match_availability ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.match_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  actor_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.match_activity_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  opened_by_member_id uuid NOT NULL REFERENCES public.league_members(id) ON DELETE RESTRICT,
  assigned_commissioner_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  resolved_by_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(trim(reason)) >= 10),
  evidence_urls text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'under_review', 'resolved', 'dismissed')),
  resolution_notes text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_disputes_updated_at
  BEFORE UPDATE ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- DOMAIN 8: Append-Only League Audit Logs
-- ============================================================================

CREATE TABLE public.league_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_member_id uuid REFERENCES public.league_members(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  justification text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE public.league_audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- MATERIALIZED VIEW: Species Analytics (Decoupled Trade Fairness Engine)
-- ============================================================================

CREATE MATERIALIZED VIEW public.mv_species_analytics AS
SELECT
  rlp.regulation_id,
  sc.id AS species_id,
  sc.dex_number,
  sc.slug,
  sc.name_en,
  COALESCE(dp_stats.draft_count, 0)::bigint AS draft_count,
  COALESCE(dp_stats.avg_cost_paid, rlp.default_point_cost, 0)::numeric(10,2) AS avg_cost_paid,
  COALESCE(r_stats.active_roster_count, 0)::bigint AS active_roster_count,
  COALESCE(mg_stats.games_brought_six, 0)::bigint AS games_brought_six,
  COALESCE(mg_stats.games_brought_four, 0)::bigint AS games_brought_four
FROM public.regulation_legal_pools rlp
JOIN public.species_catalog sc
  ON sc.id = rlp.species_id
LEFT JOIN (
  SELECT
    l.regulation_id,
    dp.species_id,
    COUNT(*) AS draft_count,
    AVG(dp.cost_paid) AS avg_cost_paid
  FROM public.draft_picks dp
  JOIN public.leagues l ON l.id = dp.league_id
  GROUP BY l.regulation_id, dp.species_id
) dp_stats
  ON dp_stats.regulation_id = rlp.regulation_id
 AND dp_stats.species_id = rlp.species_id
LEFT JOIN (
  SELECT
    l.regulation_id,
    r.species_id,
    COUNT(*) FILTER (WHERE r.is_active) AS active_roster_count
  FROM public.rosters r
  JOIN public.leagues l ON l.id = r.league_id
  GROUP BY l.regulation_id, r.species_id
) r_stats
  ON r_stats.regulation_id = rlp.regulation_id
 AND r_stats.species_id = rlp.species_id
LEFT JOIN (
  SELECT
    l.regulation_id,
    sp_id AS species_id,
    COUNT(*) FILTER (WHERE src = 'six') AS games_brought_six,
    COUNT(*) FILTER (WHERE src = 'four') AS games_brought_four
  FROM (
    SELECT mg.league_id, unnest(mg.bring_six_a || mg.bring_six_b) AS sp_id, 'six'::text AS src
    FROM public.match_games mg
    UNION ALL
    SELECT mg.league_id, unnest(mg.brought_four_a || mg.brought_four_b) AS sp_id, 'four'::text AS src
    FROM public.match_games mg
  ) flat_games
  JOIN public.leagues l ON l.id = flat_games.league_id
  GROUP BY l.regulation_id, sp_id
) mg_stats
  ON mg_stats.regulation_id = rlp.regulation_id
 AND mg_stats.species_id = rlp.species_id
WHERE rlp.is_legal = TRUE
WITH DATA;

CREATE UNIQUE INDEX idx_mv_species_analytics_reg_species
  ON public.mv_species_analytics (regulation_id, species_id);

GRANT SELECT ON public.mv_species_analytics TO authenticated, anon;

-- ============================================================================
-- GOVERNANCE & IMMUTABILITY TRIGGERS
-- ============================================================================

-- 1. Prevent non-admins from self-escalating profiles.is_platform_admin
CREATE OR REPLACE FUNCTION public.guard_profile_admin_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_platform_admin = TRUE AND auth.uid() IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.is_platform_admin = TRUE
      ) THEN
        RAISE EXCEPTION 'Unauthorized: cannot self-assign platform admin privilege.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.is_platform_admin IS DISTINCT FROM OLD.is_platform_admin
       AND auth.uid() IS NOT NULL
    THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.is_platform_admin = TRUE
      ) THEN
        RAISE EXCEPTION 'Unauthorized: cannot modify platform admin privilege.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_guard_admin
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_admin_flag();

-- 2. Preset Boards 3-state version-locked lifecycle enforcement
CREATE OR REPLACE FUNCTION public.enforce_preset_board_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF OLD.lifecycle_state = 'draft' THEN
    IF NEW.lifecycle_state = 'published' AND NEW.published_at IS NULL THEN
      NEW.published_at := NOW();
    ELSIF NEW.lifecycle_state = 'archived' AND NEW.archived_at IS NULL THEN
      NEW.archived_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.lifecycle_state = 'published' THEN
    IF NEW.lifecycle_state = 'draft' THEN
      RAISE EXCEPTION 'Version-locked preset board cannot revert from published to draft.'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.title IS DISTINCT FROM OLD.title
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.regulation_id IS DISTINCT FROM OLD.regulation_id
       OR NEW.economy_model IS DISTINCT FROM OLD.economy_model
       OR NEW.default_budget IS DISTINCT FROM OLD.default_budget
       OR NEW.tier_config IS DISTINCT FROM OLD.tier_config
       OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.slug IS DISTINCT FROM OLD.slug
    THEN
      RAISE EXCEPTION 'Published preset boards are version-locked; fork a new version to make changes.'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.lifecycle_state = 'archived' AND NEW.archived_at IS NULL THEN
      NEW.archived_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.lifecycle_state = 'archived' THEN
    RAISE EXCEPTION 'Archived preset boards are permanently immutable.'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_preset_boards_lifecycle
  BEFORE UPDATE ON public.preset_boards
  FOR EACH ROW EXECUTE FUNCTION public.enforce_preset_board_lifecycle();

CREATE OR REPLACE FUNCTION public.enforce_preset_board_entries_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_state text;
  v_board_id uuid;
BEGIN
  v_board_id := COALESCE(NEW.board_id, OLD.board_id);
  SELECT lifecycle_state INTO v_state
  FROM public.preset_boards
  WHERE id = v_board_id;

  IF v_state IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Cannot modify entries of a % preset board; board is version-locked.', v_state
      USING ERRCODE = '55000';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_preset_board_entries_lock
  BEFORE INSERT OR UPDATE OR DELETE ON public.preset_board_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_preset_board_entries_lock();

-- 3. League Immutability Lock Enforcement (leagues.locked_at IS NOT NULL)
CREATE OR REPLACE FUNCTION public.enforce_league_ruleset_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL THEN
    -- Allow unlocking NEVER; allow config/ruleset_hash/regulation_id change ONLY via governance amendment context
    IF NEW.locked_at IS NULL OR NEW.locked_at IS DISTINCT FROM OLD.locked_at THEN
      RAISE EXCEPTION 'League ruleset lock is irreversible once locked_at is set.'
        USING ERRCODE = '55000';
    END IF;

    IF (NEW.config IS DISTINCT FROM OLD.config
        OR NEW.ruleset_hash IS DISTINCT FROM OLD.ruleset_hash
        OR NEW.regulation_id IS DISTINCT FROM OLD.regulation_id)
       AND COALESCE(current_setting('pdlm.amendment_bypass', true), 'false') <> 'true'
    THEN
      RAISE EXCEPTION 'League ruleset is locked (locked_at IS NOT NULL). Mid-season changes require an approved governance amendment.'
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_leagues_immutability_lock
  BEFORE UPDATE ON public.leagues
  FOR EACH ROW EXECUTE FUNCTION public.enforce_league_ruleset_lock();

-- 4. Immutable League Board Snapshots
CREATE OR REPLACE FUNCTION public.enforce_board_snapshot_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_locked_at timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'league_board_snapshots are immutable and cannot be updated.'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT locked_at INTO v_locked_at
    FROM public.leagues
    WHERE id = OLD.league_id;

    IF v_locked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot delete league_board_snapshots after league ruleset is locked.'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_league_board_snapshots_immutability
  BEFORE UPDATE OR DELETE ON public.league_board_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.enforce_board_snapshot_immutability();

-- 5. Append-Only League Audit Logs (blocks ALL UPDATE and DELETE)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'league_audit_logs is append-only: % operations are strictly prohibited.', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_league_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.league_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 6. Self-Dispute Recusal Enforcement on Disputes
CREATE OR REPLACE FUNCTION public.enforce_dispute_self_recusal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_coach_a uuid;
  v_coach_b uuid;
  v_caller_member_id uuid;
BEGIN
  SELECT coach_a_member_id, coach_b_member_id
  INTO v_coach_a, v_coach_b
  FROM public.matches
  WHERE id = NEW.match_id;

  IF NEW.assigned_commissioner_member_id IS NOT NULL
     AND (NEW.assigned_commissioner_member_id = v_coach_a
          OR NEW.assigned_commissioner_member_id = v_coach_b)
  THEN
    RAISE EXCEPTION 'Self-dispute recusal violation: a match participant cannot be assigned to adjudicate this dispute.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.resolved_by_member_id IS NOT NULL
     AND (NEW.resolved_by_member_id = v_coach_a
          OR NEW.resolved_by_member_id = v_coach_b)
  THEN
    RAISE EXCEPTION 'Self-dispute recusal violation: a match participant cannot resolve this dispute.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    SELECT id INTO v_caller_member_id
    FROM public.league_members
    WHERE league_id = NEW.league_id
      AND user_id = auth.uid()
      AND status = 'active'
    LIMIT 1;

    IF v_caller_member_id IS NOT NULL
       AND (v_caller_member_id = v_coach_a OR v_caller_member_id = v_coach_b)
       AND (NEW.status IS DISTINCT FROM OLD.status
            OR NEW.resolution_notes IS DISTINCT FROM OLD.resolution_notes
            OR NEW.assigned_commissioner_member_id IS DISTINCT FROM OLD.assigned_commissioner_member_id
            OR NEW.resolved_by_member_id IS DISTINCT FROM OLD.resolved_by_member_id
            OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at)
    THEN
      RAISE EXCEPTION 'Self-dispute recusal violation: match participants cannot adjudicate or alter dispute status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_disputes_self_recusal
  BEFORE INSERT OR UPDATE ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_dispute_self_recusal();

-- ============================================================================
-- RLS HELPER FUNCTIONS (SECURITY DEFINER, non-recursive)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_platform_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(
    (SELECT p.is_platform_admin FROM public.profiles p WHERE p.id = p_user_id),
    FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_league_member(
  p_league_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.league_members lm
    WHERE lm.league_id = p_league_id
      AND lm.user_id = p_user_id
      AND lm.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_league_commissioner(
  p_league_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.league_members lm
    WHERE lm.league_id = p_league_id
      AND lm.user_id = p_user_id
      AND lm.status = 'active'
      AND lm.role IN ('commissioner', 'co_commissioner')
  );
$$;

CREATE OR REPLACE FUNCTION public.get_member_id(
  p_league_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT lm.id
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = p_user_id
    AND lm.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_league_public(p_league_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.leagues l
    WHERE l.id = p_league_id
      AND l.visibility = 'public'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_match_participant(
  p_match_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.matches m
    JOIN public.league_members lm
      ON lm.league_id = m.league_id
     AND lm.user_id = p_user_id
     AND lm.status = 'active'
    WHERE m.id = p_match_id
      AND (m.coach_a_member_id = lm.id OR m.coach_b_member_id = lm.id)
  );
$$;

-- Simultaneous OTS Reveal & Match-Start Gate (blind to commissioners until triggered)
CREATE OR REPLACE FUNCTION public.is_team_sheet_revealed(
  p_match_id uuid,
  p_is_revealed boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    p_is_revealed = TRUE
    OR EXISTS (
      SELECT 1
      FROM public.matches m
      WHERE m.id = p_match_id
        AND (
          -- Gate 1: Scheduled match start time has arrived
          (m.scheduled_time IS NOT NULL AND m.scheduled_time <= NOW())
          -- Gate 2: Both competing coaches have locked their sheets
          OR (
            m.coach_a_member_id IS NOT NULL
            AND m.coach_b_member_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.team_sheets ts_a
              WHERE ts_a.match_id = m.id
                AND ts_a.member_id = m.coach_a_member_id
                AND ts_a.locked_at IS NOT NULL
            )
            AND EXISTS (
              SELECT 1
              FROM public.team_sheets ts_b
              WHERE ts_b.match_id = m.id
                AND ts_b.member_id = m.coach_b_member_id
                AND ts_b.locked_at IS NOT NULL
            )
          )
        )
    );
$$;

-- ============================================================================
-- SECURITY DEFINER RPC: inspect_disputed_sheet(p_dispute_id, p_justification)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.inspect_disputed_sheet(
  p_dispute_id uuid,
  p_justification text
)
RETURNS TABLE (
  sheet_id uuid,
  match_id uuid,
  league_id uuid,
  member_id uuid,
  raw_pokepaste text,
  parsed_team jsonb,
  is_valid boolean,
  locked_at timestamptz,
  is_revealed boolean,
  audit_log_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_dispute record;
  v_caller_member_id uuid;
  v_audit_id uuid;
  v_trimmed_justification text;
  v_sheet_count int;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to inspect disputed team sheets.'
      USING ERRCODE = '42501';
  END IF;

  v_trimmed_justification := trim(COALESCE(p_justification, ''));
  IF char_length(v_trimmed_justification) < 15 THEN
    RAISE EXCEPTION 'Inspection justification must be at least 15 non-whitespace characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    d.id,
    d.league_id,
    d.match_id,
    d.status,
    m.coach_a_member_id,
    m.coach_b_member_id
  INTO v_dispute
  FROM public.disputes d
  JOIN public.matches m ON m.id = d.match_id
  WHERE d.id = p_dispute_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found.', p_dispute_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_dispute.status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Dispute % is closed (status: %) and cannot be inspected.', p_dispute_id, v_dispute.status
      USING ERRCODE = '55000';
  END IF;

  SELECT lm.id
  INTO v_caller_member_id
  FROM public.league_members lm
  WHERE lm.league_id = v_dispute.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_caller_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only active league commissioners may inspect disputed team sheets.'
      USING ERRCODE = '42501';
  END IF;

  -- Absolute self-dispute recusal
  IF v_caller_member_id = v_dispute.coach_a_member_id
     OR v_caller_member_id = v_dispute.coach_b_member_id
  THEN
    RAISE EXCEPTION 'Self-dispute recusal: commissioners cannot inspect team sheets for their own disputed matches.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*) INTO v_sheet_count
  FROM public.team_sheets ts
  WHERE ts.match_id = v_dispute.match_id;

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
    v_caller_member_id,
    'inspect_disputed_sheet',
    'dispute',
    p_dispute_id,
    v_trimmed_justification,
    jsonb_build_object(
      'dispute_id', p_dispute_id,
      'match_id', v_dispute.match_id,
      'inspected_sheet_count', v_sheet_count
    )
  )
  RETURNING id INTO v_audit_id;

  RETURN QUERY
  SELECT
    ts.id AS sheet_id,
    ts.match_id,
    ts.league_id,
    ts.member_id,
    ts.raw_pokepaste,
    ts.parsed_team,
    ts.is_valid,
    ts.locked_at,
    ts.is_revealed,
    v_audit_id AS audit_log_id
  FROM public.team_sheets ts
  WHERE ts.match_id = v_dispute.match_id
  ORDER BY ts.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.inspect_disputed_sheet(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inspect_disputed_sheet(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.inspect_disputed_sheet(uuid, text) TO authenticated;

-- ============================================================================
-- ROW LEVEL SECURITY POLICIES
-- ============================================================================

-- Domain 1: profiles & oauth_token_vault
CREATE POLICY profiles_select_authenticated
  ON public.profiles FOR SELECT
  TO authenticated
  USING (TRUE);

CREATE POLICY profiles_insert_self
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid() AND is_platform_admin = FALSE);

CREATE POLICY profiles_update_self
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY oauth_token_vault_owner_all
  ON public.oauth_token_vault FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Domain 2: Format Registry & Legacy Gimmick Quarantine
CREATE POLICY gimmick_definitions_select_v1
  ON public.gimmick_definitions FOR SELECT
  TO authenticated, anon
  USING (is_public_v1 = TRUE OR public.is_platform_admin());

CREATE POLICY gimmick_definitions_admin_write
  ON public.gimmick_definitions FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY regulations_select_v1
  ON public.regulations FOR SELECT
  TO authenticated, anon
  USING (is_public_v1 = TRUE OR public.is_platform_admin());

CREATE POLICY regulations_admin_write
  ON public.regulations FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY species_catalog_select_all
  ON public.species_catalog FOR SELECT
  TO authenticated, anon
  USING (TRUE);

CREATE POLICY species_catalog_admin_write
  ON public.species_catalog FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY items_catalog_select_v1
  ON public.items_catalog FOR SELECT
  TO authenticated, anon
  USING (is_public_v1 = TRUE OR public.is_platform_admin());

CREATE POLICY items_catalog_admin_write
  ON public.items_catalog FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY moves_catalog_select_v1
  ON public.moves_catalog FOR SELECT
  TO authenticated, anon
  USING (is_public_v1 = TRUE OR public.is_platform_admin());

CREATE POLICY moves_catalog_admin_write
  ON public.moves_catalog FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY regulation_legal_pools_select_all
  ON public.regulation_legal_pools FOR SELECT
  TO authenticated, anon
  USING (TRUE);

CREATE POLICY regulation_legal_pools_admin_write
  ON public.regulation_legal_pools FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Domain 3: Community Preset Boards
CREATE POLICY preset_boards_select
  ON public.preset_boards FOR SELECT
  TO authenticated, anon
  USING (
    lifecycle_state IN ('published', 'archived')
    OR creator_id = auth.uid()
    OR public.is_platform_admin()
  );

CREATE POLICY preset_boards_insert_creator
  ON public.preset_boards FOR INSERT
  TO authenticated
  WITH CHECK (creator_id = auth.uid());

CREATE POLICY preset_boards_update_creator
  ON public.preset_boards FOR UPDATE
  TO authenticated
  USING (creator_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (creator_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY preset_boards_delete_draft
  ON public.preset_boards FOR DELETE
  TO authenticated
  USING (creator_id = auth.uid() AND lifecycle_state = 'draft');

CREATE POLICY preset_board_entries_select
  ON public.preset_board_entries FOR SELECT
  TO authenticated, anon
  USING (
    EXISTS (
      SELECT 1 FROM public.preset_boards pb
      WHERE pb.id = board_id
        AND (
          pb.lifecycle_state IN ('published', 'archived')
          OR pb.creator_id = auth.uid()
          OR public.is_platform_admin()
        )
    )
  );

CREATE POLICY preset_board_entries_write_draft
  ON public.preset_board_entries FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.preset_boards pb
      WHERE pb.id = board_id
        AND pb.creator_id = auth.uid()
        AND pb.lifecycle_state = 'draft'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.preset_boards pb
      WHERE pb.id = board_id
        AND pb.creator_id = auth.uid()
        AND pb.lifecycle_state = 'draft'
    )
  );

-- Domain 4: Leagues, Members, Snapshots & Amendments
CREATE POLICY leagues_select
  ON public.leagues FOR SELECT
  TO authenticated, anon
  USING (
    visibility = 'public'
    OR created_by = auth.uid()
    OR public.is_league_member(id)
    OR public.is_platform_admin()
  );

CREATE POLICY leagues_insert_creator
  ON public.leagues FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE POLICY leagues_update_commissioner
  ON public.leagues FOR UPDATE
  TO authenticated
  USING (public.is_league_commissioner(id) OR (created_by = auth.uid() AND locked_at IS NULL))
  WITH CHECK (public.is_league_commissioner(id) OR (created_by = auth.uid() AND locked_at IS NULL));

CREATE POLICY leagues_delete_unlocked
  ON public.leagues FOR DELETE
  TO authenticated
  USING (public.is_league_commissioner(id) AND locked_at IS NULL);

CREATE POLICY league_members_select
  ON public.league_members FOR SELECT
  TO authenticated, anon
  USING (
    user_id = auth.uid()
    OR public.is_league_member(league_id)
    OR public.is_league_public(league_id)
    OR public.is_platform_admin()
  );

CREATE POLICY league_members_insert
  ON public.league_members FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_commissioner(league_id)
    OR (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.leagues l
        WHERE l.id = league_id AND l.created_by = auth.uid()
      )
    )
  );

CREATE POLICY league_members_update
  ON public.league_members FOR UPDATE
  TO authenticated
  USING (public.is_league_commissioner(league_id) OR user_id = auth.uid())
  WITH CHECK (public.is_league_commissioner(league_id) OR user_id = auth.uid());

CREATE POLICY league_members_delete
  ON public.league_members FOR DELETE
  TO authenticated
  USING (public.is_league_commissioner(league_id));

CREATE POLICY league_board_snapshots_select
  ON public.league_board_snapshots FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY league_board_snapshots_insert
  ON public.league_board_snapshots FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_commissioner(league_id)
    AND created_by = auth.uid()
  );

CREATE POLICY league_amendments_select
  ON public.league_amendments FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY league_amendments_write_commissioner
  ON public.league_amendments FOR ALL
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY league_amendment_signatures_select
  ON public.league_amendment_signatures FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY league_amendment_signatures_insert_own
  ON public.league_amendment_signatures FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_member(league_id)
    AND member_id = public.get_member_id(league_id)
  );

-- Domain 5: Draft Sessions, Picks, Private draft_queues & Auction Bids
CREATE POLICY draft_sessions_select
  ON public.draft_sessions FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY draft_sessions_write_commissioner
  ON public.draft_sessions FOR ALL
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY draft_picks_select
  ON public.draft_picks FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY draft_picks_insert
  ON public.draft_picks FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_member(league_id)
    AND (
      member_id = public.get_member_id(league_id)
      OR public.is_league_commissioner(league_id)
    )
  );

CREATE POLICY draft_picks_manage_commissioner
  ON public.draft_picks FOR UPDATE
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY draft_picks_delete_commissioner
  ON public.draft_picks FOR DELETE
  TO authenticated
  USING (public.is_league_commissioner(league_id));

-- PLAYING-COMMISSIONER BLINDNESS: draft_queues strictly private to owning member
CREATE POLICY draft_queues_owner_only_all
  ON public.draft_queues FOR ALL
  TO authenticated
  USING (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
  );

CREATE POLICY auction_bids_select
  ON public.auction_bids FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY auction_bids_insert_own
  ON public.auction_bids FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_member(league_id)
    AND bidder_member_id = public.get_member_id(league_id)
  );

CREATE POLICY auction_bids_update_commissioner
  ON public.auction_bids FOR UPDATE
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

-- Domain 6: Rosters, Gimmick Designations, Trades & Waivers
CREATE POLICY rosters_select
  ON public.rosters FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY rosters_write_commissioner
  ON public.rosters FOR ALL
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY roster_gimmick_designations_select
  ON public.roster_gimmick_designations FOR SELECT
  TO authenticated
  USING (
    public.is_league_member(league_id)
    AND EXISTS (
      SELECT 1 FROM public.gimmick_definitions gd
      WHERE gd.id = gimmick_id AND gd.is_public_v1 = TRUE
    )
  );

CREATE POLICY roster_gimmick_designations_write
  ON public.roster_gimmick_designations FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.gimmick_definitions gd
      WHERE gd.id = gimmick_id AND gd.is_public_v1 = TRUE
    )
    AND (
      public.is_league_commissioner(league_id)
      OR EXISTS (
        SELECT 1 FROM public.rosters r
        WHERE r.id = roster_id
          AND r.member_id = public.get_member_id(league_id)
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.gimmick_definitions gd
      WHERE gd.id = gimmick_id AND gd.is_public_v1 = TRUE
    )
    AND (
      public.is_league_commissioner(league_id)
      OR EXISTS (
        SELECT 1 FROM public.rosters r
        WHERE r.id = roster_id
          AND r.member_id = public.get_member_id(league_id)
      )
    )
  );

-- PLAYING-COMMISSIONER BLINDNESS: draft trades strictly private to proposer
CREATE POLICY trades_select_blindness
  ON public.trades FOR SELECT
  TO authenticated
  USING (
    CASE
      WHEN status = 'draft' THEN
        proposer_member_id = public.get_member_id(league_id)
      WHEN status = 'proposed' THEN
        proposer_member_id = public.get_member_id(league_id)
        OR recipient_member_id = public.get_member_id(league_id)
      ELSE
        public.is_league_member(league_id)
    END
  );

CREATE POLICY trades_insert_proposer
  ON public.trades FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_member(league_id)
    AND proposer_member_id = public.get_member_id(league_id)
    AND status IN ('draft', 'proposed')
  );

CREATE POLICY trades_update_participants_or_commissioner
  ON public.trades FOR UPDATE
  TO authenticated
  USING (
    (proposer_member_id = public.get_member_id(league_id) AND status IN ('draft', 'proposed'))
    OR (recipient_member_id = public.get_member_id(league_id) AND status = 'proposed')
    OR (public.is_league_commissioner(league_id) AND status = 'accepted')
  )
  WITH CHECK (
    (proposer_member_id = public.get_member_id(league_id) AND status IN ('draft', 'proposed', 'cancelled'))
    OR (recipient_member_id = public.get_member_id(league_id) AND status IN ('accepted', 'rejected'))
    OR (public.is_league_commissioner(league_id) AND status IN ('vetoed', 'completed'))
  );

CREATE POLICY trades_delete_draft_proposer
  ON public.trades FOR DELETE
  TO authenticated
  USING (
    proposer_member_id = public.get_member_id(league_id)
    AND status = 'draft'
  );

CREATE POLICY trade_items_select_inherit_trade
  ON public.trade_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.trades t
      WHERE t.id = trade_id
    )
  );

CREATE POLICY trade_items_write_draft_proposer
  ON public.trade_items FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.trades t
      WHERE t.id = trade_id
        AND t.status = 'draft'
        AND t.proposer_member_id = public.get_member_id(t.league_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.trades t
      WHERE t.id = trade_id
        AND t.status = 'draft'
        AND t.proposer_member_id = public.get_member_id(t.league_id)
    )
  );

CREATE POLICY waiver_claims_select_blindness
  ON public.waiver_claims FOR SELECT
  TO authenticated
  USING (
    CASE
      WHEN status = 'pending' THEN
        member_id = public.get_member_id(league_id)
      ELSE
        public.is_league_member(league_id)
    END
  );

CREATE POLICY waiver_claims_write_own_pending
  ON public.waiver_claims FOR ALL
  TO authenticated
  USING (
    member_id = public.get_member_id(league_id)
    AND status = 'pending'
  )
  WITH CHECK (
    member_id = public.get_member_id(league_id)
    AND status IN ('pending', 'cancelled')
  );

-- Domain 7: Rounds, Matches, Games, Sealed team_sheets, Availability, Disputes
CREATE POLICY rounds_select
  ON public.rounds FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY rounds_write_commissioner
  ON public.rounds FOR ALL
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY matches_select
  ON public.matches FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY matches_insert_commissioner
  ON public.matches FOR INSERT
  TO authenticated
  WITH CHECK (public.is_league_commissioner(league_id));

CREATE POLICY matches_update_participants_or_commissioner
  ON public.matches FOR UPDATE
  TO authenticated
  USING (public.is_league_commissioner(league_id) OR public.is_match_participant(id))
  WITH CHECK (public.is_league_commissioner(league_id) OR public.is_match_participant(id));

CREATE POLICY matches_delete_commissioner
  ON public.matches FOR DELETE
  TO authenticated
  USING (public.is_league_commissioner(league_id));

CREATE POLICY match_games_select
  ON public.match_games FOR SELECT
  TO authenticated, anon
  USING (public.is_league_member(league_id) OR public.is_league_public(league_id));

CREATE POLICY match_games_write
  ON public.match_games FOR INSERT
  TO authenticated
  WITH CHECK (public.is_match_participant(match_id) OR public.is_league_commissioner(league_id));

CREATE POLICY match_games_update
  ON public.match_games FOR UPDATE
  TO authenticated
  USING (public.is_match_participant(match_id) OR public.is_league_commissioner(league_id))
  WITH CHECK (public.is_match_participant(match_id) OR public.is_league_commissioner(league_id));

CREATE POLICY match_games_delete
  ON public.match_games FOR DELETE
  TO authenticated
  USING (public.is_league_commissioner(league_id));

-- PLAYING-COMMISSIONER BLINDNESS: sealed OTS team_sheets
CREATE POLICY team_sheets_select_sealed
  ON public.team_sheets FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      public.is_league_member(league_id)
      AND public.is_team_sheet_revealed(match_id, is_revealed)
    )
  );

CREATE POLICY team_sheets_insert_owner
  ON public.team_sheets FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
    AND public.is_match_participant(match_id)
    AND is_revealed = FALSE
  );

CREATE POLICY team_sheets_update_owner_unlocked
  ON public.team_sheets FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
    AND locked_at IS NULL
  )
  WITH CHECK (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
  );

CREATE POLICY team_sheets_delete_owner_unlocked
  ON public.team_sheets FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND member_id = public.get_member_id(league_id)
    AND locked_at IS NULL
  );

CREATE POLICY match_availability_select
  ON public.match_availability FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY match_availability_write_own
  ON public.match_availability FOR ALL
  TO authenticated
  USING (
    member_id = public.get_member_id(league_id)
    AND public.is_match_participant(match_id)
  )
  WITH CHECK (
    member_id = public.get_member_id(league_id)
    AND public.is_match_participant(match_id)
  );

CREATE POLICY match_activity_logs_select
  ON public.match_activity_logs FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY match_activity_logs_insert
  ON public.match_activity_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_match_participant(match_id)
    OR public.is_league_commissioner(league_id)
  );

CREATE POLICY disputes_select
  ON public.disputes FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY disputes_insert_participant
  ON public.disputes FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_match_participant(match_id)
    AND opened_by_member_id = public.get_member_id(league_id)
    AND status = 'open'
    AND assigned_commissioner_member_id IS NULL
    AND resolved_by_member_id IS NULL
  );

-- Self-dispute recusal enforced at RLS AND trigger layers
CREATE POLICY disputes_update_uninvolved_commissioner
  ON public.disputes FOR UPDATE
  TO authenticated
  USING (
    public.is_league_commissioner(league_id)
    AND NOT public.is_match_participant(match_id)
  )
  WITH CHECK (
    public.is_league_commissioner(league_id)
    AND NOT public.is_match_participant(match_id)
  );

-- Domain 8: Append-Only League Audit Logs
CREATE POLICY league_audit_logs_select_members
  ON public.league_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_league_member(league_id) OR public.is_platform_admin());

CREATE POLICY league_audit_logs_insert_commissioner
  ON public.league_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_league_commissioner(league_id)
    AND actor_user_id = auth.uid()
  );

-- ============================================================================
-- COMPOSITE INDEXES ON ALL RLS-REFERENCED FOREIGN KEYS
-- ============================================================================

-- Domain 1
CREATE INDEX idx_oauth_token_vault_user_provider
  ON public.oauth_token_vault (user_id, provider);

-- Domain 2
CREATE INDEX idx_regulations_active_gimmick
  ON public.regulations (active_gimmick_id, is_public_v1);
CREATE INDEX idx_regulation_legal_pools_reg_species
  ON public.regulation_legal_pools (regulation_id, species_id);
CREATE INDEX idx_regulation_legal_pools_species
  ON public.regulation_legal_pools (species_id);

-- Domain 3
CREATE INDEX idx_preset_boards_creator_state
  ON public.preset_boards (creator_id, lifecycle_state);
CREATE INDEX idx_preset_boards_regulation_state
  ON public.preset_boards (regulation_id, lifecycle_state);
CREATE INDEX idx_preset_board_entries_board_species
  ON public.preset_board_entries (board_id, species_id);

-- Domain 4
CREATE INDEX idx_leagues_created_by_status
  ON public.leagues (created_by, status);
CREATE INDEX idx_leagues_regulation_visibility
  ON public.leagues (regulation_id, visibility);
CREATE INDEX idx_league_members_league_user_status
  ON public.league_members (league_id, user_id, status);
CREATE INDEX idx_league_members_league_role_status
  ON public.league_members (league_id, role, status);
CREATE INDEX idx_league_members_user_league
  ON public.league_members (user_id, league_id);
CREATE INDEX idx_league_board_snapshots_league_created
  ON public.league_board_snapshots (league_id, created_at DESC);
CREATE INDEX idx_league_amendments_league_status
  ON public.league_amendments (league_id, status);
CREATE INDEX idx_league_amendments_proposer
  ON public.league_amendments (proposed_by_member_id);
CREATE INDEX idx_league_amendment_signatures_amendment_member
  ON public.league_amendment_signatures (amendment_id, member_id);
CREATE INDEX idx_league_amendment_signatures_league_member
  ON public.league_amendment_signatures (league_id, member_id);

-- Domain 5
CREATE INDEX idx_draft_sessions_league_status
  ON public.draft_sessions (league_id, status);
CREATE INDEX idx_draft_picks_league_member
  ON public.draft_picks (league_id, member_id);
CREATE INDEX idx_draft_picks_session_member
  ON public.draft_picks (draft_session_id, member_id);
CREATE INDEX idx_draft_picks_species
  ON public.draft_picks (species_id);
CREATE INDEX idx_draft_queues_league_user_member
  ON public.draft_queues (league_id, user_id, member_id);
CREATE INDEX idx_draft_queues_session_user
  ON public.draft_queues (draft_session_id, user_id);
CREATE INDEX idx_auction_bids_league_bidder
  ON public.auction_bids (league_id, bidder_member_id);
CREATE INDEX idx_auction_bids_session_species_status
  ON public.auction_bids (draft_session_id, species_id, status);

-- Domain 6
CREATE UNIQUE INDEX idx_rosters_unique_active_species
  ON public.rosters (league_id, species_id)
  WHERE is_active = TRUE;
CREATE INDEX idx_rosters_league_member_active
  ON public.rosters (league_id, member_id, is_active);
CREATE INDEX idx_roster_gimmick_designations_league_roster
  ON public.roster_gimmick_designations (league_id, roster_id);
CREATE INDEX idx_roster_gimmick_designations_gimmick
  ON public.roster_gimmick_designations (gimmick_id);
CREATE INDEX idx_trades_league_status_proposer
  ON public.trades (league_id, status, proposer_member_id);
CREATE INDEX idx_trades_league_status_recipient
  ON public.trades (league_id, status, recipient_member_id);
CREATE INDEX idx_trade_items_trade_league
  ON public.trade_items (trade_id, league_id);
CREATE INDEX idx_trade_items_league_roster
  ON public.trade_items (league_id, roster_id);
CREATE INDEX idx_waiver_claims_league_member_status
  ON public.waiver_claims (league_id, member_id, status);

-- Domain 7
CREATE INDEX idx_rounds_league_stage_number
  ON public.rounds (league_id, stage, round_number);
CREATE INDEX idx_matches_league_round
  ON public.matches (league_id, round_id);
CREATE INDEX idx_matches_league_coach_a
  ON public.matches (league_id, coach_a_member_id);
CREATE INDEX idx_matches_league_coach_b
  ON public.matches (league_id, coach_b_member_id);
CREATE INDEX idx_matches_id_scheduled_time
  ON public.matches (id, scheduled_time);
CREATE INDEX idx_match_games_match_league
  ON public.match_games (match_id, league_id);
CREATE INDEX idx_team_sheets_match_member_locked
  ON public.team_sheets (match_id, member_id, locked_at);
CREATE INDEX idx_team_sheets_league_user_match
  ON public.team_sheets (league_id, user_id, match_id);
CREATE INDEX idx_team_sheets_league_revealed
  ON public.team_sheets (league_id, is_revealed);
CREATE INDEX idx_match_availability_match_member
  ON public.match_availability (match_id, member_id);
CREATE INDEX idx_match_availability_league_member
  ON public.match_availability (league_id, member_id);
CREATE INDEX idx_match_activity_logs_match_created
  ON public.match_activity_logs (match_id, created_at DESC);
CREATE INDEX idx_match_activity_logs_league_match
  ON public.match_activity_logs (league_id, match_id);
CREATE INDEX idx_disputes_league_match_status
  ON public.disputes (league_id, match_id, status);
CREATE INDEX idx_disputes_opened_by
  ON public.disputes (opened_by_member_id);

-- Domain 8
CREATE INDEX idx_league_audit_logs_league_created
  ON public.league_audit_logs (league_id, created_at DESC);
CREATE INDEX idx_league_audit_logs_actor_league
  ON public.league_audit_logs (actor_user_id, league_id);

COMMIT;
