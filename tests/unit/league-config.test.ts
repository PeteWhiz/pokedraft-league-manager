import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIEBREAKER_CASCADE,
  QUARANTINED_LEGACY_GIMMICKS,
  computeRulesetHash,
  createDefaultLeagueConfig,
  leagueRulesetConfigSchema,
  normalizeAndClampLeagueAccent,
  serializeCanonicalJson,
  sha256Hex,
  summarizeLeagueToggles,
  validatePoolMath,
} from "@/lib/governance/league-config";

describe("Milestone A3: League Ruleset Config, Pool Math & SHA-256 Determinism", () => {
  it("provides deterministic defaults covering all 28+ league toggles", () => {
    const cfg = createDefaultLeagueConfig();

    expect(cfg.schema_version).toBe("pdlm.ruleset.v1");
    // Step 1: Format & Mechanics
    expect(cfg.format.regulation_code).toBe("champions_reg_md");
    expect(cfg.format.enforce_active_date_window).toBe(true);
    expect(cfg.format.level_50_auto_adjust).toBe(true);
    expect(cfg.format.species_clause).toBe(true);
    expect(cfg.format.item_clause).toBe(true);
    expect(cfg.format.enabled_gimmick_slugs).toEqual(["mega_evolution"]);

    // Step 2: Conferences & Divisions
    expect(cfg.structure.conference_count).toBe(1);
    expect(cfg.structure.division_count).toBe(2);
    expect(cfg.structure.inter_conference_weight).toBe(0.25);
    expect(cfg.structure.division_winner_seeding_priority).toBe(true);

    // Step 3: Draft Economy & Roster Size
    expect(cfg.economy.economy_mode).toBe("point_budget");
    expect(cfg.economy.point_budget_cap).toBe(100);
    expect(cfg.economy.min_roster_size).toBe(8);
    expect(cfg.economy.max_roster_size).toBe(10);
    expect(cfg.economy.active_gameday_squad_size).toBe(6);
    expect(cfg.economy.captain_slot_cap).toBe(1);

    // Step 4: Draft Order & Clocks
    expect(cfg.draft.planned_coach_count).toBe(8);
    expect(cfg.draft.draft_order_type).toBe("snake");
    expect(cfg.draft.live_pick_clock_seconds).toBe(90);
    expect(cfg.draft.async_pick_window_hours).toBe(8);
    expect(cfg.draft.chess_bank_timer_seconds).toBe(0);
    expect(cfg.draft.timeout_fallback_behavior).toBe("auto_queue_then_bpa");
    expect(cfg.draft.odd_coach_bye_handling).toBe("rotate_bye_round");

    // Step 5: Season Schedule Topology
    expect(cfg.schedule.schedule_format).toBe("single_round_robin");
    expect(cfg.schedule.regular_season_rounds).toBe(7);
    expect(cfg.schedule.match_format).toBe("bo3");
    expect(cfg.schedule.playoff_qualifier_count).toBe(4);
    expect(cfg.schedule.play_in_bracket_enabled).toBe(false);

    // Step 6: Scoring & Tiebreakers
    expect(cfg.scoring.scoring_model).toBe("weighted_bo3");
    expect(cfg.scoring.tiebreaker_cascade).toEqual([...DEFAULT_TIEBREAKER_CASCADE]);
    expect(cfg.scoring.three_way_h2h_mini_league).toBe(true);
    expect(cfg.scoring.swiss_owp_exclude_byes).toBe(true);
    expect(cfg.scoring.indirect_ko_attribution).toBe(false);

    // Step 7: Roster Governance & Waivers
    expect(cfg.governance.waiver_system).toBe("fab");
    expect(cfg.governance.fab_budget).toBe(100);
    expect(cfg.governance.trade_deadline_round).toBe(5);
    expect(cfg.governance.mid_season_drop_add_limit).toBe(3);
    expect(cfg.governance.is_playing_commissioner).toBe(true);

    const summary = summarizeLeagueToggles(cfg);
    expect(summary.length).toBeGreaterThanOrEqual(18);
    for (const item of summary) {
      expect(item.value).not.toMatch(/^[a-z0-9]+_[a-z0-9_]+$/);
    }
  });

  it("quarantines legacy battle gimmicks (Terastallization, Dynamax, Z-Moves)", () => {
    for (const legacySlug of QUARANTINED_LEGACY_GIMMICKS) {
      const cfg = createDefaultLeagueConfig();
      cfg.format.enabled_gimmick_slugs = [legacySlug];
      const parsed = leagueRulesetConfigSchema.safeParse(cfg);
      expect(parsed.success).toBe(false);
    }
  });

  it("rejects invalid cross-field structural constraints", () => {
    // division_count < conference_count
    const badDivisions = createDefaultLeagueConfig();
    badDivisions.structure.conference_count = 3;
    badDivisions.structure.division_count = 2;
    expect(leagueRulesetConfigSchema.safeParse(badDivisions).success).toBe(false);

    // max_roster_size < min_roster_size
    const badRoster = createDefaultLeagueConfig();
    badRoster.economy.min_roster_size = 10;
    badRoster.economy.max_roster_size = 8;
    expect(leagueRulesetConfigSchema.safeParse(badRoster).success).toBe(false);

    // playoff_qualifier_count > planned_coach_count
    const badPlayoffs = createDefaultLeagueConfig();
    badPlayoffs.draft.planned_coach_count = 4;
    badPlayoffs.schedule.playoff_qualifier_count = 8;
    expect(leagueRulesetConfigSchema.safeParse(badPlayoffs).success).toBe(false);

    // trade_deadline_round > regular_season_rounds
    const badDeadline = createDefaultLeagueConfig();
    badDeadline.schedule.regular_season_rounds = 5;
    badDeadline.governance.trade_deadline_round = 7;
    expect(leagueRulesetConfigSchema.safeParse(badDeadline).success).toBe(false);

    // duplicate tiebreaker keys
    const dupTiebreakers = createDefaultLeagueConfig();
    dupTiebreakers.scoring.tiebreaker_cascade = ["game_diff", "game_diff"];
    expect(leagueRulesetConfigSchema.safeParse(dupTiebreakers).success).toBe(false);
  });

  it("validates pool-size math (coaches * max_roster_size <= legal_species_count)", () => {
    const pass15x10 = validatePoolMath(15, 10, 200);
    expect(pass15x10.valid).toBe(true);
    expect(pass15x10.requiredSpecies).toBe(150);
    expect(pass15x10.margin).toBe(50);

    const exactBoundary = validatePoolMath(15, 12, 180);
    expect(exactBoundary.valid).toBe(true);
    expect(exactBoundary.margin).toBe(0);

    const failUnderflow = validatePoolMath(15, 10, 120);
    expect(failUnderflow.valid).toBe(false);
    expect(failUnderflow.error).toContain("Pool underflow");
  });

  it("produces canonical JSON and identical SHA-256 digests regardless of object key order", () => {
    const cfgA = createDefaultLeagueConfig();
    const cfgB = {
      governance: {
        is_playing_commissioner: cfgA.governance.is_playing_commissioner,
        mid_season_drop_add_limit: cfgA.governance.mid_season_drop_add_limit,
        trade_deadline_round: cfgA.governance.trade_deadline_round,
        fab_budget: cfgA.governance.fab_budget,
        waiver_system: cfgA.governance.waiver_system,
      },
      scoring: {
        indirect_ko_attribution: cfgA.scoring.indirect_ko_attribution,
        swiss_owp_exclude_byes: cfgA.scoring.swiss_owp_exclude_byes,
        three_way_h2h_mini_league: cfgA.scoring.three_way_h2h_mini_league,
        tiebreaker_cascade: [...cfgA.scoring.tiebreaker_cascade],
        scoring_model: cfgA.scoring.scoring_model,
      },
      schedule: { ...cfgA.schedule },
      draft: { ...cfgA.draft },
      economy: { ...cfgA.economy },
      structure: { ...cfgA.structure },
      format: { ...cfgA.format },
      schema_version: cfgA.schema_version,
    };

    const canonicalA = serializeCanonicalJson(cfgA);
    const canonicalB = serializeCanonicalJson(cfgB);
    expect(canonicalA).toBe(canonicalB);

    const hashA = computeRulesetHash(cfgA);
    const hashB = sha256Hex(canonicalB);
    const nodeHash = createHash("sha256").update(canonicalA, "utf8").digest("hex");

    expect(hashA).toHaveLength(64);
    expect(hashA).toBe(hashB);
    expect(hashA).toBe(nodeHash);

    // Changing array order in tiebreaker_cascade MUST change the SHA-256 hash
    const cfgReorderedArray = createDefaultLeagueConfig();
    cfgReorderedArray.scoring.tiebreaker_cascade = [
      "h2h",
      "game_diff",
      "swiss_owp",
      "swiss_oowp",
      "ko_diff",
      "play_in",
    ];
    expect(computeRulesetHash(cfgReorderedArray)).not.toBe(hashA);
  });

  it("clamps league accent colors to >= 4.5:1 WCAG AA contrast", () => {
    const pair = normalizeAndClampLeagueAccent("#222222");
    expect(pair.darkContrast).toBeGreaterThanOrEqual(4.5);
    expect(pair.lightContrast).toBeGreaterThanOrEqual(4.5);
  });
});
