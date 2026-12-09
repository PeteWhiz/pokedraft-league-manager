export type QaPersonaRole =
  | "platform_admin"
  | "playing_commissioner"
  | "non_playing_commissioner"
  | "co_commissioner"
  | "coach_a"
  | "coach_b"
  | "spectator";

export interface QaPersonaDefinition {
  role: QaPersonaRole;
  label: string;
  email: string;
  username: string;
  displayName: string;
  leagueRole: "commissioner" | "co_commissioner" | "coach" | "spectator";
  isPlaying: boolean;
  isPlatformAdmin: boolean;
  teamName: string;
}

export const QA_STAGING_LEAGUE_SLUG = "qa-staging-arena";
export const QA_BOT_PASSWORD = "PdlmStagingBot!2026";
export const CHAMPIONS_REG_MD_CODE = "champions_reg_md";

export const QA_PERSONAS: readonly QaPersonaDefinition[] = [
  {
    role: "platform_admin",
    label: "Platform Admin",
    email: "bot_01@pdlm.local",
    username: "qa_bot_01",
    displayName: "QA Platform Admin",
    leagueRole: "commissioner",
    isPlaying: false,
    isPlatformAdmin: true,
    teamName: "Admin Operations",
  },
  {
    role: "playing_commissioner",
    label: "Playing Commissioner",
    email: "bot_02@pdlm.local",
    username: "qa_bot_02",
    displayName: "QA Playing Comm",
    leagueRole: "commissioner",
    isPlaying: true,
    isPlatformAdmin: false,
    teamName: "Crimson Vanguard",
  },
  {
    role: "non_playing_commissioner",
    label: "Non-Playing Commissioner",
    email: "bot_03@pdlm.local",
    username: "qa_bot_03",
    displayName: "QA Non-Playing Comm",
    leagueRole: "commissioner",
    isPlaying: false,
    isPlatformAdmin: false,
    teamName: "Integrity Desk",
  },
  {
    role: "co_commissioner",
    label: "Co-Commissioner",
    email: "bot_04@pdlm.local",
    username: "qa_bot_04",
    displayName: "QA Co-Commissioner",
    leagueRole: "co_commissioner",
    isPlaying: false,
    isPlatformAdmin: false,
    teamName: "Broadcast Ops",
  },
  {
    role: "coach_a",
    label: "Coach A",
    email: "bot_05@pdlm.local",
    username: "qa_bot_05",
    displayName: "QA Coach Alpha",
    leagueRole: "coach",
    isPlaying: true,
    isPlatformAdmin: false,
    teamName: "Alpha Sunroom",
  },
  {
    role: "coach_b",
    label: "Coach B",
    email: "bot_06@pdlm.local",
    username: "qa_bot_06",
    displayName: "QA Coach Beta",
    leagueRole: "coach",
    isPlaying: true,
    isPlatformAdmin: false,
    teamName: "Beta Tailwind",
  },
  {
    role: "spectator",
    label: "Spectator",
    email: "bot_07@pdlm.local",
    username: "qa_bot_07",
    displayName: "QA Spectator",
    leagueRole: "spectator",
    isPlaying: false,
    isPlatformAdmin: false,
    teamName: "Press Booth",
  },
] as const;

export function getPersonaByRole(
  role: QaPersonaRole
): QaPersonaDefinition {
  const found = QA_PERSONAS.find((p) => p.role === role);
  if (!found) {
    throw new Error(`Unknown QA persona role: ${role}`);
  }
  return found;
}

export function formatBotEmail(index: number): string {
  return `bot_${String(index).padStart(2, "0")}@pdlm.local`;
}
