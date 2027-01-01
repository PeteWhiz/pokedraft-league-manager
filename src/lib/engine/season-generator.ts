/**
 * Pure Deterministic Season Schedule & Playoff Bracket Generator.
 * Supports Round Robin (Berger circle with odd-coach Bye rotation),
 * Swiss (ranked pairing, minimum prior byes and minimum unavoidable rematches),
 * Conferences (intra-division + inter-conference weighting),
 * and Single / Double Elimination Playoffs + Play-In Bracket.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import type { CompletedMatchRecord } from "./scoring-models";
import type { SeasonCoach, StandingsRow } from "./tiebreakers";

export interface GeneratedPairing {
  roundNumber: number;
  stage: "regular" | "swiss" | "play_in" | "playoffs" | "finals";
  coachAMemberId: string;
  coachBMemberId: string | null;
  isBye: boolean;
  bracketSlot?: string;
  isInterConference?: boolean;
  /** Present for Swiss matches, including explicit false for first meetings. */
  isRematch?: boolean;
  /** Prior meeting rounds, useful to explain an unavoidable Swiss rematch. */
  previousMeetingRounds?: readonly number[];
  /** A rematch is only allowed after all minimum-prior-bye assignments are checked. */
  rematchReason?: "no_rematch_pairing_for_eligible_byes";
  /** Present for the Swiss bye; zero whenever an un-byeed coach exists. */
  priorByeCount?: number;
  byeReason?: "rank_preference" | "minimize_rematches";
}

/**
 * Generates a balanced Round-Robin schedule using the classic Berger circle algorithm.
 * For odd coach counts (e.g. 15 coaches), appends a virtual BYE slot so every coach
 * receives 1 rotating Bye per N-round full cycle and plays every opponent exactly once.
 */
export function generateRoundRobinSchedule(
  coaches: readonly SeasonCoach[],
  totalRounds?: number
): GeneratedPairing[] {
  if (coaches.length < 2) {
    return [];
  }

  const ordered = [...coaches].sort((a, b) => a.seed - b.seed);
  const hasOdd = ordered.length % 2 === 1;
  const slots: Array<SeasonCoach | null> = hasOdd
    ? [...ordered, null]
    : [...ordered];

  const n = slots.length;
  const cycleRounds = n - 1;
  const roundsToBuild = totalRounds ?? cycleRounds;
  const pairings: GeneratedPairing[] = [];

  for (let r = 0; r < roundsToBuild; r += 1) {
    const cycleStep = r % cycleRounds;
    // Rotate indices 1..n-1 clockwise by cycleStep
    const current: Array<SeasonCoach | null> = [slots[0]];
    for (let i = 1; i < n; i += 1) {
      const rotatedIdx = 1 + ((i - 1 + cycleStep) % (n - 1));
      current.push(slots[rotatedIdx]);
    }

    const roundNumber = r + 1;
    const half = n / 2;

    for (let i = 0; i < half; i += 1) {
      const left = current[i];
      const right = current[n - 1 - i];

      if (left === null && right === null) {
        continue;
      }

      if (left === null || right === null) {
        const realCoach = (left ?? right)!;
        pairings.push({
          roundNumber,
          stage: "regular",
          coachAMemberId: realCoach.memberId,
          coachBMemberId: null,
          isBye: true,
        });
      } else {
        const flipHome = (roundNumber + i) % 2 === 0;
        const coachA = flipHome ? right : left;
        const coachB = flipHome ? left : right;
        pairings.push({
          roundNumber,
          stage: "regular",
          coachAMemberId: coachA.memberId,
          coachBMemberId: coachB.memberId,
          isBye: false,
          isInterConference:
            Boolean(coachA.conference && coachB.conference) &&
            coachA.conference !== coachB.conference,
        });
      }
    }
  }

  return pairings;
}

/**
 * Cardinality of a maximum matching in the graph of allowed first meetings.
 * Edmonds' blossom search handles odd cycles (this graph is not bipartite)
 * in polynomial time; unlike permutation backtracking it stays bounded for
 * the configured league sizes even when no perfect matching exists.
 */
function maximumFirstMeetings(
  pool: readonly SeasonCoach[],
  isFirstMeeting: (a: SeasonCoach, b: SeasonCoach) => boolean
): number {
  const n = pool.length;
  const edges = pool.map((a, i) =>
    pool.flatMap((b, j) => i !== j && isFirstMeeting(a, b) ? [j] : [])
  );
  const match = Array<number>(n).fill(-1);
  const parent = Array<number>(n);
  const base = Array<number>(n);
  const used = Array<boolean>(n);
  const blossom = Array<boolean>(n);

  function commonBase(a: number, b: number): number {
    const found = Array<boolean>(n).fill(false);
    while (true) {
      a = base[a];
      found[a] = true;
      if (match[a] === -1) break;
      a = parent[match[a]];
    }
    while (true) {
      b = base[b];
      if (found[b]) return b;
      b = parent[match[b]];
    }
  }

  function markPath(v: number, b: number, child: number): void {
    while (base[v] !== b) {
      blossom[base[v]] = true;
      blossom[base[match[v]]] = true;
      parent[v] = child;
      child = match[v];
      v = parent[match[v]];
    }
  }

  function findAugmentingPath(root: number): number {
    used.fill(false);
    parent.fill(-1);
    for (let i = 0; i < n; i += 1) base[i] = i;
    const queue = [root];
    used[root] = true;
    for (let head = 0; head < queue.length; head += 1) {
      const v = queue[head];
      for (const u of edges[v]) {
        if (base[v] === base[u] || match[v] === u) continue;
        if (u === root || (match[u] !== -1 && parent[match[u]] !== -1)) {
          const b = commonBase(v, u);
          blossom.fill(false);
          markPath(v, b, u);
          markPath(u, b, v);
          for (let j = 0; j < n; j += 1) {
            if (!blossom[base[j]]) continue;
            base[j] = b;
            if (!used[j]) {
              used[j] = true;
              queue.push(j);
            }
          }
        } else if (parent[u] === -1) {
          parent[u] = v;
          if (match[u] === -1) return u;
          used[match[u]] = true;
          queue.push(match[u]);
        }
      }
    }
    return -1;
  }

  let size = 0;
  for (let i = 0; i < n; i += 1) {
    if (match[i] !== -1) continue;
    let v = findAugmentingPath(i);
    if (v === -1) continue;
    size += 1;
    while (v !== -1) {
      const from = parent[v];
      const next = from === -1 ? -1 : match[from];
      match[v] = from;
      if (from !== -1) match[from] = v;
      v = next;
    }
  }
  return size;
}

/**
 * Deterministic Swiss pairing generator (score-bracket ordered).
 * - Only coaches with the fewest previous byes are eligible for a bye;
 *   prefer the lowest-ranked one, unless another eligible bye avoids rematches.
 * - Minimize rematches across all eligible bye choices before allowing any.
 *   Among equally good solutions, preserve rank preference deterministically.
 * - Return explicit match-level rematch metadata and prior-round evidence.
 */
export function generateSwissRound(params: {
  roundNumber: number;
  coaches: readonly SeasonCoach[];
  standings: readonly StandingsRow[];
  completedMatches: readonly CompletedMatchRecord[];
}): GeneratedPairing[] {
  const { roundNumber, coaches, standings, completedMatches } = params;
  if (coaches.length === 0) return [];

  const previousMeetings = new Map<string, Map<string, number[]>>();
  const byeCounts = new Map<string, number>();

  for (const c of coaches) {
    if (previousMeetings.has(c.memberId)) {
      throw new Error("Swiss pairing coach IDs must be unique.");
    }
    previousMeetings.set(c.memberId, new Map());
    byeCounts.set(c.memberId, 0);
  }

  for (const m of completedMatches) {
    if (m.roundNumber >= roundNumber) continue;
    if (m.isBye || m.status === "bye" || !m.coachBMemberId) {
      byeCounts.set(
        m.coachAMemberId,
        (byeCounts.get(m.coachAMemberId) ?? 0) + 1
      );
      continue;
    }
    for (const [a, b] of [
      [m.coachAMemberId, m.coachBMemberId],
      [m.coachBMemberId, m.coachAMemberId],
    ]) {
      const opponents = previousMeetings.get(a);
      if (!opponents) continue;
      const rounds = opponents.get(b) ?? [];
      rounds.push(m.roundNumber);
      opponents.set(b, rounds);
    }
  }

  const standingsMap = new Map(standings.map((s) => [s.memberId, s]));
  const ranked = [...coaches].sort((a, b) => {
    const sa = standingsMap.get(a.memberId);
    const sb = standingsMap.get(b.memberId);
    const ptsA = sa?.matchPoints ?? 0;
    const ptsB = sb?.matchPoints ?? 0;
    if (ptsB !== ptsA) return ptsB - ptsA;
    const gdA = sa?.gameDiff ?? 0;
    const gdB = sb?.gameDiff ?? 0;
    if (gdB !== gdA) return gdB - gdA;
    const owpA = sa?.owp ?? 0;
    const owpB = sb?.owp ?? 0;
    if (owpB !== owpA) return owpB - owpA;
    return a.seed - b.seed;
  });

  const priorRounds = (a: SeasonCoach, b: SeasonCoach) =>
    previousMeetings.get(a.memberId)?.get(b.memberId) ?? [];
  const isFirstMeeting = (a: SeasonCoach, b: SeasonCoach) =>
    priorRounds(a, b).length === 0;
  const pairings: GeneratedPairing[] = [];
  let activePool = ranked;
  let remainingFirstMeetings: number;

  if (ranked.length % 2 === 1) {
    const count = (c: SeasonCoach) => byeCounts.get(c.memberId) ?? 0;
    const minimumByeCount = Math.min(...ranked.map(count));
    // Lowest ranked, minimum prior byes, is the preferred candidate.
    const eligible = [...ranked].reverse().filter((c) => count(c) === minimumByeCount);
    let byeCoach = eligible[0];
    let bestCount = -1;
    for (const candidate of eligible) {
      const pool = ranked.filter((c) => c.memberId !== candidate.memberId);
      const firstMeetings = maximumFirstMeetings(pool, isFirstMeeting);
      if (firstMeetings > bestCount) {
        bestCount = firstMeetings;
        byeCoach = candidate;
        activePool = pool;
      }
      if (bestCount === pool.length / 2) break;
    }
    remainingFirstMeetings = bestCount;
    pairings.push({
      roundNumber,
      stage: "swiss",
      coachAMemberId: byeCoach.memberId,
      coachBMemberId: null,
      isBye: true,
      priorByeCount: minimumByeCount,
      byeReason: byeCoach === eligible[0] ? "rank_preference" : "minimize_rematches",
    });
  } else {
    remainingFirstMeetings = maximumFirstMeetings(activePool, isFirstMeeting);
  }

  // Choose the highest-ranked opponent that preserves the optimal total of
  // first meetings. Prefer a first meeting over a rematch for the leading
  // coach, without sacrificing a feasible first meeting for someone else.
  while (activePool.length > 0) {
    const a = activePool[0];
    const opponents = activePool.slice(1);
    const candidateOrder = [
      ...opponents.filter((b) => isFirstMeeting(a, b)),
      ...opponents.filter((b) => !isFirstMeeting(a, b)),
    ];
    let chosen: SeasonCoach | undefined;
    let nextPool: SeasonCoach[] = [];
    for (const b of candidateOrder) {
      const rest = opponents.filter((c) => c.memberId !== b.memberId);
      const firstMeeting = isFirstMeeting(a, b) ? 1 : 0;
      if (maximumFirstMeetings(rest, isFirstMeeting) + firstMeeting === remainingFirstMeetings) {
        chosen = b;
        nextPool = rest;
        remainingFirstMeetings -= firstMeeting;
        break;
      }
    }
    if (!chosen) throw new Error("Unable to construct optimal Swiss pairing.");
    const previousMeetingRounds = [...priorRounds(a, chosen)].sort((x, y) => x - y);
    const isRematch = previousMeetingRounds.length > 0;
    pairings.push({
      roundNumber,
      stage: "swiss",
      coachAMemberId: a.memberId,
      coachBMemberId: chosen.memberId,
      isBye: false,
      isInterConference:
        Boolean(a.conference && chosen.conference) && a.conference !== chosen.conference,
      isRematch,
      previousMeetingRounds,
      ...(isRematch ? { rematchReason: "no_rematch_pairing_for_eligible_byes" as const } : {}),
    });
    activePool = nextPool;
  }
  return pairings;
}

/**
 * Conference + Division weighted schedule builder:
 * Schedules intra-division rounds first, then fills remaining rounds up to `totalRounds`
 * with intra-conference and inter-conference matchups matching `interConferenceWeight`.
 */
export function generateConferenceSchedule(params: {
  coaches: readonly SeasonCoach[];
  totalRounds: number;
  interConferenceWeight: number;
}): GeneratedPairing[] {
  const { coaches, totalRounds, interConferenceWeight } = params;
  if (coaches.length < 2 || totalRounds <= 0) return [];

  // Normalize missing conferences/divisions deterministically
  const normalized: SeasonCoach[] = coaches
    .slice()
    .sort((a, b) => a.seed - b.seed)
    .map((c, idx) => ({
      ...c,
      conference: c.conference ?? (idx % 2 === 0 ? "East" : "West"),
      division: c.division ?? `Div-${(idx % 2) + 1}`,
    }));

  // Group candidate edges by tier: 0 = same division, 1 = same conf/diff div, 2 = inter-conference
  const allEdges: Array<{
    a: SeasonCoach;
    b: SeasonCoach;
    tier: 0 | 1 | 2;
    weightScore: number;
  }> = [];

  for (let i = 0; i < normalized.length; i += 1) {
    for (let j = i + 1; j < normalized.length; j += 1) {
      const a = normalized[i];
      const b = normalized[j];
      const sameConf = a.conference === b.conference;
      const sameDiv = sameConf && a.division === b.division;
      const tier: 0 | 1 | 2 = sameDiv ? 0 : sameConf ? 1 : 2;
      const weightScore =
        tier === 0
          ? 100
          : tier === 1
            ? Math.round((1 - interConferenceWeight) * 60)
            : Math.round(interConferenceWeight * 80);

      allEdges.push({ a, b, tier, weightScore });
    }
  }

  // Sort edges prioritizing intra-division then weighted conference edges
  allEdges.sort((x, y) => {
    if (x.tier !== y.tier) {
      // If high interConferenceWeight (>0.5), tier 2 can edge ahead of tier 1
      return y.weightScore - x.weightScore;
    }
    return x.a.seed + x.b.seed - (y.a.seed + y.b.seed);
  });

  const roundUsedEdges = new Set<string>();
  const byeCount = new Map(normalized.map((c) => [c.memberId, 0]));
  const result: GeneratedPairing[] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    const busy = new Set<string>();

    // Pass through sorted edges choosing disjoint pairs not recently played
    for (const edge of allEdges) {
      if (busy.has(edge.a.memberId) || busy.has(edge.b.memberId)) continue;
      const pairKey = `${edge.a.memberId}:${edge.b.memberId}`;
      if (roundUsedEdges.has(pairKey)) continue;

      busy.add(edge.a.memberId);
      busy.add(edge.b.memberId);
      roundUsedEdges.add(pairKey);

      result.push({
        roundNumber: round,
        stage: "regular",
        coachAMemberId: edge.a.memberId,
        coachBMemberId: edge.b.memberId,
        isBye: false,
        isInterConference: edge.tier === 2,
      });
    }

    // Fill any un-paired active coaches (e.g. if all unique pairs exhausted)
    let remaining = normalized.filter((c) => !busy.has(c.memberId));
    if (remaining.length >= 2) {
      for (let i = 0; i + 1 < remaining.length; i += 2) {
        const a = remaining[i];
        const b = remaining[i + 1];
        result.push({
          roundNumber: round,
          stage: "regular",
          coachAMemberId: a.memberId,
          coachBMemberId: b.memberId,
          isBye: false,
          isInterConference: a.conference !== b.conference,
        });
      }
      remaining = remaining.length % 2 === 1 ? [remaining[remaining.length - 1]] : [];
    }

    if (remaining.length === 1) {
      const lone = remaining[0];
      byeCount.set(lone.memberId, (byeCount.get(lone.memberId) ?? 0) + 1);
      result.push({
        roundNumber: round,
        stage: "regular",
        coachAMemberId: lone.memberId,
        coachBMemberId: null,
        isBye: true,
      });
    }
  }

  return result;
}

export interface PlayoffMatchNode {
  slotId: string;
  bracket: "play_in" | "winners" | "losers" | "finals";
  roundNumber: number;
  label: string;
  seedA: number | null;
  coachAMemberId: string | null;
  coachAName: string;
  seedB: number | null;
  coachBMemberId: string | null;
  coachBName: string;
  isBye: boolean;
  feedsIntoSlotId: string | null;
}

export interface PlayoffBracketResult {
  nodes: PlayoffMatchNode[];
  doubleElimination: boolean;
  playInEnabled: boolean;
}

function nextPowerOfTwo(v: number): number {
  let p = 1;
  while (p < v) p *= 2;
  return p;
}

function buildSeedOrder(bracketSize: number): number[] {
  let seeds = [1, 2];
  while (seeds.length < bracketSize) {
    const nextLen = seeds.length * 2 + 1;
    const expanded: number[] = [];
    for (const s of seeds) {
      expanded.push(s, nextLen - s);
    }
    seeds = expanded;
  }
  return seeds;
}

/**
 * Generates seeded single- or double-elimination Playoff brackets
 * with optional Play-In matches and division-winner seeding priority.
 */
export function generatePlayoffBracket(params: {
  rankedCoaches: readonly StandingsRow[];
  qualifierCount: number;
  playInEnabled: boolean;
  doubleElimination?: boolean;
  divisionWinnerPriority?: boolean;
}): PlayoffBracketResult {
  const {
    rankedCoaches,
    qualifierCount,
    playInEnabled,
    doubleElimination = false,
    divisionWinnerPriority = false,
  } = params;

  if (rankedCoaches.length < 2 || qualifierCount < 2) {
    return { nodes: [], doubleElimination, playInEnabled };
  }

  // Optionally elevate division winners to top seeds
  let seeded = [...rankedCoaches];
  if (divisionWinnerPriority) {
    const divWinners = new Set<string>();
    const seenDivs = new Set<string>();
    for (const c of seeded) {
      if (c.division && !seenDivs.has(c.division)) {
        seenDivs.add(c.division);
        divWinners.add(c.memberId);
      }
    }
    seeded = [
      ...seeded.filter((c) => divWinners.has(c.memberId)),
      ...seeded.filter((c) => !divWinners.has(c.memberId)),
    ];
  }

  const effectiveQualifierCount = Math.min(qualifierCount, seeded.length);
  const qualifiers = seeded.slice(0, effectiveQualifierCount);
  const nodes: PlayoffMatchNode[] = [];

  // Play-In stage: if enabled and extra bubble teams exist (or bottom 2 qualifiers + bubble)
  if (playInEnabled && seeded.length > effectiveQualifierCount) {
    const lastQualifierIdx = effectiveQualifierCount - 1;
    const bubbleA = qualifiers[lastQualifierIdx];
    const bubbleB = seeded[effectiveQualifierCount];
    nodes.push({
      slotId: "PI-1",
      bracket: "play_in",
      roundNumber: 0,
      label: `Play-In Seed #${effectiveQualifierCount}`,
      seedA: lastQualifierIdx + 1,
      coachAMemberId: bubbleA.memberId,
      coachAName: bubbleA.teamName,
      seedB: effectiveQualifierCount + 1,
      coachBMemberId: bubbleB.memberId,
      coachBName: bubbleB.teamName,
      isBye: false,
      feedsIntoSlotId: "W-R1-M1",
    });
  } else if (playInEnabled && qualifiers.length >= 4) {
    const qLast = qualifiers[qualifiers.length - 1];
    const qPrev = qualifiers[qualifiers.length - 2];
    nodes.push({
      slotId: "PI-1",
      bracket: "play_in",
      roundNumber: 0,
      label: "Play-In Elimination Gate",
      seedA: qualifiers.length - 1,
      coachAMemberId: qPrev.memberId,
      coachAName: qPrev.teamName,
      seedB: qualifiers.length,
      coachBMemberId: qLast.memberId,
      coachBName: qLast.teamName,
      isBye: false,
      feedsIntoSlotId: "W-R1-M1",
    });
  }

  const bracketSize = nextPowerOfTwo(qualifiers.length);
  const totalWinnersRounds = Math.log2(bracketSize);
  const seedOrder = buildSeedOrder(bracketSize);

  const stageLabel = (roundNum: number): string => {
    const remainingTeams = bracketSize / Math.pow(2, roundNum - 1);
    if (remainingTeams === 2) return "Finals";
    if (remainingTeams === 4) return "Semifinals";
    if (remainingTeams === 8) return "Quarterfinals";
    return `Round of ${remainingTeams}`;
  };

  // Winners Round 1
  const r1Matches = bracketSize / 2;
  for (let m = 0; m < r1Matches; m += 1) {
    const sA = seedOrder[m * 2];
    const sB = seedOrder[m * 2 + 1];
    const coachA = qualifiers[sA - 1] ?? null;
    const coachB = qualifiers[sB - 1] ?? null;
    const nextMatchNum = Math.floor(m / 2) + 1;
    const feedsInto =
      totalWinnersRounds > 1
        ? `W-R2-M${nextMatchNum}`
        : doubleElimination
          ? "GF-1"
          : null;

    nodes.push({
      slotId: `W-R1-M${m + 1}`,
      bracket: totalWinnersRounds === 1 && !doubleElimination ? "finals" : "winners",
      roundNumber: 1,
      label: `${stageLabel(1)} #${m + 1}`,
      seedA: coachA ? sA : null,
      coachAMemberId: coachA?.memberId ?? null,
      coachAName: coachA?.teamName ?? "TBD",
      seedB: coachB ? sB : null,
      coachBMemberId: coachB?.memberId ?? null,
      coachBName: coachB ? coachB.teamName : "BYE",
      isBye: Boolean(coachA && !coachB),
      feedsIntoSlotId: feedsInto,
    });
  }

  // Subsequent Winners rounds
  for (let round = 2; round <= totalWinnersRounds; round += 1) {
    const matchCount = bracketSize / Math.pow(2, round);
    const isFinalRound = round === totalWinnersRounds;
    for (let m = 0; m < matchCount; m += 1) {
      const nextMatchNum = Math.floor(m / 2) + 1;
      const feedsInto =
        round < totalWinnersRounds
          ? `W-R${round + 1}-M${nextMatchNum}`
          : doubleElimination
            ? "GF-1"
            : null;
      nodes.push({
        slotId: `W-R${round}-M${m + 1}`,
        bracket: isFinalRound && !doubleElimination ? "finals" : "winners",
        roundNumber: round,
        label:
          matchCount === 1
            ? doubleElimination
              ? "Winners Finals"
              : "Championship Finals"
            : `${stageLabel(round)} #${m + 1}`,
        seedA: null,
        coachAMemberId: null,
        coachAName: `Winner W-R${round - 1}-M${m * 2 + 1}`,
        seedB: null,
        coachBMemberId: null,
        coachBName: `Winner W-R${round - 1}-M${m * 2 + 2}`,
        isBye: false,
        feedsIntoSlotId: feedsInto,
      });
    }
  }

  if (doubleElimination && totalWinnersRounds >= 2) {
    // Losers Bracket slots + Grand Finals
    const losersCount = Math.max(1, r1Matches / 2);
    for (let m = 0; m < losersCount; m += 1) {
      nodes.push({
        slotId: `L-R1-M${m + 1}`,
        bracket: "losers",
        roundNumber: 1,
        label: `Losers R1 #${m + 1}`,
        seedA: null,
        coachAMemberId: null,
        coachAName: `Loser W-R1-M${m * 2 + 1}`,
        seedB: null,
        coachBMemberId: null,
        coachBName: `Loser W-R1-M${m * 2 + 2}`,
        isBye: false,
        feedsIntoSlotId: "LF-1",
      });
    }
    nodes.push({
      slotId: "LF-1",
      bracket: "losers",
      roundNumber: totalWinnersRounds,
      label: "Losers Finals",
      seedA: null,
      coachAMemberId: null,
      coachAName: "Losers Semifinal Winner",
      seedB: null,
      coachBMemberId: null,
      coachBName: "Winners Finals Loser",
      isBye: false,
      feedsIntoSlotId: "GF-1",
    });
    nodes.push({
      slotId: "GF-1",
      bracket: "finals",
      roundNumber: totalWinnersRounds + 1,
      label: "Grand Finals",
      seedA: null,
      coachAMemberId: null,
      coachAName: "Winners Bracket Champion",
      seedB: null,
      coachBMemberId: null,
      coachBName: "Losers Bracket Champion",
      isBye: false,
      feedsIntoSlotId: null,
    });
  }

  return {
    nodes,
    doubleElimination,
    playInEnabled,
  };
}

/**
 * High-level Season Schedule dispatcher supporting all Step 4 structures:
 * `single_round_robin`, `double_round_robin`, `custom_weeks`, and `divisions_conferences`.
 */
export function generateSeasonScheduleV2(params: {
  format:
    | "single_round_robin"
    | "double_round_robin"
    | "custom_weeks"
    | "divisions_conferences"
    | "round_robin"
    | "swiss"
    | "conferences";
  coaches: readonly SeasonCoach[];
  customWeeks?: number;
  interConferenceWeight?: number;
}): GeneratedPairing[] {
  const { format, coaches, customWeeks = 7, interConferenceWeight = 0.25 } =
    params;

  if (coaches.length < 2) return [];

  const n = coaches.length;
  const singleCycleRounds = n % 2 === 1 ? n : n - 1;

  if (format === "double_round_robin") {
    return generateRoundRobinSchedule(coaches, singleCycleRounds * 2);
  }

  if (format === "custom_weeks") {
    return generateRoundRobinSchedule(coaches, Math.max(1, customWeeks));
  }

  if (format === "divisions_conferences" || format === "conferences") {
    return generateConferenceSchedule({
      coaches,
      totalRounds: Math.max(singleCycleRounds, customWeeks),
      interConferenceWeight,
    });
  }

  return generateRoundRobinSchedule(coaches, singleCycleRounds);
}
