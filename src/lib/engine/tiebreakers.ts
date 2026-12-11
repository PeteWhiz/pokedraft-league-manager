/**
 * Pure Deterministic Standings & Cascading Tiebreaker Engine.
 * Supports:
 * - game_diff
 * - h2h (including 3-way circular H2H mini-league sub-tables)
 * - swiss_owp & swiss_oowp (strictly excluding Bye rounds from denominators)
 * - ko_diff (respecting Indirect KO toggle)
 * - play_in sudden-death deadlock detection
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import {
  computeMatchKoTotals,
  computeMatchPoints,
  type CompletedMatchRecord,
  type ScoringModel,
} from "./scoring-models";

export type TiebreakerKey =
  | "game_diff"
  | "h2h"
  | "swiss_owp"
  | "swiss_oowp"
  | "ko_diff"
  | "play_in";

export interface SeasonCoach {
  memberId: string;
  teamName: string;
  seed: number;
  conference?: string | null;
  division?: string | null;
}

export type ClinchBadge = "z" | "y" | "x" | "e" | null;

export interface StandingsRow {
  rank: number;
  memberId: string;
  teamName: string;
  seed: number;
  conference: string | null;
  division: string | null;
  matchesPlayed: number;
  nonByeMatchesPlayed: number;
  wins: number;
  losses: number;
  ties: number;
  byes: number;
  matchPoints: number;
  gamesWon: number;
  gamesLost: number;
  gameDiff: number;
  directKosFor: number;
  directKosAgainst: number;
  indirectKosFor: number;
  indirectKosAgainst: number;
  effectiveKoDiff: number;
  winPctExcludingByes: number;
  owp: number;
  oowp: number;
  h2hMiniLeagueScore: number | null;
  needsPlayIn: boolean;
  clinchBadge: ClinchBadge;
  tiebreakerLog: string[];
}

export interface StandingsResult {
  rows: StandingsRow[];
  playInGroups: string[][];
}

interface MutableCoachStats extends StandingsRow {
  nonByeWins: number;
  nonByeTies: number;
  opponents: string[];
}

function roundMetric(val: number): number {
  return Math.round(val * 1_000_000) / 1_000_000;
}

function computeMiniLeagueMetrics(
  groupIds: readonly string[],
  matches: readonly CompletedMatchRecord[],
  scoringModel: ScoringModel,
  includeIndirectKos: boolean
): Map<string, { points: number; gameDiff: number; koDiff: number; matchesCount: number }> {
  const idSet = new Set(groupIds);
  const metrics = new Map<
    string,
    { points: number; gameDiff: number; koDiff: number; matchesCount: number }
  >();
  for (const id of groupIds) {
    metrics.set(id, { points: 0, gameDiff: 0, koDiff: 0, matchesCount: 0 });
  }

  for (const m of matches) {
    if (
      m.isBye ||
      m.status === "bye" ||
      !m.coachBMemberId ||
      !idSet.has(m.coachAMemberId) ||
      !idSet.has(m.coachBMemberId)
    ) {
      continue;
    }

    const ko = computeMatchKoTotals(m, includeIndirectKos);
    const recA = metrics.get(m.coachAMemberId)!;
    const recB = metrics.get(m.coachBMemberId)!;

    recA.matchesCount += 1;
    recB.matchesCount += 1;

    if (
      m.status === "double_game_loss" ||
      m.forfeitType === "double_game_loss"
    ) {
      continue;
    }

    const aWon = m.winnerMemberId === m.coachAMemberId;
    const bWon = m.winnerMemberId === m.coachBMemberId;
    const isTie = m.winnerMemberId === null;

    recA.points += computeMatchPoints(
      scoringModel,
      aWon ? "win" : isTie ? "tie" : "loss",
      ko.coachAGamesWonCapped,
      ko.coachBGamesWonCapped
    );
    recB.points += computeMatchPoints(
      scoringModel,
      bWon ? "win" : isTie ? "tie" : "loss",
      ko.coachBGamesWonCapped,
      ko.coachAGamesWonCapped
    );

    recA.gameDiff += ko.coachAGamesWonCapped - ko.coachBGamesWonCapped;
    recB.gameDiff += ko.coachBGamesWonCapped - ko.coachAGamesWonCapped;

    recA.koDiff += ko.coachAKoDiff;
    recB.koDiff += ko.coachBKoDiff;
  }

  return metrics;
}

function splitByDescendingScore(
  group: MutableCoachStats[],
  scoreFn: (row: MutableCoachStats) => number
): MutableCoachStats[][] {
  const buckets = new Map<number, MutableCoachStats[]>();
  for (const item of group) {
    const score = roundMetric(scoreFn(item));
    const arr = buckets.get(score) ?? [];
    arr.push(item);
    buckets.set(score, arr);
  }
  const sortedKeys = [...buckets.keys()].sort((a, b) => b - a);
  return sortedKeys.map((k) => buckets.get(k)!);
}

function resolveTiedCluster(
  cluster: MutableCoachStats[],
  cascade: readonly TiebreakerKey[],
  cascadeIndex: number,
  matches: readonly CompletedMatchRecord[],
  scoringModel: ScoringModel,
  threeWayH2hMiniLeague: boolean,
  indirectKoAttribution: boolean,
  playInGroups: string[][]
): MutableCoachStats[] {
  if (cluster.length <= 1) {
    return cluster;
  }

  if (cascadeIndex >= cascade.length) {
    return [...cluster].sort((a, b) => a.seed - b.seed);
  }

  const criterion = cascade[cascadeIndex];

  if (criterion === "play_in") {
    for (const row of cluster) {
      row.needsPlayIn = true;
      row.tiebreakerLog.push("Deadlocked — Play-In Sudden Death required");
    }
    playInGroups.push(cluster.map((c) => c.memberId));
    return [...cluster].sort((a, b) => a.seed - b.seed);
  }

  if (criterion === "h2h") {
    if (cluster.length > 2 && !threeWayH2hMiniLeague) {
      for (const row of cluster) {
        row.tiebreakerLog.push("3+ way H2H skipped (mini-league disabled)");
      }
      return resolveTiedCluster(
        cluster,
        cascade,
        cascadeIndex + 1,
        matches,
        scoringModel,
        threeWayH2hMiniLeague,
        indirectKoAttribution,
        playInGroups
      );
    }

    const groupIds = cluster.map((c) => c.memberId);
    const mini = computeMiniLeagueMetrics(
      groupIds,
      matches,
      scoringModel,
      indirectKoAttribution
    );

    for (const row of cluster) {
      const m = mini.get(row.memberId)!;
      row.h2hMiniLeagueScore = m.points;
    }

    // Sub-sort by mini-league points, then mini-league gameDiff (or points alone if circular)
    const buckets = splitByDescendingScore(cluster, (row) => {
      const m = mini.get(row.memberId)!;
      return m.points * 1000 + m.gameDiff;
    });

    if (buckets.length === 1) {
      for (const row of cluster) {
        row.tiebreakerLog.push(
          cluster.length >= 3
            ? "3-way circular H2H deadlocked; cascaded"
            : "H2H even; cascaded"
        );
      }
      return resolveTiedCluster(
        cluster,
        cascade,
        cascadeIndex + 1,
        matches,
        scoringModel,
        threeWayH2hMiniLeague,
        indirectKoAttribution,
        playInGroups
      );
    }

    const resolved: MutableCoachStats[] = [];
    for (const sub of buckets) {
      if (sub.length === 1) {
        sub[0].tiebreakerLog.push(
          cluster.length >= 3
            ? `Broken via H2H mini-league (${sub[0].h2hMiniLeagueScore} pts)`
            : `Broken via direct H2H`
        );
        resolved.push(sub[0]);
      } else {
        for (const r of sub) {
          r.tiebreakerLog.push(
            `Partially separated via H2H mini-league; remaining tie cascaded`
          );
        }
        resolved.push(
          ...resolveTiedCluster(
            sub,
            cascade,
            cascadeIndex + 1,
            matches,
            scoringModel,
            threeWayH2hMiniLeague,
            indirectKoAttribution,
            playInGroups
          )
        );
      }
    }
    return resolved;
  }

  const metricAccessor = (row: MutableCoachStats): number => {
    switch (criterion) {
      case "game_diff":
        return row.gameDiff;
      case "swiss_owp":
        return row.owp;
      case "swiss_oowp":
        return row.oowp;
      case "ko_diff":
        return row.effectiveKoDiff;
      default:
        return 0;
    }
  };

  const labelMap: Record<Exclude<TiebreakerKey, "h2h" | "play_in">, string> = {
    game_diff: "Game Diff",
    swiss_owp: "Swiss OWP",
    swiss_oowp: "Swiss OOWP",
    ko_diff: "KO Diff",
  };

  const buckets = splitByDescendingScore(cluster, metricAccessor);

  if (buckets.length === 1) {
    return resolveTiedCluster(
      cluster,
      cascade,
      cascadeIndex + 1,
      matches,
      scoringModel,
      threeWayH2hMiniLeague,
      indirectKoAttribution,
      playInGroups
    );
  }

  const result: MutableCoachStats[] = [];
  for (const sub of buckets) {
    const val = roundMetric(metricAccessor(sub[0]));
    if (sub.length === 1) {
      sub[0].tiebreakerLog.push(
        `Broken via ${labelMap[criterion]} (${val})`
      );
      result.push(sub[0]);
    } else {
      for (const r of sub) {
        r.tiebreakerLog.push(
          `Tied on ${labelMap[criterion]} (${val}); cascaded`
        );
      }
      result.push(
        ...resolveTiedCluster(
          sub,
          cascade,
          cascadeIndex + 1,
          matches,
          scoringModel,
          threeWayH2hMiniLeague,
          indirectKoAttribution,
          playInGroups
        )
      );
    }
  }
  return result;
}

/**
 * Computes clinch/elimination badges (`z`, `y`, `x`, `e`) deterministically.
 */
export function computeClinchBadges(params: {
  standings: readonly StandingsRow[];
  remainingRounds: number;
  qualifierCount: number;
  byeCount?: number;
  maxPointsPerWin: number;
}): Map<string, ClinchBadge> {
  const {
    standings,
    remainingRounds,
    qualifierCount,
    byeCount = 0,
    maxPointsPerWin,
  } = params;
  const badges = new Map<string, ClinchBadge>();
  if (standings.length === 0) return badges;

  const maxAdditionalPoints = Math.max(0, remainingRounds) * maxPointsPerWin;

  // Division leaders check
  const topInDivision = new Map<string, StandingsRow>();
  for (const row of standings) {
    if (!row.division) continue;
    const prev = topInDivision.get(row.division);
    if (!prev || row.matchPoints > prev.matchPoints) {
      topInDivision.set(row.division, row);
    }
  }

  for (let i = 0; i < standings.length; i += 1) {
    const coach = standings[i];
    const minPossiblePoints = coach.matchPoints;

    // Count how many OTHER coaches could possibly pass coach.matchPoints
    const othersAbleToBeatCoach = standings.filter(
      (other) =>
        other.memberId !== coach.memberId &&
        other.matchPoints + maxAdditionalPoints >= minPossiblePoints
    ).length;

    // Count how many OTHER coaches already strictly exceed coach's max possible points
    const maxCoachPoints = coach.matchPoints + maxAdditionalPoints;
    const strictlyAheadNoMatterWhat = standings.filter(
      (other) =>
        other.memberId !== coach.memberId &&
        other.matchPoints > maxCoachPoints
    ).length;

    if (strictlyAheadNoMatterWhat >= qualifierCount) {
      badges.set(coach.memberId, "e");
      continue;
    }

    if (byeCount > 0 && othersAbleToBeatCoach < byeCount) {
      badges.set(coach.memberId, "z");
      continue;
    }

    if (
      coach.division &&
      topInDivision.get(coach.division)?.memberId === coach.memberId
    ) {
      const divChallenger = standings.some(
        (other) =>
          other.division === coach.division &&
          other.memberId !== coach.memberId &&
          other.matchPoints + maxAdditionalPoints >= minPossiblePoints
      );
      if (!divChallenger && remainingRounds >= 0) {
        badges.set(coach.memberId, "y");
        continue;
      }
    }

    if (othersAbleToBeatCoach < qualifierCount) {
      badges.set(coach.memberId, "x");
      continue;
    }

    badges.set(coach.memberId, null);
  }

  return badges;
}

/**
 * Full Cascading Standings & Tiebreaker Engine.
 */
export function computeStandings(params: {
  coaches: readonly SeasonCoach[];
  matches: readonly CompletedMatchRecord[];
  scoringModel: ScoringModel;
  tiebreakerCascade: readonly TiebreakerKey[];
  threeWayH2hMiniLeague: boolean;
  swissOwpExcludeByes: boolean;
  indirectKoAttribution: boolean;
  remainingRounds?: number;
  qualifierCount?: number;
  playoffByeCount?: number;
}): StandingsResult {
  const {
    coaches,
    matches,
    scoringModel,
    tiebreakerCascade,
    threeWayH2hMiniLeague,
    swissOwpExcludeByes,
    indirectKoAttribution,
    remainingRounds = 0,
    qualifierCount = Math.min(4, coaches.length),
    playoffByeCount = 0,
  } = params;

  const statsMap = new Map<string, MutableCoachStats>();
  for (const c of coaches) {
    statsMap.set(c.memberId, {
      rank: 0,
      memberId: c.memberId,
      teamName: c.teamName,
      seed: c.seed,
      conference: c.conference ?? null,
      division: c.division ?? null,
      matchesPlayed: 0,
      nonByeMatchesPlayed: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      byes: 0,
      matchPoints: 0,
      gamesWon: 0,
      gamesLost: 0,
      gameDiff: 0,
      directKosFor: 0,
      directKosAgainst: 0,
      indirectKosFor: 0,
      indirectKosAgainst: 0,
      effectiveKoDiff: 0,
      winPctExcludingByes: 0,
      owp: 0,
      oowp: 0,
      h2hMiniLeagueScore: null,
      needsPlayIn: false,
      clinchBadge: null,
      tiebreakerLog: [],
      nonByeWins: 0,
      nonByeTies: 0,
      opponents: [],
    });
  }

  for (const m of matches) {
    const rowA = statsMap.get(m.coachAMemberId);
    const rowB = m.coachBMemberId ? statsMap.get(m.coachBMemberId) : undefined;
    const ko = computeMatchKoTotals(m, indirectKoAttribution);

    if (m.isBye || m.status === "bye" || !m.coachBMemberId || !rowB) {
      if (rowA) {
        rowA.matchesPlayed += 1;
        rowA.byes += 1;
        rowA.wins += 1;
        rowA.matchPoints += computeMatchPoints(
          scoringModel,
          "bye",
          m.coachAGamesWon,
          0
        );
        if (!swissOwpExcludeByes) {
          rowA.nonByeMatchesPlayed += 1;
          rowA.nonByeWins += 1;
        }
      }
      continue;
    }

    if (!rowA) continue;

    rowA.matchesPlayed += 1;
    rowB.matchesPlayed += 1;
    rowA.nonByeMatchesPlayed += 1;
    rowB.nonByeMatchesPlayed += 1;

    rowA.opponents.push(rowB.memberId);
    rowB.opponents.push(rowA.memberId);

    rowA.gamesWon += ko.coachAGamesWonCapped;
    rowA.gamesLost += ko.coachBGamesWonCapped;
    rowA.gameDiff += ko.coachAGamesWonCapped - ko.coachBGamesWonCapped;

    rowB.gamesWon += ko.coachBGamesWonCapped;
    rowB.gamesLost += ko.coachAGamesWonCapped;
    rowB.gameDiff += ko.coachBGamesWonCapped - ko.coachAGamesWonCapped;

    rowA.directKosFor += ko.coachADirectKos;
    rowA.directKosAgainst += ko.coachBDirectKos;
    rowA.indirectKosFor += ko.coachAIndirectKos;
    rowA.indirectKosAgainst += ko.coachBIndirectKos;
    rowA.effectiveKoDiff += ko.coachAKoDiff;

    rowB.directKosFor += ko.coachBDirectKos;
    rowB.directKosAgainst += ko.coachADirectKos;
    rowB.indirectKosFor += ko.coachBIndirectKos;
    rowB.indirectKosAgainst += ko.coachAIndirectKos;
    rowB.effectiveKoDiff += ko.coachBKoDiff;

    if (
      m.status === "double_game_loss" ||
      m.forfeitType === "double_game_loss"
    ) {
      rowA.losses += 1;
      rowB.losses += 1;
      continue;
    }

    const aWon = m.winnerMemberId === rowA.memberId;
    const bWon = m.winnerMemberId === rowB.memberId;
    const isTie = m.winnerMemberId === null;

    if (aWon) {
      rowA.wins += 1;
      rowA.nonByeWins += 1;
      rowB.losses += 1;
      rowA.matchPoints += computeMatchPoints(
        scoringModel,
        "win",
        ko.coachAGamesWonCapped,
        ko.coachBGamesWonCapped
      );
      rowB.matchPoints += computeMatchPoints(
        scoringModel,
        "loss",
        ko.coachBGamesWonCapped,
        ko.coachAGamesWonCapped
      );
    } else if (bWon) {
      rowB.wins += 1;
      rowB.nonByeWins += 1;
      rowA.losses += 1;
      rowB.matchPoints += computeMatchPoints(
        scoringModel,
        "win",
        ko.coachBGamesWonCapped,
        ko.coachAGamesWonCapped
      );
      rowA.matchPoints += computeMatchPoints(
        scoringModel,
        "loss",
        ko.coachAGamesWonCapped,
        ko.coachBGamesWonCapped
      );
    } else if (isTie) {
      rowA.ties += 1;
      rowB.ties += 1;
      rowA.nonByeTies += 1;
      rowB.nonByeTies += 1;
      rowA.matchPoints += computeMatchPoints(
        scoringModel,
        "tie",
        ko.coachAGamesWonCapped,
        ko.coachBGamesWonCapped
      );
      rowB.matchPoints += computeMatchPoints(
        scoringModel,
        "tie",
        ko.coachBGamesWonCapped,
        ko.coachAGamesWonCapped
      );
    }
  }

  // Pass 1: Own Win Percentage (excluding Bye rounds when swissOwpExcludeByes is true)
  for (const row of statsMap.values()) {
    if (row.nonByeMatchesPlayed === 0) {
      row.winPctExcludingByes = 0;
    } else {
      const rawPct =
        (row.nonByeWins + row.nonByeTies * 0.5) / row.nonByeMatchesPlayed;
      // Standard Play! Pokémon minimum 0.25 floor for opponents who played >= 1 non-bye round
      row.winPctExcludingByes = roundMetric(Math.max(0.25, rawPct));
    }
  }

  // Pass 2: Opponents' Win Percentage (OWP) — only real opponents, Byes excluded
  for (const row of statsMap.values()) {
    const validOpponents = row.opponents
      .map((oppId) => statsMap.get(oppId))
      .filter(
        (opp): opp is MutableCoachStats =>
          opp !== undefined && opp.nonByeMatchesPlayed > 0
      );

    if (validOpponents.length === 0) {
      row.owp = 0;
    } else {
      const sum = validOpponents.reduce(
        (acc, opp) => acc + opp.winPctExcludingByes,
        0
      );
      row.owp = roundMetric(sum / validOpponents.length);
    }
  }

  // Pass 3: Opponents' Opponents' Win Percentage (OOWP)
  for (const row of statsMap.values()) {
    const validOpponents = row.opponents
      .map((oppId) => statsMap.get(oppId))
      .filter(
        (opp): opp is MutableCoachStats =>
          opp !== undefined && opp.opponents.length > 0
      );

    if (validOpponents.length === 0) {
      row.oowp = 0;
    } else {
      const sum = validOpponents.reduce((acc, opp) => acc + opp.owp, 0);
      row.oowp = roundMetric(sum / validOpponents.length);
    }
  }

  // Group by Match Points DESC and cascade through tiebreakers
  const allRows = [...statsMap.values()];
  const pointBuckets = splitByDescendingScore(
    allRows,
    (row) => row.matchPoints
  );

  const playInGroups: string[][] = [];
  const ordered: MutableCoachStats[] = [];

  for (const bucket of pointBuckets) {
    if (bucket.length === 1) {
      ordered.push(bucket[0]);
    } else {
      ordered.push(
        ...resolveTiedCluster(
          bucket,
          tiebreakerCascade,
          0,
          matches,
          scoringModel,
          threeWayH2hMiniLeague,
          indirectKoAttribution,
          playInGroups
        )
      );
    }
  }

  const finalRows: StandingsRow[] = ordered.map((r, idx) => ({
    rank: idx + 1,
    memberId: r.memberId,
    teamName: r.teamName,
    seed: r.seed,
    conference: r.conference,
    division: r.division,
    matchesPlayed: r.matchesPlayed,
    nonByeMatchesPlayed: r.nonByeMatchesPlayed,
    wins: r.wins,
    losses: r.losses,
    ties: r.ties,
    byes: r.byes,
    matchPoints: r.matchPoints,
    gamesWon: r.gamesWon,
    gamesLost: r.gamesLost,
    gameDiff: r.gameDiff,
    directKosFor: r.directKosFor,
    directKosAgainst: r.directKosAgainst,
    indirectKosFor: r.indirectKosFor,
    indirectKosAgainst: r.indirectKosAgainst,
    effectiveKoDiff: r.effectiveKoDiff,
    winPctExcludingByes: r.winPctExcludingByes,
    owp: r.owp,
    oowp: r.oowp,
    h2hMiniLeagueScore: r.h2hMiniLeagueScore,
    needsPlayIn: r.needsPlayIn,
    clinchBadge: null,
    tiebreakerLog: r.tiebreakerLog,
  }));

  const maxPointsPerWin = scoringModel === "standard_wl" ? 1 : 3;
  const badges = computeClinchBadges({
    standings: finalRows,
    remainingRounds,
    qualifierCount,
    byeCount: playoffByeCount,
    maxPointsPerWin,
  });

  for (const row of finalRows) {
    row.clinchBadge = badges.get(row.memberId) ?? null;
  }

  return {
    rows: finalRows,
    playInGroups,
  };
}

/**
 * Returns active competing coach member IDs strictly in reverse standings order
 * (worst record / lowest rank first) for Waiver Wire priority allocation.
 */
export function computeInverseStandingsWaiverOrder(
  standings: readonly StandingsRow[]
): string[] {
  return [...standings]
    .sort((a, b) => b.rank - a.rank)
    .map((row) => row.memberId);
}
