-- ============================================================================
-- PokeDraft League Manager (PDLM) — Baseline Seed Data
-- Target Format: Pokémon Champions — Regulation Set M-D
-- Window: December 2, 2026 00:00:00Z – March 3, 2027 23:59:59Z
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Gimmick Definitions (Legacy Mechanics Quarantined via is_public_v1 = FALSE)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2. Regulation Registry — Pokémon Champions Regulation Set M-D
-- ----------------------------------------------------------------------------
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
VALUES (
  '20000000-0000-0000-0000-000000000001',
  'champions_reg_md',
  'Pokémon Champions — Regulation Set M-D',
  'pokemon_champions',
  'vgc_doubles',
  50,
  TRUE,
  TRUE,
  0,
  '10000000-0000-0000-0000-000000000001',
  '2026-12-02T00:00:00Z',
  '2027-03-03T23:59:59Z',
  TRUE,
  TRUE,
  '{
    "open_team_sheets": true,
    "bring_six_pick_four": true,
    "mega_evolution_enabled": true,
    "restricted_legendaries_allowed": false
  }'::jsonb
)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Species Catalog (Sample Regulation Set M-D Competitive Pool + Mega Forms)
-- ----------------------------------------------------------------------------
INSERT INTO public.species_catalog (
  id, dex_number, slug, name_en, form_name, localized_names,
  type_primary, type_secondary, base_stats, abilities,
  is_restricted, is_mythical, is_mega, base_species_slug, sprite_path
)
VALUES
  (
    '30000000-0000-0000-0000-000000000001', 727, 'incineroar', 'Incineroar', NULL,
    '{"ja":"ガオガエン","de":"Fuegro","fr":"Félinferno","es-ES":"Incineroar","ko":"어흥염","zh-Hans":"炽焰咆哮虎"}'::jsonb,
    'Fire', 'Dark', '{"hp":95,"atk":115,"def":90,"spa":80,"spd":90,"spe":60}'::jsonb,
    ARRAY['Blaze', 'Intimidate'], FALSE, FALSE, FALSE, NULL, '727.png'
  ),
  (
    '30000000-0000-0000-0000-000000000002', 812, 'rillaboom', 'Rillaboom', NULL,
    '{"ja":"ゴリランダー","de":"Gortrom","fr":"Gorythmic","es-ES":"Rillaboom","ko":"고릴타","zh-Hans":"轰擂金刚猩"}'::jsonb,
    'Grass', NULL, '{"hp":100,"atk":125,"def":90,"spa":60,"spd":70,"spe":85}'::jsonb,
    ARRAY['Overgrow', 'Grassy Surge'], FALSE, FALSE, FALSE, NULL, '812.png'
  ),
  (
    '30000000-0000-0000-0000-000000000003', 591, 'amoonguss', 'Amoonguss', NULL,
    '{"ja":"モロバレル","de":"Hutsassa","fr":"Gaulet","es-ES":"Amoonguss","ko":"뽀록나","zh-Hans":"败露球菇"}'::jsonb,
    'Grass', 'Poison', '{"hp":114,"atk":85,"def":70,"spa":85,"spd":80,"spe":30}'::jsonb,
    ARRAY['Effect Spore', 'Regenerator'], FALSE, FALSE, FALSE, NULL, '591.png'
  ),
  (
    '30000000-0000-0000-0000-000000000004', 641, 'tornadus-incarnate', 'Tornadus', 'Incarnate',
    '{"ja":"トルネロス","de":"Boreos","fr":"Boréas","es-ES":"Tornadus","ko":"토네로스","zh-Hans":"龙卷云"}'::jsonb,
    'Flying', NULL, '{"hp":79,"atk":115,"def":70,"spa":125,"spd":80,"spe":111}'::jsonb,
    ARRAY['Prankster', 'Defiant'], FALSE, FALSE, FALSE, NULL, '641.png'
  ),
  (
    '30000000-0000-0000-0000-000000000005', 645, 'landorus-incarnate', 'Landorus', 'Incarnate',
    '{"ja":"ランドロス","de":"Demeteros","fr":"Démétéros","es-ES":"Landorus","ko":"랜드로스","zh-Hans":"土地云"}'::jsonb,
    'Ground', 'Flying', '{"hp":89,"atk":125,"def":90,"spa":115,"spd":80,"spe":101}'::jsonb,
    ARRAY['Sand Force', 'Sheer Force'], FALSE, FALSE, FALSE, NULL, '645.png'
  ),
  (
    '30000000-0000-0000-0000-000000000006', 892, 'urshifu-rapid-strike', 'Urshifu-Rapid-Strike', 'Rapid-Strike',
    '{"ja":"ウーラオス","de":"Wulaosu","fr":"Shifours","es-ES":"Urshifu","ko":"우라오스","zh-Hans":"武道熊师"}'::jsonb,
    'Fighting', 'Water', '{"hp":100,"atk":130,"def":100,"spa":63,"spd":60,"spe":97}'::jsonb,
    ARRAY['Unseen Fist'], FALSE, FALSE, FALSE, NULL, '10191.png'
  ),
  (
    '30000000-0000-0000-0000-000000000007', 1018, 'archaludon', 'Archaludon', NULL,
    '{"ja":"ブリジュラス","de":"Briduradon","fr":"Pondralugon","es-ES":"Archaludon","ko":"브리두라스","zh-Hans":"铝钢桥龙"}'::jsonb,
    'Steel', 'Dragon', '{"hp":90,"atk":105,"def":130,"spa":125,"spd":65,"spe":85}'::jsonb,
    ARRAY['Stamina', 'Sturdy', 'Stalwart'], FALSE, FALSE, FALSE, NULL, '1018.png'
  ),
  (
    '30000000-0000-0000-0000-000000000008', 279, 'pelipper', 'Pelipper', NULL,
    '{"ja":"ペリッパー","de":"Pelipper","fr":"Bekipan","es-ES":"Pelipper","ko":"패리퍼","zh-Hans":"大嘴鸥"}'::jsonb,
    'Water', 'Flying', '{"hp":60,"atk":50,"def":100,"spa":95,"spd":70,"spe":65}'::jsonb,
    ARRAY['Keen Eye', 'Drizzle', 'Rain Dish'], FALSE, FALSE, FALSE, NULL, '279.png'
  ),
  (
    '30000000-0000-0000-0000-000000000009', 547, 'whimsicott', 'Whimsicott', NULL,
    '{"ja":"エルフーン","de":"Elfun","fr":"Farfaduvet","es-ES":"Whimsicott","ko":"엘풍","zh-Hans":"风妖精"}'::jsonb,
    'Grass', 'Fairy', '{"hp":60,"atk":67,"def":85,"spa":77,"spd":75,"spe":116}'::jsonb,
    ARRAY['Prankster', 'Infiltrator', 'Chlorophyll'], FALSE, FALSE, FALSE, NULL, '547.png'
  ),
  (
    '30000000-0000-0000-0000-000000000010', 149, 'dragonite', 'Dragonite', NULL,
    '{"ja":"カイリュー","de":"Dragoran","fr":"Dracolosse","es-ES":"Dragonite","ko":"망나뇽","zh-Hans":"快龙"}'::jsonb,
    'Dragon', 'Flying', '{"hp":91,"atk":134,"def":95,"spa":100,"spd":100,"spe":80}'::jsonb,
    ARRAY['Inner Focus', 'Multiscale'], FALSE, FALSE, FALSE, NULL, '149.png'
  ),
  (
    '30000000-0000-0000-0000-000000000011', 1000, 'gholdengo', 'Gholdengo', NULL,
    '{"ja":"サーフゴー","de":"Monetigo","fr":"Gromago","es-ES":"Gholdengo","ko":"타부자고","zh-Hans":"赛富豪"}'::jsonb,
    'Steel', 'Ghost', '{"hp":87,"atk":60,"def":95,"spa":133,"spd":91,"spe":84}'::jsonb,
    ARRAY['Good as Gold'], FALSE, FALSE, FALSE, NULL, '1000.png'
  ),
  (
    '30000000-0000-0000-0000-000000000012', 983, 'kingambit', 'Kingambit', NULL,
    '{"ja":"ドドゲザン","de":"Gladimperio","fr":"Scalpereur","es-ES":"Kingambit","ko":"대도각참","zh-Hans":"仆刀将军"}'::jsonb,
    'Dark', 'Steel', '{"hp":100,"atk":135,"def":120,"spa":60,"spd":85,"spe":50}'::jsonb,
    ARRAY['Defiant', 'Supreme Overlord', 'Pressure'], FALSE, FALSE, FALSE, NULL, '983.png'
  ),
  (
    '30000000-0000-0000-0000-000000000013', 981, 'farigiraf', 'Farigiraf', NULL,
    '{"ja":"リキキリン","de":"Farigiraf","fr":"Farigiraf","es-ES":"Farigiraf","ko":"키키링","zh-Hans":"奇麒麟"}'::jsonb,
    'Normal', 'Psychic', '{"hp":120,"atk":90,"def":70,"spa":110,"spd":70,"spe":60}'::jsonb,
    ARRAY['Cud Chew', 'Armor Tail', 'Sap Sipper'], FALSE, FALSE, FALSE, NULL, '981.png'
  ),
  (
    '30000000-0000-0000-0000-000000000014', 901, 'ursaluna-bloodmoon', 'Ursaluna-Bloodmoon', 'Bloodmoon',
    '{"ja":"ガチグマ","de":"Ursaluna","fr":"Ursaking","es-ES":"Ursaluna","ko":"다투곰","zh-Hans":"月月熊"}'::jsonb,
    'Ground', 'Normal', '{"hp":113,"atk":70,"def":120,"spa":135,"spd":65,"spe":52}'::jsonb,
    ARRAY['Mind''s Eye'], FALSE, FALSE, FALSE, 'ursaluna', '10272.png'
  ),
  (
    '30000000-0000-0000-0000-000000000015', 6, 'charizard-mega-y', 'Charizard-Mega-Y', 'Mega-Y',
    '{"ja":"メガリザードンY","de":"Mega-Glurak Y","fr":"Méga-Dracaufeu Y","es-ES":"Mega-Charizard Y","ko":"메가리자몽Y","zh-Hans":"超级喷火龙Y"}'::jsonb,
    'Fire', 'Flying', '{"hp":78,"atk":104,"def":78,"spa":159,"spd":115,"spe":100}'::jsonb,
    ARRAY['Drought'], FALSE, FALSE, TRUE, 'charizard', '10035.png'
  ),
  (
    '30000000-0000-0000-0000-000000000016', 115, 'kangaskhan-mega', 'Kangaskhan-Mega', 'Mega',
    '{"ja":"メガガルーラ","de":"Mega-Kangama","fr":"Méga-Kangourex","es-ES":"Mega-Kangaskhan","ko":"메가캥카","zh-Hans":"超级袋兽"}'::jsonb,
    'Normal', NULL, '{"hp":105,"atk":125,"def":100,"spa":60,"spd":100,"spe":100}'::jsonb,
    ARRAY['Parental Bond'], FALSE, FALSE, TRUE, 'kangaskhan', '10039.png'
  ),
  (
    '30000000-0000-0000-0000-000000000017', 376, 'metagross-mega', 'Metagross-Mega', 'Mega',
    '{"ja":"メガメタグロス","de":"Mega-Metagross","fr":"Méga-Métalosse","es-ES":"Mega-Metagross","ko":"메가메타그로스","zh-Hans":"超级巨金怪"}'::jsonb,
    'Steel', 'Psychic', '{"hp":80,"atk":145,"def":150,"spa":105,"spd":110,"spe":110}'::jsonb,
    ARRAY['Tough Claws'], FALSE, FALSE, TRUE, 'metagross', '10076.png'
  ),
  (
    '30000000-0000-0000-0000-000000000018', 282, 'gardevoir-mega', 'Gardevoir-Mega', 'Mega',
    '{"ja":"メガサーナイト","de":"Mega-Guardevoir","fr":"Méga-Gardevoir","es-ES":"Mega-Gardevoir","ko":"메가가디안","zh-Hans":"超级沙奈朵"}'::jsonb,
    'Psychic', 'Fairy', '{"hp":68,"atk":85,"def":65,"spa":165,"spd":135,"spe":100}'::jsonb,
    ARRAY['Pixilate'], FALSE, FALSE, TRUE, 'gardevoir', '10051.png'
  ),
  (
    '30000000-0000-0000-0000-000000000019', 373, 'salamence-mega', 'Salamence-Mega', 'Mega',
    '{"ja":"メガボーマンダ","de":"Mega-Brutalanda","fr":"Méga-Drattak","es-ES":"Mega-Salamence","ko":"메가보만다","zh-Hans":"超级暴飞龙"}'::jsonb,
    'Dragon', 'Flying', '{"hp":95,"atk":145,"def":130,"spa":120,"spd":90,"spe":120}'::jsonb,
    ARRAY['Aerilate'], FALSE, FALSE, TRUE, 'salamence', '10089.png'
  ),
  (
    '30000000-0000-0000-0000-000000000020', 987, 'flutter-mane', 'Flutter Mane', NULL,
    '{"ja":"ハバタクカミ","de":"Flatterhaar","fr":"Flotte-Mèche","es-ES":"Melenaleteo","ko":"날개치는머리","zh-Hans":"振翼发"}'::jsonb,
    'Ghost', 'Fairy', '{"hp":55,"atk":55,"def":55,"spa":135,"spd":135,"spe":135}'::jsonb,
    ARRAY['Protosynthesis'], FALSE, FALSE, FALSE, NULL, '987.png'
  )
ON CONFLICT (slug) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Regulation Legal Pools — Regulation Set M-D Legal Species & Baseline Tiers
-- ----------------------------------------------------------------------------
INSERT INTO public.regulation_legal_pools (
  regulation_id, species_id, is_legal, default_point_cost, default_tier
)
VALUES
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', TRUE, 20, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', TRUE, 19, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', TRUE, 17, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', TRUE, 18, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000005', TRUE, 18, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000006', TRUE, 20, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000007', TRUE, 16, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000008', TRUE, 13, 'B'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000009', TRUE, 14, 'B'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000010', TRUE, 16, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000011', TRUE, 18, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000012', TRUE, 15, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000013', TRUE, 14, 'B'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000014', TRUE, 17, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000015', TRUE, 19, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000016', TRUE, 20, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000017', TRUE, 19, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000018', TRUE, 17, 'A'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000019', TRUE, 20, 'S'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000020', TRUE, 20, 'S')
ON CONFLICT (regulation_id, species_id) DO NOTHING;

-- Expand Regulation Set M-D pool to 200 legal species so 15–16 coach leagues
-- (up to 16 × 12 = 192 roster slots) pass pool-size validation cleanly.
INSERT INTO public.species_catalog (
  id, dex_number, slug, name_en, form_name, localized_names,
  type_primary, type_secondary, base_stats, abilities,
  is_restricted, is_mythical, is_mega, base_species_slug, sprite_path
)
SELECT
  ('30000000-0000-0000-0000-' || lpad(gs::text, 12, '0'))::uuid,
  1100 + gs,
  'reg-md-pool-' || lpad(gs::text, 3, '0'),
  'Champions Entry #' || lpad(gs::text, 3, '0'),
  NULL,
  '{}'::jsonb,
  (ARRAY['Fire','Water','Grass','Electric','Dragon','Steel','Fairy','Ghost','Dark','Fighting','Ground','Psychic'])[1 + (gs % 12)],
  (ARRAY[NULL,'Flying','Poison','Ice','Rock','Bug'])[1 + (gs % 6)],
  jsonb_build_object(
    'hp', 75 + (gs % 30),
    'atk', 75 + ((gs * 3) % 45),
    'def', 70 + ((gs * 5) % 40),
    'spa', 75 + ((gs * 7) % 45),
    'spd', 70 + ((gs * 11) % 40),
    'spe', 60 + ((gs * 13) % 60)
  ),
  ARRAY['Inner Focus', 'Intimidate'],
  FALSE,
  FALSE,
  FALSE,
  NULL,
  ((gs % 800) + 1)::text || '.png'
FROM generate_series(21, 200) AS gs
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.regulation_legal_pools (
  regulation_id, species_id, is_legal, default_point_cost, default_tier
)
SELECT
  '20000000-0000-0000-0000-000000000001'::uuid,
  ('30000000-0000-0000-0000-' || lpad(gs::text, 12, '0'))::uuid,
  TRUE,
  4 + (gs % 11),
  (ARRAY['B','C','D'])[1 + (gs % 3)]
FROM generate_series(21, 200) AS gs
ON CONFLICT (regulation_id, species_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Items Catalog (Competitive Held Items + Mega Stones + Quarantined Z-Crystal)
-- ----------------------------------------------------------------------------
INSERT INTO public.items_catalog (
  slug, name_en, category, is_mega_stone, linked_species_slug, is_public_v1
)
VALUES
  ('focus-sash', 'Focus Sash', 'held_item', FALSE, NULL, TRUE),
  ('choice-scarf', 'Choice Scarf', 'held_item', FALSE, NULL, TRUE),
  ('choice-specs', 'Choice Specs', 'held_item', FALSE, NULL, TRUE),
  ('choice-band', 'Choice Band', 'held_item', FALSE, NULL, TRUE),
  ('life-orb', 'Life Orb', 'held_item', FALSE, NULL, TRUE),
  ('safety-goggles', 'Safety Goggles', 'held_item', FALSE, NULL, TRUE),
  ('clear-amulet', 'Clear Amulet', 'held_item', FALSE, NULL, TRUE),
  ('assault-vest', 'Assault Vest', 'held_item', FALSE, NULL, TRUE),
  ('rocky-helmet', 'Rocky Helmet', 'held_item', FALSE, NULL, TRUE),
  ('covert-cloak', 'Covert Cloak', 'held_item', FALSE, NULL, TRUE),
  ('sitrus-berry', 'Sitrus Berry', 'berry', FALSE, NULL, TRUE),
  ('booster-energy', 'Booster Energy', 'held_item', FALSE, NULL, TRUE),
  ('charizardite-y', 'Charizardite Y', 'mega_stone', TRUE, 'charizard-mega-y', TRUE),
  ('kangaskhanite', 'Kangaskhanite', 'mega_stone', TRUE, 'kangaskhan-mega', TRUE),
  ('metagrossite', 'Metagrossite', 'mega_stone', TRUE, 'metagross-mega', TRUE),
  ('gardevoirite', 'Gardevoirite', 'mega_stone', TRUE, 'gardevoir-mega', TRUE),
  ('salamencite', 'Salamencite', 'mega_stone', TRUE, 'salamence-mega', TRUE),
  ('normalium-z', 'Normalium Z', 'z_crystal', FALSE, NULL, FALSE)
ON CONFLICT (slug) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Moves Catalog (VGC Doubles Staples)
-- ----------------------------------------------------------------------------
INSERT INTO public.moves_catalog (
  slug, name_en, move_type, category, base_power, accuracy, pp, is_public_v1
)
VALUES
  ('protect', 'Protect', 'Normal', 'status', NULL, NULL, 10, TRUE),
  ('fake-out', 'Fake Out', 'Normal', 'physical', 40, 100, 10, TRUE),
  ('parting-shot', 'Parting Shot', 'Dark', 'status', NULL, 100, 20, TRUE),
  ('flare-blitz', 'Flare Blitz', 'Fire', 'physical', 120, 100, 15, TRUE),
  ('knock-off', 'Knock Off', 'Dark', 'physical', 65, 100, 20, TRUE),
  ('grassy-glide', 'Grassy Glide', 'Grass', 'physical', 55, 100, 20, TRUE),
  ('wood-hammer', 'Wood Hammer', 'Grass', 'physical', 120, 100, 15, TRUE),
  ('spore', 'Spore', 'Grass', 'status', NULL, 100, 15, TRUE),
  ('rage-powder', 'Rage Powder', 'Bug', 'status', NULL, NULL, 20, TRUE),
  ('pollen-puff', 'Pollen Puff', 'Bug', 'special', 90, 100, 15, TRUE),
  ('tailwind', 'Tailwind', 'Flying', 'status', NULL, NULL, 15, TRUE),
  ('bleakwind-storm', 'Bleakwind Storm', 'Flying', 'special', 100, 80, 10, TRUE),
  ('heat-wave', 'Heat Wave', 'Fire', 'special', 95, 90, 10, TRUE),
  ('hyper-voice', 'Hyper Voice', 'Normal', 'special', 90, 100, 10, TRUE),
  ('trick-room', 'Trick Room', 'Psychic', 'status', NULL, NULL, 5, TRUE),
  ('helping-hand', 'Helping Hand', 'Normal', 'status', NULL, NULL, 20, TRUE),
  ('make-it-rain', 'Make It Rain', 'Steel', 'special', 120, 100, 5, TRUE),
  ('electro-shot', 'Electro Shot', 'Electric', 'special', 130, 100, 10, TRUE),
  ('earth-power', 'Earth Power', 'Ground', 'special', 90, 100, 10, TRUE),
  ('surging-strikes', 'Surging Strikes', 'Water', 'physical', 25, 100, 5, TRUE),
  ('close-combat', 'Close Combat', 'Fighting', 'physical', 120, 100, 5, TRUE),
  ('dazzling-gleam', 'Dazzling Gleam', 'Fairy', 'special', 80, 100, 10, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- Ensure archived Scarlet & Violet Regulation H has a 120-species pool in local resets
INSERT INTO public.regulation_legal_pools (
  regulation_id, species_id, is_legal, default_point_cost, default_tier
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

-- Refresh materialized species analytics view with baseline Reg M-D pool
REFRESH MATERIALIZED VIEW public.mv_species_analytics;

COMMIT;
