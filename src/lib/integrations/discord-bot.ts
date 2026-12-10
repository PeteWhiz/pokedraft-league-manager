/**
 * Serverless Discord Interaction & Arena Broadcast Embed Pipeline.
 *
 * Uses Web Crypto API Ed25519 verification (`crypto.subtle`) so the same
 * cryptographic verification logic runs across Edge runtimes, Next.js Route
 * Handlers, and Deno Edge Functions without native Node-only dependencies.
 */

export const DISCORD_INTERACTION_TYPE = {
  PING: 1,
  APPLICATION_COMMAND: 2,
} as const;

export const DISCORD_RESPONSE_TYPE = {
  PONG: 1,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
} as const;

export const ARENA_EMBED_COLORS = {
  crimson: 0xd92d3a,
  gold: 0xe5a93b,
  emerald: 0x16a34a,
  amber: 0xd97706,
  infoBlue: 0x2563eb,
} as const;

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title: string;
  description?: string;
  color: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
}

export interface DiscordInteractionOption {
  name: string;
  value?: string | number | boolean;
}

export interface DiscordInteractionPayload {
  id?: string;
  type: number;
  guild_id?: string;
  channel_id?: string;
  data?: {
    name?: string;
    options?: DiscordInteractionOption[];
  };
}

export type DiscordWebhookEventType =
  | "draft:pick"
  | "match:result"
  | "trade:executed";

export interface SandboxWebhookEntry {
  eventType: DiscordWebhookEventType;
  webhookUrl: string | null;
  embed: DiscordEmbed;
  sandboxed: true;
}

const sandboxWebhookLogs: SandboxWebhookEntry[] = [];

export function getSandboxWebhookLogs(): readonly SandboxWebhookEntry[] {
  return sandboxWebhookLogs;
}

export function clearSandboxWebhookLogs(): void {
  sandboxWebhookLogs.length = 0;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    return null;
  }
  const buffer = new ArrayBuffer(clean.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = Number.parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies Discord's `X-Signature-Ed25519` over `timestamp + rawBody`
 * using the Web Crypto API (`Ed25519`). Returns `false` cleanly on missing
 * or malformed inputs so handlers always return HTTP 401.
 */
export async function verifyDiscordSignature(params: {
  rawBody: string;
  signatureHex: string | null | undefined;
  timestamp: string | null | undefined;
  publicKeyHex: string | null | undefined;
}): Promise<boolean> {
  const { rawBody, signatureHex, timestamp, publicKeyHex } = params;
  if (!signatureHex || !timestamp || !publicKeyHex) {
    return false;
  }

  const sigBytes = hexToBytes(signatureHex);
  const pubBytes = hexToBytes(publicKeyHex);
  if (!sigBytes || !pubBytes || sigBytes.length !== 64 || pubBytes.length !== 32) {
    return false;
  }

  try {
    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      pubBytes,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const messageBytes = new TextEncoder().encode(`${timestamp}${rawBody}`);
    return await globalThis.crypto.subtle.verify(
      "Ed25519",
      key,
      sigBytes,
      messageBytes
    );
  } catch {
    return false;
  }
}

/**
 * Generates an Ed25519 key pair + hex public key via Web Crypto API for tests.
 */
export async function generateEd25519TestKeyPair(): Promise<{
  publicKeyHex: string;
  privateKey: CryptoKey;
}> {
  const kp = (await globalThis.crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"]
  )) as CryptoKeyPair;
  const rawPub = new Uint8Array(
    await globalThis.crypto.subtle.exportKey("raw", kp.publicKey)
  );
  return {
    publicKeyHex: bytesToHex(rawPub),
    privateKey: kp.privateKey,
  };
}

/**
 * Signs `timestamp + rawBody` using a Web Crypto Ed25519 private key.
 */
export async function signDiscordPayload(
  rawBody: string,
  timestamp: string,
  privateKey: CryptoKey
): Promise<string> {
  const msg = new TextEncoder().encode(`${timestamp}${rawBody}`);
  const sig = new Uint8Array(
    await globalThis.crypto.subtle.sign("Ed25519", privateKey, msg)
  );
  return bytesToHex(sig);
}

export function buildRosterEmbed(params: {
  leagueName: string;
  teamName: string;
  species: ReadonlyArray<{
    nameEn: string;
    pointCost: number;
    tierLabel?: string | null;
  }>;
}): DiscordEmbed {
  const { leagueName, teamName, species } = params;
  const listText =
    species.length === 0
      ? "No active species drafted yet."
      : species
          .map(
            (s, idx) =>
              `${idx + 1}. **${s.nameEn}** · \`${s.pointCost} PTS\`${
                s.tierLabel ? ` (${s.tierLabel})` : ""
              }`
          )
          .join("\n");

  return {
    title: `${teamName} — Active Roster`,
    description: listText,
    color: ARENA_EMBED_COLORS.crimson,
    fields: [
      { name: "League", value: leagueName, inline: true },
      { name: "Slots", value: `${species.length}`, inline: true },
    ],
    footer: { text: "PDLM Arena Broadcast · Regulation Set M-D" },
  };
}

export function buildStandingsEmbed(params: {
  leagueName: string;
  rows: ReadonlyArray<{
    rank: number;
    teamName: string;
    wins: number;
    losses: number;
    matchPoints: number;
    effectiveKoDiff: number;
  }>;
}): DiscordEmbed {
  const { leagueName, rows } = params;
  const lines =
    rows.length === 0
      ? "No finalized standings recorded yet."
      : rows
          .slice(0, 10)
          .map(
            (r) =>
              `\`#${String(r.rank).padStart(2, "0")}\` **${r.teamName}** — \`${r.wins}-${r.losses}\` · \`${r.matchPoints} PTS\` · KO \`${
                r.effectiveKoDiff >= 0
                  ? `+${r.effectiveKoDiff}`
                  : r.effectiveKoDiff
              }\``
          )
          .join("\n");

  return {
    title: `${leagueName} — Broadcast Standings`,
    description: lines,
    color: ARENA_EMBED_COLORS.gold,
    footer: { text: "PDLM Arena Broadcast · Cascading Tiebreakers" },
  };
}

export function buildScheduleEmbed(params: {
  leagueName: string;
  roundLabel: string;
  matches: ReadonlyArray<{
    coachAName: string;
    coachBName: string;
    status: string;
    scheduledTime?: string | null;
  }>;
}): DiscordEmbed {
  const { leagueName, roundLabel, matches } = params;
  const lines =
    matches.length === 0
      ? "No matchups scheduled for this round."
      : matches
          .slice(0, 12)
          .map(
            (m) =>
              `• **${m.coachAName}** vs **${m.coachBName}** — \`${m.status.toUpperCase()}\`${
                m.scheduledTime ? ` (${m.scheduledTime})` : ""
              }`
          )
          .join("\n");

  return {
    title: `${leagueName} — ${roundLabel} Schedule`,
    description: lines,
    color: ARENA_EMBED_COLORS.infoBlue,
    footer: { text: "PDLM Arena Broadcast · Open Team Sheets Gate" },
  };
}

export function buildEventWebhookEmbed(
  eventType: DiscordWebhookEventType,
  payload: {
    leagueName: string;
    headline: string;
    summary: string;
    detail?: string;
  }
): DiscordEmbed {
  const color =
    eventType === "draft:pick"
      ? ARENA_EMBED_COLORS.crimson
      : eventType === "match:result"
        ? ARENA_EMBED_COLORS.gold
        : ARENA_EMBED_COLORS.emerald;

  return {
    title: `[${eventType.toUpperCase()}] ${payload.headline}`,
    description: payload.summary,
    color,
    fields: [
      { name: "League", value: payload.leagueName, inline: true },
      ...(payload.detail
        ? [{ name: "Details", value: payload.detail, inline: false }]
        : []),
    ],
    footer: { text: "PDLM Arena Broadcast Telemetry" },
  };
}

/**
 * Sandbox-aware outbound Discord webhook dispatcher.
 * When `QA_SANDBOX_INTEGRATIONS=true` or `sandboxOverride=true`, logs
 * deterministically without making any outbound HTTP requests.
 */
export async function dispatchDiscordWebhook(
  eventType: DiscordWebhookEventType,
  payload: {
    leagueName: string;
    headline: string;
    summary: string;
    detail?: string;
  },
  options?: {
    webhookUrl?: string | null;
    sandboxOverride?: boolean;
  }
): Promise<{
  delivered: boolean;
  sandboxed: boolean;
  eventType: DiscordWebhookEventType;
  embed: DiscordEmbed;
}> {
  const embed = buildEventWebhookEmbed(eventType, payload);
  const isSandboxed =
    options?.sandboxOverride === true ||
    process.env.QA_SANDBOX_INTEGRATIONS === "true" ||
    !options?.webhookUrl;

  if (isSandboxed) {
    sandboxWebhookLogs.push({
      eventType,
      webhookUrl: options?.webhookUrl ?? null,
      embed,
      sandboxed: true,
    });
    return {
      delivered: false,
      sandboxed: true,
      eventType,
      embed,
    };
  }

  const res = await fetch(options!.webhookUrl!, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed] }),
  });

  return {
    delivered: res.ok,
    sandboxed: false,
    eventType,
    embed,
  };
}
