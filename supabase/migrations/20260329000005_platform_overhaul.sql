-- ============================================================================
-- PokeDraft League Manager (PDLM) — Platform Overhaul Schema, Invites & RPCs
-- File: 20260329000005_platform_overhaul.sql
--
-- Features:
--   1. Guarantees regulation lookup RLS + active Reg M-D & archived past regulation
--   2. League icon/banner, season_number, member branding & readiness
--   3. Capped link invites + direct email invites (`public.league_invites` + RLS)
--   4. Draft session async 7-day hard deadline & pause/resume support
--   5. Atomic SECURITY DEFINER RPCs (always invoked with caller's User JWT):
--        - get_invite_preview
--        - accept_league_invite
--        - remove_lobby_coach
--        - start_randomized_draft
--        - pause_or_resume_draft
--        - generate_league_schedule
--        - commissioner_override_match_result
--        - process_waiver_claims (supports inverse-standings waiver priority)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Guarantee Regulation Visibility (Active + Past Official Regulations) & Seed
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS regulations_select_v1 ON public.regulations;
CREATE POLICY regulations_select_v1
  ON public.regulations FOR SELECT
  TO authenticated, anon
  USING (
    is_public_v1 = TRUE
    OR is_active = TRUE
    OR ends_at IS NOT NULL
    OR public.is_platform_admin()
  );

INSERT INTO public.gimmick_definitions (
  id, slug, name, description, is_public_v1, max_per_roster, requires_held_item, metadata
)
VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    'mega_evolution',
    'Mega Evolution',
    'Native Pokémon Champions Regulation Set M-D battle mechanic activated via a held Mega Stone.',
    TRUE,
    2,
    TRUE,
    '{"platform": "pokemon_champions", "regulation": "M-D"}'::jsonb
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    'terastallization',
    'Terastallization',
    'Legacy Generation IX mechanic quarantined from v1 Pokémon Champions leagues.',
    FALSE,
    1,
    FALSE,
    '{"legacy_generation": 9, "quarantined_v1": true}'::jsonb
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    'dynamax',
    'Dynamax / Gigantamax',
    'Legacy Generation VIII mechanic quarantined from v1 Pokémon Champions leagues.',
    FALSE,
    1,
    FALSE,
    '{"legacy_generation": 8, "quarantined_v1": true}'::jsonb
  ),
  (
    '10000000-0000-0000-0000-000000000004',
    'z_moves',
    'Z-Moves',
    'Legacy Generation VII mechanic quarantined from v1 Pokémon Champions leagues.',
    FALSE,
    1,
    TRUE,
    '{"legacy_generation": 7, "quarantined_v1": true}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

-- Baseline core species catalog aligned exactly with supabase/seed.sql UUIDs & slugs
INSERT INTO public.species_catalog (
  id, dex_number, slug, name_en, form_name, localized_names,
  type_primary, type_secondary, base_stats, abilities,
  is_restricted, is_mythical, is_mega, base_species_slug, sprite_path
)
VALUES
  ('30000000-0000-0000-0000-000000000001', 727,  'incineroar',          'Incineroar',          NULL,           '{"ja":"ガオガエン","de":"Fuegro","fr":"Félinferno","es-ES":"Incineroar","ko":"어흥염","zh-Hans":"炽焰咆哮虎"}'::jsonb, 'Fire',     'Dark',    '{"hp":95,"atk":115,"def":90,"spa":80,"spd":90,"spe":60}'::jsonb,  ARRAY['Blaze','Intimidate'], FALSE, FALSE, FALSE, NULL, '727.png'),
  ('30000000-0000-0000-0000-000000000002', 812,  'rillaboom',           'Rillaboom',           NULL,           '{"ja":"ゴリランダー","de":"Gortrom","fr":"Gorythmic","es-ES":"Rillaboom","ko":"고릴타","zh-Hans":"轰擂金刚猩"}'::jsonb, 'Grass',    NULL,      '{"hp":100,"atk":125,"def":90,"spa":60,"spd":70,"spe":85}'::jsonb, ARRAY['Overgrow','Grassy Surge'], FALSE, FALSE, FALSE, NULL, '812.png'),
  ('30000000-0000-0000-0000-000000000003', 591,  'amoonguss',           'Amoonguss',           NULL,           '{"ja":"モロバレル","de":"Hutsassa","fr":"Gaulet","es-ES":"Amoonguss","ko":"뽀록나","zh-Hans":"败露球菇"}'::jsonb, 'Grass',    'Poison',  '{"hp":114,"atk":85,"def":70,"spa":85,"spd":80,"spe":30}'::jsonb,  ARRAY['Effect Spore','Regenerator'], FALSE, FALSE, FALSE, NULL, '591.png'),
  ('30000000-0000-0000-0000-000000000004', 641,  'tornadus-incarnate',  'Tornadus',            'Incarnate',    '{"ja":"トルネロス","de":"Boreos","fr":"Boréas","es-ES":"Tornadus","ko":"토네로스","zh-Hans":"龙卷云"}'::jsonb, 'Flying',   NULL,      '{"hp":79,"atk":115,"def":70,"spa":125,"spd":80,"spe":111}'::jsonb, ARRAY['Prankster','Defiant'], FALSE, FALSE, FALSE, NULL, '641.png'),
  ('30000000-0000-0000-0000-000000000005', 645,  'landorus-incarnate',  'Landorus',            'Incarnate',    '{"ja":"ランドロス","de":"Demeteros","fr":"Démétéros","es-ES":"Landorus","ko":"랜드로스","zh-Hans":"土地云"}'::jsonb, 'Ground',   'Flying',  '{"hp":89,"atk":125,"def":90,"spa":115,"spd":80,"spe":101}'::jsonb, ARRAY['Sand Force','Sheer Force'], FALSE, FALSE, FALSE, NULL, '645.png'),
  ('30000000-0000-0000-0000-000000000006', 892,  'urshifu-rapid-strike','Urshifu-Rapid-Strike','Rapid-Strike', '{"ja":"ウーラオス","de":"Wulaosu","fr":"Shifours","es-ES":"Urshifu","ko":"우라오스","zh-Hans":"武道熊师"}'::jsonb, 'Fighting', 'Water',   '{"hp":100,"atk":130,"def":100,"spa":63,"spd":60,"spe":97}'::jsonb, ARRAY['Unseen Fist'], FALSE, FALSE, FALSE, NULL, '10191.png'),
  ('30000000-0000-0000-0000-000000000007', 1018, 'archaludon',          'Archaludon',          NULL,           '{"ja":"ブリジュラス","de":"Briduradon","fr":"Pondralugon","es-ES":"Archaludon","ko":"브리두라스","zh-Hans":"铝钢桥龙"}'::jsonb, 'Steel',    'Dragon',  '{"hp":90,"atk":105,"def":130,"spa":125,"spd":65,"spe":85}'::jsonb, ARRAY['Stamina','Sturdy','Stalwart'], FALSE, FALSE, FALSE, NULL, '1018.png'),
  ('30000000-0000-0000-0000-000000000008', 279,  'pelipper',            'Pelipper',            NULL,           '{"ja":"ペリッパー","de":"Pelipper","fr":"Bekipan","es-ES":"Pelipper","ko":"패리퍼","zh-Hans":"大嘴鸥"}'::jsonb, 'Water',    'Flying',  '{"hp":60,"atk":50,"def":100,"spa":95,"spd":70,"spe":65}'::jsonb,  ARRAY['Keen Eye','Drizzle','Rain Dish'], FALSE, FALSE, FALSE, NULL, '279.png'),
  ('30000000-0000-0000-0000-000000000009', 547,  'whimsicott',          'Whimsicott',          NULL,           '{"ja":"エルフーン","de":"Elfun","fr":"Farfaduvet","es-ES":"Whimsicott","ko":"엘풍","zh-Hans":"风妖精"}'::jsonb, 'Grass',    'Fairy',   '{"hp":60,"atk":67,"def":85,"spa":77,"spd":75,"spe":116}'::jsonb, ARRAY['Prankster','Infiltrator','Chlorophyll'], FALSE, FALSE, FALSE, NULL, '547.png'),
  ('30000000-0000-0000-0000-000000000010', 149,  'dragonite',           'Dragonite',           NULL,           '{"ja":"カイリュー","de":"Dragoran","fr":"Dracolosse","es-ES":"Dragonite","ko":"망나뇽","zh-Hans":"快龙"}'::jsonb, 'Dragon',   'Flying',  '{"hp":91,"atk":134,"def":95,"spa":100,"spd":100,"spe":80}'::jsonb, ARRAY['Inner Focus','Multiscale'], FALSE, FALSE, FALSE, NULL, '149.png'),
  ('30000000-0000-0000-0000-000000000011', 1000, 'gholdengo',           'Gholdengo',           NULL,           '{"ja":"サーフゴー","de":"Monetigo","fr":"Gromago","es-ES":"Gholdengo","ko":"타부자고","zh-Hans":"赛富豪"}'::jsonb, 'Steel',    'Ghost',   '{"hp":87,"atk":60,"def":95,"spa":133,"spd":91,"spe":84}'::jsonb,  ARRAY['Good as Gold'], FALSE, FALSE, FALSE, NULL, '1000.png'),
  ('30000000-0000-0000-0000-000000000012', 983,  'kingambit',           'Kingambit',           NULL,           '{"ja":"ドドゲザン","de":"Gladimperio","fr":"Scalpereur","es-ES":"Kingambit","ko":"대도각참","zh-Hans":"仆刀将军"}'::jsonb, 'Dark',     'Steel',   '{"hp":100,"atk":135,"def":120,"spa":60,"spd":85,"spe":50}'::jsonb, ARRAY['Defiant','Supreme Overlord','Pressure'], FALSE, FALSE, FALSE, NULL, '983.png'),
  ('30000000-0000-0000-0000-000000000013', 981,  'farigiraf',           'Farigiraf',           NULL,           '{"ja":"リキキリン","de":"Farigiraf","fr":"Farigiraf","es-ES":"Farigiraf","ko":"키키링","zh-Hans":"奇麒麟"}'::jsonb, 'Normal',   'Psychic', '{"hp":120,"atk":90,"def":70,"spa":110,"spd":70,"spe":60}'::jsonb, ARRAY['Cud Chew','Armor Tail','Sap Sipper'], FALSE, FALSE, FALSE, NULL, '981.png'),
  ('30000000-0000-0000-0000-000000000014', 901,  'ursaluna-bloodmoon',  'Ursaluna-Bloodmoon',  'Bloodmoon',    '{"ja":"ガチグマ","de":"Ursaluna","fr":"Ursaking","es-ES":"Ursaluna","ko":"다투곰","zh-Hans":"月月熊"}'::jsonb, 'Ground',   'Normal',  '{"hp":113,"atk":70,"def":120,"spa":135,"spd":65,"spe":52}'::jsonb, ARRAY['Mind''s Eye'], FALSE, FALSE, FALSE, 'ursaluna', '10272.png'),
  ('30000000-0000-0000-0000-000000000015', 6,    'charizard-mega-y',    'Charizard-Mega-Y',    'Mega-Y',       '{"ja":"メガリザードンY","de":"Mega-Glurak Y","fr":"Méga-Dracaufeu Y","es-ES":"Mega-Charizard Y","ko":"메가리자몽Y","zh-Hans":"超级喷火龙Y"}'::jsonb, 'Fire',     'Flying',  '{"hp":78,"atk":104,"def":78,"spa":159,"spd":115,"spe":100}'::jsonb, ARRAY['Drought'], FALSE, FALSE, TRUE, 'charizard', '10035.png'),
  ('30000000-0000-0000-0000-000000000016', 115,  'kangaskhan-mega',     'Kangaskhan-Mega',     'Mega',         '{"ja":"メガガルーラ","de":"Mega-Kangama","fr":"Méga-Kangourex","es-ES":"Mega-Kangaskhan","ko":"메가캥카","zh-Hans":"超级袋兽"}'::jsonb, 'Normal',   NULL,      '{"hp":105,"atk":125,"def":100,"spa":60,"spd":100,"spe":100}'::jsonb, ARRAY['Parental Bond'], FALSE, FALSE, TRUE, 'kangaskhan', '10039.png'),
  ('30000000-0000-0000-0000-000000000017', 376,  'metagross-mega',      'Metagross-Mega',      'Mega',         '{"ja":"メガメタグロス","de":"Mega-Metagross","fr":"Méga-Métalosse","es-ES":"Mega-Metagross","ko":"메가메타그로스","zh-Hans":"超级巨金怪"}'::jsonb, 'Steel',    'Psychic', '{"hp":80,"atk":145,"def":150,"spa":105,"spd":110,"spe":110}'::jsonb, ARRAY['Tough Claws'], FALSE, FALSE, TRUE, 'metagross', '10076.png'),
  ('30000000-0000-0000-0000-000000000018', 282,  'gardevoir-mega',      'Gardevoir-Mega',      'Mega',         '{"ja":"メガサーナイト","de":"Mega-Guardevoir","fr":"Méga-Gardevoir","es-ES":"Mega-Gardevoir","ko":"메가가디안","zh-Hans":"超级沙奈朵"}'::jsonb, 'Psychic',  'Fairy',   '{"hp":68,"atk":85,"def":65,"spa":165,"spd":135,"spe":100}'::jsonb, ARRAY['Pixilate'], FALSE, FALSE, TRUE, 'gardevoir', '10051.png'),
  ('30000000-0000-0000-0000-000000000019', 373,  'salamence-mega',      'Salamence-Mega',      'Mega',         '{"ja":"メガボーマンダ","de":"Mega-Brutalanda","fr":"Méga-Drattak","es-ES":"Mega-Salamence","ko":"메가보만다","zh-Hans":"超级暴飞龙"}'::jsonb, 'Dragon',   'Flying',  '{"hp":95,"atk":145,"def":130,"spa":120,"spd":90,"spe":120}'::jsonb, ARRAY['Aerilate'], FALSE, FALSE, TRUE, 'salamence', '10089.png'),
  ('30000000-0000-0000-0000-000000000020', 987,  'flutter-mane',        'Flutter Mane',        NULL,           '{"ja":"ハバタクカミ","de":"Flatterhaar","fr":"Flotte-Mèche","es-ES":"Melenaleteo","ko":"날개치는머리","zh-Hans":"振翼发"}'::jsonb, 'Ghost',    'Fairy',   '{"hp":55,"atk":55,"def":55,"spa":135,"spd":135,"spe":135}'::jsonb, ARRAY['Protosynthesis'], FALSE, FALSE, FALSE, NULL, '987.png')
ON CONFLICT DO NOTHING;

INSERT INTO public.regulations (
  id,
  code,
  name,
  game_platform,
  battle_format,
  level_cap,
  species_clause,
  item_clause,
  max_restricted_per_team,
  active_gimmick_id,
  starts_at,
  ends_at,
  is_active,
  is_public_v1,
  rules_metadata
)
VALUES
  (
    '20000000-0000-0000-0000-000000000001',
    'champions_reg_md',
    'Pokémon Champions — Regulation Set M-D',
    'pokemon_champions',
    'vgc_doubles',
    50,
    TRUE,
    TRUE,
    0,
    (SELECT id FROM public.gimmick_definitions WHERE slug = 'mega_evolution' LIMIT 1),
    '2026-12-02T00:00:00Z',
    '2027-03-03T23:59:59Z',
    TRUE,
    TRUE,
    '{"open_team_sheets":true,"bring_six_pick_four":true,"mega_evolution_enabled":true}'::jsonb
  ),
  (
    '20000000-0000-0000-0000-000000000002',
    'sv_reg_h',
    'Scarlet & Violet — Regulation H (Archived)',
    'scarlet_violet',
    'vgc_doubles',
    50,
    TRUE,
    TRUE,
    0,
    NULL,
    '2024-09-01T00:00:00Z',
    '2025-01-05T23:59:59Z',
    FALSE,
    TRUE,
    '{"open_team_sheets":true,"bring_six_pick_four":true,"restricted_legendaries_allowed":false}'::jsonb
  )
ON CONFLICT (code) DO UPDATE
SET
  is_public_v1 = TRUE,
  name = EXCLUDED.name;

-- Ensure both Reg M-D and Archived Reg H have legal pools if empty
INSERT INTO public.regulation_legal_pools (
  regulation_id,
  species_id,
  is_legal,
  default_point_cost,
  default_tier
)
SELECT
  r.id,
  sc.id,
  TRUE,
  GREATEST(5, LEAST(22, ((COALESCE((sc.base_stats->>'spe')::int, 80) + 100) / 10))),
  CASE WHEN sc.is_mega THEN 'S' WHEN COALESCE((sc.base_stats->>'spe')::int, 80) >= 100 THEN 'A' ELSE 'B' END
FROM public.regulations r
JOIN public.species_catalog sc ON TRUE
WHERE r.code = 'champions_reg_md'
  AND sc.is_mythical = FALSE
ON CONFLICT (regulation_id, species_id) DO NOTHING;

INSERT INTO public.regulation_legal_pools (
  regulation_id,
  species_id,
  is_legal,
  default_point_cost,
  default_tier
)
SELECT
  r.id,
  sc.id,
  TRUE,
  12,
  'B'
FROM public.regulations r
JOIN public.species_catalog sc ON TRUE
WHERE r.code = 'sv_reg_h'
  AND sc.is_mega = FALSE
  AND sc.is_restricted = FALSE
  AND sc.is_mythical = FALSE
LIMIT 120
ON CONFLICT (regulation_id, species_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Extend Leagues, League Members & Draft Sessions for Branding, Pacing & Pause
-- ----------------------------------------------------------------------------
ALTER TABLE public.leagues
  ADD COLUMN IF NOT EXISTS icon_url text,
  ADD COLUMN IF NOT EXISTS banner_url text,
  ADD COLUMN IF NOT EXISTS season_number int NOT NULL DEFAULT 1;

ALTER TABLE public.league_members
  ADD COLUMN IF NOT EXISTS team_logo_url text,
  ADD COLUMN IF NOT EXISTS primary_color text NOT NULL DEFAULT '#D92D3A',
  ADD COLUMN IF NOT EXISTS secondary_color text NOT NULL DEFAULT '#1A202C',
  ADD COLUMN IF NOT EXISTS is_ready boolean NOT NULL DEFAULT TRUE;

ALTER TABLE public.draft_sessions
  ADD COLUMN IF NOT EXISTS pacing_mode text NOT NULL DEFAULT 'live'
    CHECK (pacing_mode IN ('live', 'async')),
  ADD COLUMN IF NOT EXISTS soft_reminder_hours int NOT NULL DEFAULT 8
    CHECK (soft_reminder_hours BETWEEN 1 AND 72),
  ADD COLUMN IF NOT EXISTS hard_deadline_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS remaining_turn_seconds int;

-- ----------------------------------------------------------------------------
-- 3. League Invites Table (Capped Links + Direct Email Invites)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.league_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  invite_type text NOT NULL CHECK (invite_type IN ('link', 'email')),
  token text NOT NULL UNIQUE,
  invited_email text,
  max_uses int NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  uses_count int NOT NULL DEFAULT 0 CHECK (uses_count >= 0 AND uses_count <= max_uses),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'exhausted', 'revoked', 'accepted')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (
    (invite_type = 'email' AND invited_email IS NOT NULL AND max_uses = 1)
    OR (invite_type = 'link')
  )
);
ALTER TABLE public.league_invites ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_league_invites_updated_at ON public.league_invites;
CREATE TRIGGER trg_league_invites_updated_at
  BEFORE UPDATE ON public.league_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_league_invites_league_status
  ON public.league_invites (league_id, status);
CREATE INDEX IF NOT EXISTS idx_league_invites_email
  ON public.league_invites (lower(invited_email))
  WHERE invited_email IS NOT NULL;

DROP POLICY IF EXISTS league_invites_select_comm_or_invitee ON public.league_invites;
CREATE POLICY league_invites_select_comm_or_invitee
  ON public.league_invites FOR SELECT
  TO authenticated
  USING (
    public.is_league_commissioner(league_id)
    OR (
      invited_email IS NOT NULL
      AND lower(invited_email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  );

DROP POLICY IF EXISTS league_invites_write_commissioner ON public.league_invites;
CREATE POLICY league_invites_write_commissioner
  ON public.league_invites FOR ALL
  TO authenticated
  USING (public.is_league_commissioner(league_id))
  WITH CHECK (public.is_league_commissioner(league_id));

-- ----------------------------------------------------------------------------
-- 4. Supabase Storage Bucket (`league-assets`) for Icons, Banners & Team Logos
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'league-assets',
    'league-assets',
    TRUE,
    2097152,
    ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
  )
  ON CONFLICT (id) DO NOTHING;

  DROP POLICY IF EXISTS league_assets_public_read ON storage.objects;
  CREATE POLICY league_assets_public_read
    ON storage.objects FOR SELECT
    TO public
    USING (bucket_id = 'league-assets');

  DROP POLICY IF EXISTS league_assets_auth_insert ON storage.objects;
  CREATE POLICY league_assets_auth_insert
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'league-assets');
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 5. SECURITY DEFINER RPC: Preview Invite Safely Before Joining
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_invite_preview(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_invite record;
  v_league record;
  v_reg_name text;
  v_joined int;
  v_planned int;
BEGIN
  SELECT li.*
  INTO v_invite
  FROM public.league_invites li
  WHERE li.token = trim(COALESCE(p_token, ''))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', FALSE, 'reason', 'Invite code was not found.');
  END IF;

  SELECT l.*
  INTO v_league
  FROM public.leagues l
  WHERE l.id = v_invite.league_id;

  SELECT r.name INTO v_reg_name
  FROM public.regulations r
  WHERE r.id = v_league.regulation_id;

  SELECT COUNT(*)::int INTO v_joined
  FROM public.league_members lm
  WHERE lm.league_id = v_league.id
    AND lm.status = 'active'
    AND lm.is_playing = TRUE;

  v_planned := COALESCE((v_league.config->'draft'->>'planned_coach_count')::int, 8);

  RETURN jsonb_build_object(
    'valid', (
      v_invite.status = 'active'
      AND v_invite.uses_count < v_invite.max_uses
      AND v_joined < v_planned
      AND (v_invite.expires_at IS NULL OR v_invite.expires_at > NOW())
    ),
    'status', v_invite.status,
    'invite_type', v_invite.invite_type,
    'invited_email', v_invite.invited_email,
    'max_uses', v_invite.max_uses,
    'uses_count', v_invite.uses_count,
    'remaining_uses', GREATEST(0, LEAST(v_invite.max_uses - v_invite.uses_count, v_planned - v_joined)),
    'league_id', v_league.id,
    'league_slug', v_league.slug,
    'league_name', v_league.name,
    'league_description', v_league.description,
    'icon_url', v_league.icon_url,
    'banner_url', v_league.banner_url,
    'regulation_name', COALESCE(v_reg_name, 'Pokémon Champions — Regulation Set M-D'),
    'planned_coaches', v_planned,
    'joined_coaches', v_joined
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO authenticated, anon;

-- ----------------------------------------------------------------------------
-- 6. SECURITY DEFINER RPC: Accept Invite With Team Onboarding Branding
-- ----------------------------------------------------------------------------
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
  RETURNING id INTO v_member_id;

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

  IF v_league.status <> 'setup' THEN
    RAISE EXCEPTION 'Lobby seats can only be reopened before the draft starts.' USING ERRCODE = '55000';
  END IF;

  SELECT lm.* INTO v_target
  FROM public.league_members lm
  WHERE lm.id = p_member_id
    AND lm.league_id = p_league_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target.role = 'commissioner' THEN
    RAISE EXCEPTION 'League commissioner cannot be removed from lobby.' USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.league_members WHERE id = p_member_id;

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

-- ----------------------------------------------------------------------------
-- 8. SECURITY DEFINER RPC: Start Draft With System-Randomized Order
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_randomized_draft(
  p_league_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_comm_id uuid;
  v_league record;
  v_session record;
  v_planned int;
  v_order uuid[];
  v_turn_exp timestamptz;
  v_hard_deadline timestamptz;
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
    RAISE EXCEPTION 'Unauthorized: only a commissioner may start the draft.' USING ERRCODE = '42501';
  END IF;

  SELECT l.* INTO v_league
  FROM public.leagues l
  WHERE l.id = p_league_id
  FOR UPDATE;

  SELECT ds.* INTO v_session
  FROM public.draft_sessions ds
  WHERE ds.league_id = p_league_id
  ORDER BY ds.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No draft session initialized for this league.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status = 'live' THEN
    RETURN jsonb_build_object(
      'draft_session_id', v_session.id,
      'status', 'live',
      'draft_order', v_session.draft_order
    );
  END IF;

  v_planned := COALESCE((v_league.config->'draft'->>'planned_coach_count')::int, 8);

  IF COALESCE(v_league.season_number, 1) <= 1 THEN
    -- Season 1: 100% system-randomized draft order
    SELECT ARRAY_AGG(lm.id ORDER BY gen_random_uuid())
    INTO v_order
    FROM public.league_members lm
    WHERE lm.league_id = p_league_id
      AND lm.status = 'active'
      AND lm.is_playing = TRUE;
  ELSE
    -- Subsequent seasons: inverse previous-season standings (seed DESC = worst to best)
    SELECT ARRAY_AGG(lm.id ORDER BY COALESCE(lm.seed, 0) DESC, lm.joined_at ASC)
    INTO v_order
    FROM public.league_members lm
    WHERE lm.league_id = p_league_id
      AND lm.status = 'active'
      AND lm.is_playing = TRUE;
  END IF;

  IF COALESCE(array_length(v_order, 1), 0) < v_planned THEN
    RAISE EXCEPTION 'Cannot start draft until all % coach seats are filled (% joined).',
      v_planned, COALESCE(array_length(v_order, 1), 0)
      USING ERRCODE = '55000';
  END IF;

  v_hard_deadline := CASE
    WHEN v_session.pacing_mode = 'async' THEN NOW() + interval '7 days'
    ELSE NULL
  END;

  v_turn_exp := CASE
    WHEN v_session.pacing_mode = 'live' THEN NOW() + make_interval(secs => GREATEST(15, COALESCE(v_session.pick_timer_seconds, 90)))
    ELSE NOW() + make_interval(hours => GREATEST(1, COALESCE(v_session.soft_reminder_hours, 8)))
  END;

  UPDATE public.draft_sessions
  SET
    status = 'live',
    draft_order = to_jsonb(v_order),
    current_pick_number = 1,
    current_turn_member_id = v_order[1],
    started_at = NOW(),
    turn_expires_at = v_turn_exp,
    hard_deadline_at = v_hard_deadline
  WHERE id = v_session.id;

  UPDATE public.leagues
  SET status = 'drafting'
  WHERE id = p_league_id;

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  )
  VALUES (
    p_league_id,
    v_caller_uid,
    v_comm_id,
    'draft_started_randomized',
    'draft_session',
    v_session.id,
    'Commissioner launched draft with automated system order.',
    jsonb_build_object(
      'season_number', COALESCE(v_league.season_number, 1),
      'pacing_mode', v_session.pacing_mode,
      'hard_deadline_at', v_hard_deadline,
      'coach_count', array_length(v_order, 1)
    )
  );

  RETURN jsonb_build_object(
    'draft_session_id', v_session.id,
    'status', 'live',
    'draft_order', v_order,
    'hard_deadline_at', v_hard_deadline
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_randomized_draft(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_randomized_draft(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. SECURITY DEFINER RPC: Pause or Resume Draft (Only Live Commissioner Action)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pause_or_resume_draft(
  p_draft_session_id uuid,
  p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_session record;
  v_comm_id uuid;
  v_remaining_secs int;
  v_new_expiry timestamptz;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('pause', 'resume') THEN
    RAISE EXCEPTION 'Unsupported draft control action: %', p_action USING ERRCODE = '22023';
  END IF;

  SELECT ds.* INTO v_session
  FROM public.draft_sessions ds
  WHERE ds.id = p_draft_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draft session not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT lm.id INTO v_comm_id
  FROM public.league_members lm
  WHERE lm.league_id = v_session.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only a commissioner may pause or resume the draft.' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'pause' THEN
    IF v_session.status <> 'live' THEN
      RAISE EXCEPTION 'Only a live draft can be paused.' USING ERRCODE = '55000';
    END IF;
    v_remaining_secs := GREATEST(10, COALESCE(EXTRACT(EPOCH FROM (v_session.turn_expires_at - NOW()))::int, 90));
    UPDATE public.draft_sessions
    SET
      status = 'paused',
      paused_at = NOW(),
      remaining_turn_seconds = v_remaining_secs
    WHERE id = p_draft_session_id;

    INSERT INTO public.league_audit_logs (
      league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification
    )
    VALUES (
      v_session.league_id, v_caller_uid, v_comm_id, 'draft_paused', 'draft_session', p_draft_session_id,
      'Commissioner paused live draft clock.'
    );

    RETURN jsonb_build_object('status', 'paused', 'remaining_turn_seconds', v_remaining_secs);
  END IF;

  -- Resume
  IF v_session.status <> 'paused' THEN
    RAISE EXCEPTION 'Only a paused draft can be resumed.' USING ERRCODE = '55000';
  END IF;

  v_remaining_secs := GREATEST(15, COALESCE(v_session.remaining_turn_seconds, v_session.pick_timer_seconds, 90));
  v_new_expiry := NOW() + make_interval(secs => v_remaining_secs);

  UPDATE public.draft_sessions
  SET
    status = 'live',
    paused_at = NULL,
    remaining_turn_seconds = NULL,
    turn_expires_at = v_new_expiry
  WHERE id = p_draft_session_id;

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification
  )
  VALUES (
    v_session.league_id, v_caller_uid, v_comm_id, 'draft_resumed', 'draft_session', p_draft_session_id,
    'Commissioner resumed draft clock.'
  );

  RETURN jsonb_build_object('status', 'live', 'turn_expires_at', v_new_expiry);
END;
$$;

REVOKE ALL ON FUNCTION public.pause_or_resume_draft(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pause_or_resume_draft(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. SECURITY DEFINER RPC: Auto-Generate Bo3 Schedule on Draft Completion
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_league_schedule(
  p_league_id uuid,
  p_pairings jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_member_id uuid;
  v_existing_rounds int;
  v_item jsonb;
  v_idx int;
  v_round_num int;
  v_stage text;
  v_round_id uuid;
  v_coach_a uuid;
  v_coach_b uuid;
  v_is_bye boolean;
  v_inserted_matches int := 0;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT lm.id INTO v_member_id
  FROM public.league_members lm
  WHERE lm.league_id = p_league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: only active league members may initialize schedule.' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::int INTO v_existing_rounds
  FROM public.rounds r
  WHERE r.league_id = p_league_id;

  IF v_existing_rounds > 0 THEN
    RETURN jsonb_build_object('already_generated', TRUE, 'rounds_count', v_existing_rounds);
  END IF;

  IF jsonb_typeof(p_pairings) <> 'array' THEN
    RAISE EXCEPTION 'p_pairings must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  FOR v_idx IN 0 .. jsonb_array_length(p_pairings) - 1 LOOP
    v_item := p_pairings->v_idx;
    v_round_num := (v_item->>'roundNumber')::int;
    v_stage := COALESCE(v_item->>'stage', 'regular');
    IF v_stage NOT IN ('regular', 'swiss', 'play_in', 'playoffs', 'finals') THEN
      v_stage := 'regular';
    END IF;
    v_coach_a := (v_item->>'coachAMemberId')::uuid;
    v_coach_b := NULLIF(trim(COALESCE(v_item->>'coachBMemberId', '')), '')::uuid;
    v_is_bye := COALESCE((v_item->>'isBye')::boolean, FALSE) OR v_coach_b IS NULL;

    INSERT INTO public.rounds (league_id, round_number, stage, label, status)
    VALUES (
      p_league_id,
      v_round_num,
      v_stage,
      'Week ' || v_round_num,
      CASE WHEN v_round_num = 1 THEN 'active' ELSE 'upcoming' END
    )
    ON CONFLICT (league_id, stage, round_number) DO UPDATE
      SET label = EXCLUDED.label
    RETURNING id INTO v_round_id;

    INSERT INTO public.matches (
      league_id,
      round_id,
      coach_a_member_id,
      coach_b_member_id,
      is_bye,
      best_of,
      status,
      winner_member_id,
      coach_a_games_won,
      coach_b_games_won,
      completed_at
    )
    VALUES (
      p_league_id,
      v_round_id,
      v_coach_a,
      CASE WHEN v_is_bye THEN NULL ELSE v_coach_b END,
      v_is_bye,
      3,
      CASE WHEN v_is_bye THEN 'bye' ELSE 'scheduled' END,
      CASE WHEN v_is_bye THEN v_coach_a ELSE NULL END,
      CASE WHEN v_is_bye THEN 2 ELSE 0 END,
      0,
      CASE WHEN v_is_bye THEN NOW() ELSE NULL END
    );
    v_inserted_matches := v_inserted_matches + 1;
  END LOOP;

  UPDATE public.leagues
  SET status = 'active'
  WHERE id = p_league_id
    AND status IN ('setup', 'drafting');

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  )
  VALUES (
    p_league_id,
    v_caller_uid,
    v_member_id,
    'season_schedule_generated',
    'league',
    p_league_id,
    'Generated regular season Best-of-3 schedule upon draft completion.',
    jsonb_build_object('matches_created', v_inserted_matches)
  );

  RETURN jsonb_build_object('already_generated', FALSE, 'matches_created', v_inserted_matches);
END;
$$;

REVOKE ALL ON FUNCTION public.generate_league_schedule(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_league_schedule(uuid, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. SECURITY DEFINER RPC: Commissioner Bo3 Match Result Override
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commissioner_override_match_result(
  p_match_id uuid,
  p_winner_member_id uuid,
  p_games_a int,
  p_games_b int,
  p_justification text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller_uid uuid;
  v_match record;
  v_comm_id uuid;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_justification IS NULL OR char_length(trim(p_justification)) < 15 THEN
    RAISE EXCEPTION 'Commissioner match override requires 15+ characters justification.' USING ERRCODE = '22023';
  END IF;

  SELECT m.* INTO v_match
  FROM public.matches m
  WHERE m.id = p_match_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Self-dispute recusal check
  IF v_caller_uid IN (
    SELECT lm.user_id FROM public.league_members lm
    WHERE lm.id IN (v_match.coach_a_member_id, v_match.coach_b_member_id)
  ) THEN
    RAISE EXCEPTION 'Self-dispute recusal: participating commissioner cannot override their own match.' USING ERRCODE = '42501';
  END IF;

  SELECT lm.id INTO v_comm_id
  FROM public.league_members lm
  WHERE lm.league_id = v_match.league_id
    AND lm.user_id = v_caller_uid
    AND lm.status = 'active'
    AND lm.role IN ('commissioner', 'co_commissioner')
  LIMIT 1;

  IF v_comm_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: commissioner privileges required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (p_games_a = 2 AND p_games_b IN (0, 1) AND p_winner_member_id = v_match.coach_a_member_id)
    OR (p_games_b = 2 AND p_games_a IN (0, 1) AND p_winner_member_id = v_match.coach_b_member_id)
  ) THEN
    RAISE EXCEPTION 'Best-of-3 override score must be 2-0 or 2-1 matching the declared winner.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.matches
  SET
    status = 'completed',
    winner_member_id = p_winner_member_id,
    coach_a_games_won = p_games_a,
    coach_b_games_won = p_games_b,
    completed_at = NOW()
  WHERE id = p_match_id;

  INSERT INTO public.league_audit_logs (
    league_id, actor_user_id, actor_member_id, action, target_type, target_id, justification, metadata
  )
  VALUES (
    v_match.league_id,
    v_caller_uid,
    v_comm_id,
    'match_result_overridden',
    'match',
    p_match_id,
    trim(p_justification),
    jsonb_build_object(
      'winner_member_id', p_winner_member_id,
      'games_a', p_games_a,
      'games_b', p_games_b
    )
  );

  RETURN jsonb_build_object(
    'match_id', p_match_id,
    'status', 'completed',
    'winner_member_id', p_winner_member_id,
    'coach_a_games_won', p_games_a,
    'coach_b_games_won', p_games_b
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commissioner_override_match_result(uuid, uuid, int, int, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commissioner_override_match_result(uuid, uuid, int, int, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 12. Upgrade `process_waiver_claims` with Inverse Standings Priority + Roster Caps
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.process_waiver_claims(uuid);

CREATE OR REPLACE FUNCTION public.process_waiver_claims(
  p_league_id uuid,
  p_reverse_standings_order uuid[] DEFAULT NULL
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
  v_max_roster int;
  v_claim record;
  v_member_budget int;
  v_current_roster_count int;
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

  SELECT
    COALESCE(l.config->'governance'->>'waiver_system', 'rolling_priority'),
    COALESCE((l.config->'economy'->>'max_roster_size')::int, 12)
  INTO v_waiver_system, v_max_roster
  FROM public.leagues l
  WHERE l.id = p_league_id;

  FOR v_claim IN
    SELECT
      wc.*,
      COALESCE(lm.waiver_priority, 999) AS member_waiver_priority,
      CASE
        WHEN p_reverse_standings_order IS NOT NULL THEN
          COALESCE(array_position(p_reverse_standings_order, wc.member_id), 999)
        ELSE 0
      END AS inverse_standings_rank
    FROM public.waiver_claims wc
    JOIN public.league_members lm
      ON lm.id = wc.member_id
    WHERE wc.league_id = p_league_id
      AND wc.status = 'pending'
    ORDER BY
      inverse_standings_rank ASC,
      CASE WHEN p_reverse_standings_order IS NULL AND v_waiver_system = 'fab' THEN wc.faab_bid ELSE 0 END DESC,
      CASE WHEN p_reverse_standings_order IS NULL AND v_waiver_system <> 'fab' THEN COALESCE(lm.waiver_priority, 999) ELSE 0 END ASC,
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

    SELECT COUNT(*)::int INTO v_current_roster_count
    FROM public.rosters r
    WHERE r.league_id = p_league_id
      AND r.member_id = v_claim.member_id
      AND r.is_active = TRUE;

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
       OR (v_claim.drop_roster_id IS NULL AND v_current_roster_count >= v_max_roster)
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
    'Processed pending waiver claims using inverse standings priority.',
    jsonb_build_object(
      'waiver_system', v_waiver_system,
      'inverse_standings_enforced', p_reverse_standings_order IS NOT NULL,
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

REVOKE ALL ON FUNCTION public.process_waiver_claims(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_waiver_claims(uuid, uuid[]) TO authenticated;

COMMIT;
