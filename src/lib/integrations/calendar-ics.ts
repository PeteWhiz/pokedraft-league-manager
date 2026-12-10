/**
 * Pure Deterministic When2Meet Mutual Overlap Finder, RFC 5545 .ics Generator,
 * and Google Calendar Event Link Builder.
 * Zero I/O, zero `Date.now()` calls.
 */

export interface AvailabilitySlot {
  slotStart: string; // ISO UTC timestamp
  slotEnd: string; // ISO UTC timestamp
}

export interface MutualOverlapSlot {
  slotStart: string;
  slotEnd: string;
}

export function findMutualOverlaps(
  slotsA: readonly AvailabilitySlot[],
  slotsB: readonly AvailabilitySlot[]
): MutualOverlapSlot[] {
  const setB = new Set(slotsB.map((s) => new Date(s.slotStart).toISOString()));
  const mutual: MutualOverlapSlot[] = [];
  const seen = new Set<string>();

  for (const slot of slotsA) {
    const startIso = new Date(slot.slotStart).toISOString();
    const endIso = new Date(slot.slotEnd).toISOString();
    if (setB.has(startIso) && !seen.has(startIso)) {
      seen.add(startIso);
      mutual.push({ slotStart: startIso, slotEnd: endIso });
    }
  }

  return mutual.sort((a, b) => a.slotStart.localeCompare(b.slotStart));
}

function formatIcsUtc(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}` +
    `${pad(d.getUTCMonth() + 1)}` +
    `${pad(d.getUTCDate())}T` +
    `${pad(d.getUTCHours())}` +
    `${pad(d.getUTCMinutes())}` +
    `${pad(d.getUTCSeconds())}Z`
  );
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export interface MatchCalendarPayloadInput {
  matchId: string;
  leagueName: string;
  roundLabel: string;
  coachAName: string;
  coachBName: string;
  scheduledStartIso: string;
  durationMinutes?: number;
  generatedAtIso: string;
  matchUrl?: string;
}

export function generateMatchIcs(input: MatchCalendarPayloadInput): string {
  const durationMinutes = input.durationMinutes ?? 60;
  const startMs = Date.parse(input.scheduledStartIso);
  const endIso = new Date(startMs + durationMinutes * 60_000).toISOString();

  const summary = `${input.leagueName} · ${input.roundLabel}: ${input.coachAName} vs ${input.coachBName}`;
  const description = [
    `Pokémon Champions VGC Matchup (${input.roundLabel})`,
    `Coaches: ${input.coachAName} vs ${input.coachBName}`,
    input.matchUrl ? `Matchup Hub: ${input.matchUrl}` : null,
    "Mandatory Open Team Sheets (OTS) unlock automatically at match start or dual lock.",
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PokeDraft League Manager//PDLM Match Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:pdlm-match-${input.matchId}@pdlm.local`,
    `DTSTAMP:${formatIcsUtc(input.generatedAtIso)}`,
    `DTSTART:${formatIcsUtc(input.scheduledStartIso)}`,
    `DTEND:${formatIcsUtc(endIso)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.join("\r\n")}\r\n`;
}

export function buildGoogleCalendarUrl(
  input: MatchCalendarPayloadInput
): string {
  const durationMinutes = input.durationMinutes ?? 60;
  const startMs = Date.parse(input.scheduledStartIso);
  const endIso = new Date(startMs + durationMinutes * 60_000).toISOString();

  const title = `${input.leagueName} · ${input.roundLabel}: ${input.coachAName} vs ${input.coachBName}`;
  const details = `PDLM VGC Matchup (${input.roundLabel}). ${
    input.matchUrl ? `Hub: ${input.matchUrl}` : ""
  }`.trim();

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${formatIcsUtc(input.scheduledStartIso)}/${formatIcsUtc(endIso)}`,
    details,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
