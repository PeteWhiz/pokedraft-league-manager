/**
 * Pure Deterministic Scoring Models, Direct/Indirect KO Totals,
 * and Anti-Skew Forfeit Capping Engine.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

export type ScoringModel =
  | "standard_wl"
  | "play_pokemon_3_1_0"
  | "weighted_bo3";

export const INDIRECT_KO_CAUSES = [
  "burn",
  "poison",
  "weather",
  "hazards",
  "recoil",
  "perish_song",
  "destiny_bond",
] as const;

export type IndirectKoCause = (typeof INDIRECT_KO_CAUSES)[number];

export interface IndirectKoPair {
  coachA: number;
  coachB: number;
}

export interface MatchGameRecord {
  gameNumber: number;
  winnerMemberId: string | null;
  coachAKos: number;
  coachBKos: number;
  coachAIndirectKos: number;
  coachBIndirectKos: number;
  indirectKoBreakdown?: Partial<Record<IndirectKoCause, IndirectKoPair>>;
}

export interface CompletedMatchRecord {
  matchId: string;
  roundNumber: number;
  coachAMemberId: string;
  coachBMemberId: string | null;
  isBye: boolean;
  bestOf: 1 | 3 | 5;
  status: "completed" | "forfeit" | "bye" | "double_game_loss";
  winnerMemberId: string | null;
  coachAGamesWon: number;
  coachBGamesWon: number;
  games: readonly MatchGameRecord[];
  forfeitType?: "anti_skew_forfeit" | "double_game_loss" | "standard_forfeit" | null;
}

export const ANTI_SKEW_FORFEIT_CAPS = {
  maxGameDiff: 1,
  maxKoDiff: 2,
} as const;

export type MatchOutcome = "win" | "loss" | "tie" | "bye" | "double_loss";

/**
 * Computes match points earned by a single coach for one match.
 */
export function computeMatchPoints(
  model: ScoringModel,
  outcome: MatchOutcome,
  gamesWon: number,
  gamesLost: number
): number {
  if (outcome === "double_loss") {
    return 0;
  }

  switch (model) {
    case "standard_wl": {
      if (outcome === "win" || outcome === "bye") return 1;
      if (outcome === "tie") return 0.5;
      return 0;
    }

    case "play_pokemon_3_1_0": {
      if (outcome === "win" || outcome === "bye") return 3;
      if (outcome === "tie") return 1;
      return 0;
    }

    case "weighted_bo3": {
      if (outcome === "bye") return 2;
      if (outcome === "tie") return 1;
      if (outcome === "win") {
        // 2-0 sweep (or undefeated win) -> 3 pts; 2-1 contested win -> 2 pts
        return gamesLost === 0 ? 3 : 2;
      }
      // Contesting loss (e.g., 1-2 in Bo3) earns 1 point; 0-2 sweep earns 0
      return gamesWon > 0 ? 1 : 0;
    }
  }
}

export interface MatchKoSummary {
  coachADirectKos: number;
  coachBDirectKos: number;
  coachAIndirectKos: number;
  coachBIndirectKos: number;
  coachAEffectiveKosFor: number;
  coachAEffectiveKosAgainst: number;
  coachAKoDiff: number;
  coachBKoDiff: number;
  coachAGamesWonCapped: number;
  coachBGamesWonCapped: number;
  antiSkewApplied: boolean;
}

function sumBreakdownSide(
  game: MatchGameRecord,
  side: "coachA" | "coachB"
): number {
  if (!game.indirectKoBreakdown) {
    return 0;
  }
  let total = 0;
  for (const cause of INDIRECT_KO_CAUSES) {
    const pair = game.indirectKoBreakdown[cause];
    if (pair) {
      total += Math.max(0, pair[side]);
    }
  }
  return total;
}

/**
 * Computes Direct + Indirect KO totals and applies Anti-Skew Forfeit capping
 * so inactive drops never inflate game or KO differentials.
 */
export function computeMatchKoTotals(
  match: CompletedMatchRecord,
  includeIndirectKos: boolean
): MatchKoSummary {
  if (match.isBye || match.status === "bye" || !match.coachBMemberId) {
    return {
      coachADirectKos: 0,
      coachBDirectKos: 0,
      coachAIndirectKos: 0,
      coachBIndirectKos: 0,
      coachAEffectiveKosFor: 0,
      coachAEffectiveKosAgainst: 0,
      coachAKoDiff: 0,
      coachBKoDiff: 0,
      coachAGamesWonCapped: match.coachAGamesWon,
      coachBGamesWonCapped: 0,
      antiSkewApplied: false,
    };
  }

  if (
    match.status === "double_game_loss" ||
    match.forfeitType === "double_game_loss"
  ) {
    return {
      coachADirectKos: 0,
      coachBDirectKos: 0,
      coachAIndirectKos: 0,
      coachBIndirectKos: 0,
      coachAEffectiveKosFor: 0,
      coachAEffectiveKosAgainst: 0,
      coachAKoDiff: 0,
      coachBKoDiff: 0,
      coachAGamesWonCapped: 0,
      coachBGamesWonCapped: 0,
      antiSkewApplied: true,
    };
  }

  // Anti-Skew Forfeit capping
  if (match.status === "forfeit" || match.forfeitType === "anti_skew_forfeit") {
    const aWon = match.winnerMemberId === match.coachAMemberId;
    const bWon = match.winnerMemberId === match.coachBMemberId;
    const rawDiff = aWon
      ? ANTI_SKEW_FORFEIT_CAPS.maxKoDiff
      : bWon
        ? -ANTI_SKEW_FORFEIT_CAPS.maxKoDiff
        : 0;
    const gamesA = aWon ? ANTI_SKEW_FORFEIT_CAPS.maxGameDiff : 0;
    const gamesB = bWon ? ANTI_SKEW_FORFEIT_CAPS.maxGameDiff : 0;

    return {
      coachADirectKos: aWon ? ANTI_SKEW_FORFEIT_CAPS.maxKoDiff : 0,
      coachBDirectKos: bWon ? ANTI_SKEW_FORFEIT_CAPS.maxKoDiff : 0,
      coachAIndirectKos: 0,
      coachBIndirectKos: 0,
      coachAEffectiveKosFor: aWon ? ANTI_SKEW_FORFEIT_CAPS.maxKoDiff : 0,
      coachAEffectiveKosAgainst: bWon ? ANTI_SKEW_FORFEIT_CAPS.maxKoDiff : 0,
      coachAKoDiff: rawDiff,
      coachBKoDiff: -rawDiff,
      coachAGamesWonCapped: gamesA,
      coachBGamesWonCapped: gamesB,
      antiSkewApplied: true,
    };
  }

  let coachADirectKos = 0;
  let coachBDirectKos = 0;
  let coachAIndirectKos = 0;
  let coachBIndirectKos = 0;

  for (const game of match.games) {
    coachADirectKos += Math.max(0, game.coachAKos);
    coachBDirectKos += Math.max(0, game.coachBKos);

    const indirectA =
      game.coachAIndirectKos > 0
        ? game.coachAIndirectKos
        : sumBreakdownSide(game, "coachA");
    const indirectB =
      game.coachBIndirectKos > 0
        ? game.coachBIndirectKos
        : sumBreakdownSide(game, "coachB");

    coachAIndirectKos += Math.max(0, indirectA);
    coachBIndirectKos += Math.max(0, indirectB);
  }

  const coachAEffectiveKosFor =
    coachADirectKos + (includeIndirectKos ? coachAIndirectKos : 0);
  const coachAEffectiveKosAgainst =
    coachBDirectKos + (includeIndirectKos ? coachBIndirectKos : 0);
  const coachAKoDiff = coachAEffectiveKosFor - coachAEffectiveKosAgainst;

  return {
    coachADirectKos,
    coachBDirectKos,
    coachAIndirectKos,
    coachBIndirectKos,
    coachAEffectiveKosFor,
    coachAEffectiveKosAgainst,
    coachAKoDiff,
    coachBKoDiff: -coachAKoDiff,
    coachAGamesWonCapped: match.coachAGamesWon,
    coachBGamesWonCapped: match.coachBGamesWon,
    antiSkewApplied: false,
  };
}
