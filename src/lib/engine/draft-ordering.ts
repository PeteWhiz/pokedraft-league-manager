/**
 * Pure Deterministic Draft Ordering Engine.
 * Zero I/O, zero network calls, zero `Date.now()`.
 *
 * Supports:
 * - `snake`: Odd rounds forward, even rounds reversed.
 * - `linear`: Every round in identical forward order.
 * - `3rr`: 3rd Round Reversal (R1 forward, R2 reversed, R3 reversed again, R4+ alternating forward/reversed).
 * - `custom`: Explicit per-round coach ordering arrays.
 * - Odd-coach (e.g., 15-coach) Bye rotation / parity tracking per round.
 */

export type DraftOrderType = "snake" | "linear" | "3rr" | "custom";

export interface DraftOrderingInput {
  memberIds: readonly string[];
  totalRounds: number;
  orderType: DraftOrderType;
  customOrderByRound?: readonly (readonly string[])[];
}

export interface DraftPickSlot {
  pickNumber: number;
  roundNumber: number;
  pickInRound: number;
  memberId: string;
  isReversedRound: boolean;
  picksUntilNextTurn: number | null;
}

export interface DraftSchedule {
  orderType: DraftOrderType;
  coachCount: number;
  totalRounds: number;
  totalPicks: number;
  isOddCoachCount: boolean;
  byeParityMemberByRound: readonly (string | null)[];
  slots: readonly DraftPickSlot[];
}

export interface TurnResolution {
  isCompleted: boolean;
  currentSlot: DraftPickSlot | null;
  nextSlot: DraftPickSlot | null;
  remainingSeconds: number;
  isExpired: boolean;
  isWarningUnder15s: boolean;
}

export interface NextTurnState {
  nextPickNumber: number;
  nextTurnMemberId: string | null;
  nextTurnExpiresAtIso: string | null;
  isCompleted: boolean;
}

export function normalizeDraftOrderType(raw: string): DraftOrderType {
  if (raw === "third_round_reversal" || raw === "3rr") {
    return "3rr";
  }
  if (raw === "linear" || raw === "custom" || raw === "snake") {
    return raw;
  }
  return "snake";
}

function isRoundReversed(orderType: DraftOrderType, roundNumber: number): boolean {
  if (orderType === "linear" || orderType === "custom") {
    return false;
  }
  if (orderType === "snake") {
    return roundNumber % 2 === 0;
  }
  // 3rd Round Reversal (3RR):
  // R1: forward, R2: reversed, R3: reversed, R4: forward, R5: reversed, R6: forward, ...
  if (roundNumber === 1) return false;
  if (roundNumber === 2 || roundNumber === 3) return true;
  return roundNumber % 2 === 1;
}

export function generateDraftSchedule(input: DraftOrderingInput): DraftSchedule {
  const { memberIds, totalRounds, orderType, customOrderByRound } = input;
  if (memberIds.length === 0) {
    throw new Error("Draft schedule requires at least one participating member.");
  }
  if (!Number.isInteger(totalRounds) || totalRounds < 1) {
    throw new Error("Draft schedule requires a positive integer number of rounds.");
  }

  const coachCount = memberIds.length;
  const registeredMembers = new Set(memberIds);
  if (registeredMembers.size !== coachCount) {
    throw new Error("Draft schedule member IDs must be unique.");
  }
  // Existing callers can omit the round matrix (the supplied member order is
  // then used for every round). If a matrix is supplied, validate all rounds
  // before creating any slots; never silently replace an invalid/missing round.
  if (orderType === "custom" && customOrderByRound !== undefined) {
    if (customOrderByRound.length !== totalRounds) {
      throw new Error(
        `Custom draft order requires ${totalRounds} rounds, received ${customOrderByRound.length}.`
      );
    }
    for (let i = 0; i < totalRounds; i += 1) {
      const explicit = customOrderByRound[i];
      if (!Array.isArray(explicit) || explicit.length !== coachCount) {
        throw new Error(
          `Custom draft order for round ${i + 1} must contain ${coachCount} entries.`
        );
      }
      if (
        new Set(explicit).size !== coachCount ||
        Array.from(explicit).some((id) => !registeredMembers.has(id))
      ) {
        throw new Error(
          `Custom draft order for round ${i + 1} must contain each registered member exactly once (no duplicate or unknown IDs).`
        );
      }
    }
  }
  const isOddCoachCount = coachCount % 2 === 1;
  const byeParityMemberByRound: (string | null)[] = [];
  const rawSlots: Omit<DraftPickSlot, "picksUntilNextTurn">[] = [];

  let pickNumber = 1;
  for (let round = 1; round <= totalRounds; round += 1) {
    byeParityMemberByRound.push(
      isOddCoachCount ? memberIds[(round - 1) % coachCount] : null
    );

    let roundOrder: readonly string[];
    let reversed = false;

    if (orderType === "custom" && customOrderByRound?.[round - 1]) {
      const explicit = customOrderByRound[round - 1];
      roundOrder = explicit;
    } else {
      reversed = isRoundReversed(orderType, round);
      roundOrder = reversed ? [...memberIds].reverse() : [...memberIds];
    }

    for (let idx = 0; idx < roundOrder.length; idx += 1) {
      rawSlots.push({
        pickNumber,
        roundNumber: round,
        pickInRound: idx + 1,
        memberId: roundOrder[idx],
        isReversedRound: reversed,
      });
      pickNumber += 1;
    }
  }

  // Precompute picksUntilNextTurn in O(N) by walking backwards
  const nextPickByMember = new Map<string, number>();
  const slots: DraftPickSlot[] = new Array(rawSlots.length);

  for (let i = rawSlots.length - 1; i >= 0; i -= 1) {
    const slot = rawSlots[i];
    const nextForMember = nextPickByMember.get(slot.memberId);
    slots[i] = {
      ...slot,
      picksUntilNextTurn:
        nextForMember !== undefined ? nextForMember - slot.pickNumber : null,
    };
    nextPickByMember.set(slot.memberId, slot.pickNumber);
  }

  return {
    orderType,
    coachCount,
    totalRounds,
    totalPicks: slots.length,
    isOddCoachCount,
    byeParityMemberByRound,
    slots,
  };
}

export function resolveCurrentTurn(
  schedule: DraftSchedule,
  currentPickNumber: number,
  nowMs: number,
  turnExpiresAtMs: number | null
): TurnResolution {
  if (currentPickNumber < 1 || currentPickNumber > schedule.totalPicks) {
    return {
      isCompleted: true,
      currentSlot: null,
      nextSlot: null,
      remainingSeconds: 0,
      isExpired: false,
      isWarningUnder15s: false,
    };
  }

  const currentSlot = schedule.slots[currentPickNumber - 1] ?? null;
  const nextSlot = schedule.slots[currentPickNumber] ?? null;

  if (turnExpiresAtMs === null) {
    return {
      isCompleted: false,
      currentSlot,
      nextSlot,
      remainingSeconds: 0,
      isExpired: false,
      isWarningUnder15s: false,
    };
  }

  const deltaSeconds = Math.max(0, Math.ceil((turnExpiresAtMs - nowMs) / 1000));
  const isExpired = nowMs >= turnExpiresAtMs;
  const isWarningUnder15s = !isExpired && deltaSeconds < 15;

  return {
    isCompleted: false,
    currentSlot,
    nextSlot,
    remainingSeconds: deltaSeconds,
    isExpired,
    isWarningUnder15s,
  };
}

export function getUpcomingPicks(
  schedule: DraftSchedule,
  currentPickNumber: number,
  count = 8
): DraftPickSlot[] {
  if (currentPickNumber < 1 || currentPickNumber > schedule.totalPicks) {
    return [];
  }
  const startIdx = currentPickNumber - 1;
  return schedule.slots.slice(startIdx, startIdx + Math.max(0, count));
}

export function getNextTurnState(
  schedule: DraftSchedule,
  completedPickNumber: number,
  nowMs: number,
  pickTimerSeconds: number
): NextTurnState {
  const nextPickNumber = completedPickNumber + 1;
  if (nextPickNumber > schedule.totalPicks) {
    return {
      nextPickNumber: schedule.totalPicks,
      nextTurnMemberId: null,
      nextTurnExpiresAtIso: null,
      isCompleted: true,
    };
  }

  const nextSlot = schedule.slots[nextPickNumber - 1];
  const nextTurnExpiresAtIso =
    pickTimerSeconds > 0
      ? new Date(nowMs + pickTimerSeconds * 1000).toISOString()
      : null;

  return {
    nextPickNumber,
    nextTurnMemberId: nextSlot.memberId,
    nextTurnExpiresAtIso,
    isCompleted: false,
  };
}

/**
 * Pure Fisher-Yates randomizer for Season 1 automated draft order.
 * Accepts an explicit deterministic PRNG `[0, 1)` for testing or defaults to Math.random.
 */
export function randomizeSeasonOneOrder(
  memberIds: readonly string[],
  randomFn: () => number = Math.random
): string[] {
  const copy = [...memberIds];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Builds inverse-standings draft order for Season 2+ (worst record picks first).
 */
export function buildInverseStandingsOrder(
  priorStandingsWorstToBest: readonly string[]
): string[] {
  return [...priorStandingsWorstToBest];
}

/**
 * Checks whether an async draft's 7-calendar-day (168-hour) hard deadline has elapsed.
 */
export function isAsyncHardDeadlineExpired(
  hardDeadlineIso: string | null | undefined,
  effectiveNowMs: number
): boolean {
  if (!hardDeadlineIso) return false;
  const deadlineMs = Date.parse(hardDeadlineIso);
  if (Number.isNaN(deadlineMs)) return false;
  return effectiveNowMs >= deadlineMs;
}
