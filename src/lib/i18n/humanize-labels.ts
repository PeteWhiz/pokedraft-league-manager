/**
 * Human-Readable Display Label System (EN + PT-BR).
 * Guarantees zero raw database `snake_case` enums or statuses ever render in the UI.
 */

export type LabelLocale = "en" | "pt-BR";

const LABELS_EN: Record<string, string> = {
  // Draft Modes (User-facing Step 3 titles)
  point_budget: "Point-Buy Draft",
  tier_slot: "Tiered Pool Draft",
  open: "Flat Pool Draft",
  auction: "Auction Draft",

  // Draft Pacing Modes
  live: "Live Timed Draft",
  async: "Async / Untimed Draft",

  // Draft Order Types
  snake: "Snake Draft Order",
  linear: "Linear Draft Order",
  "3rr": "Third-Round Reversal",
  third_round_reversal: "Third-Round Reversal",

  // Season Formats (User-facing Step 4 titles)
  single_round_robin: "Single Round-Robin",
  double_round_robin: "Double Round-Robin",
  custom_weeks: "Custom Number of Weeks",
  divisions_conferences: "Divisions / Conferences",
  round_robin: "Single Round-Robin",
  swiss: "Swiss Pairings",
  conferences: "Divisions / Conferences",

  // Match Formats
  bo3: "Best-of-3 (Bo3)",
  bo1: "Best-of-3 (Bo3)",
  bo5: "Best-of-3 (Bo3)",

  // Scoring & Tiebreakers
  standard_wl: "Standard Win / Loss",
  play_pokemon_3_1_0: "Official Championship Points (3 / 1 / 0)",
  weighted_bo3: "Weighted Best-of-3",
  game_diff: "Game Differential",
  h2h: "Head-to-Head",
  swiss_owp: "Strength of Schedule",
  swiss_oowp: "Extended Strength of Schedule",
  ko_diff: "Knockout Differential",
  play_in: "Tiebreaker Match",

  // Waiver Systems
  rolling_priority: "Reverse Standings Priority",
  fab: "Reverse Standings Waiver Wire",
  free_agency: "Free Agency",

  // Privacy & Roles
  private: "Private (Invite-Only)",
  champions_reg_md: "Pokémon Champions — Regulation Set M-D",
  sv_reg_h: "Scarlet & Violet — Regulation H (Archived)",
  commissioner: "Commissioner",
  co_commissioner: "Co-Commissioner",
  coach: "Coach",
  spectator: "Spectator",

  // League & Match & Transaction Statuses
  setup: "Pre-Draft Lobby",
  drafting: "Draft Active",
  active: "Season Active",
  playoffs: "Playoffs Active",
  completed: "Completed",
  archived: "Archived",
  scheduled: "Scheduled",
  paused: "Paused",
  ready: "Ready",
  in_progress: "In Progress",
  awaiting_confirmation: "Awaiting Confirmation",
  disputed: "Disputed",
  forfeit: "Forfeit",
  bye: "Bye Week",
  exhausted: "Capacity Reached",
  revoked: "Revoked",
  accepted: "Accepted",
  draft: "Draft",
  proposed: "Proposed",
  rejected: "Declined",
  vetoed: "Commissioner Vetoed",
  cancelled: "Cancelled",
  pending: "Pending",
  approved: "Approved",
  processed: "Processed",
  published: "Published",
  resolved: "Resolved",
  under_review: "Under Review",

  // Audit Log Actions
  league_created_and_locked: "League Created",
  coach_joined_via_invite: "Coach Joined League",
  lobby_seat_reopened: "Lobby Seat Reopened",
  draft_started_randomized: "Draft Started (Randomized Order)",
  draft_paused: "Draft Paused",
  draft_resumed: "Draft Resumed",
  draft_pick: "Draft Selection",
  auto_draft_timeout: "Clock Expired Autopick",
  season_schedule_generated: "Regular Season Schedule Generated",
  match_result_reported: "Match Score Reported",
  match_result_confirmed: "Match Score Confirmed",
  match_result_overridden: "Commissioner Score Override",
  dispute_resolved: "Dispute Resolved",
  emergency_rematch_minted: "Emergency Rematch Issued",
  orphaned_roster_transferred: "Roster Ownership Transferred",
  trade_completed: "Trade Completed",
  waiver_processed: "Waiver Wire Processed",
  ots_sheet_locked: "Team Sheet Locked",
  ots_simultaneous_reveal: "Team Sheets Revealed",
};

const LABELS_PT_BR: Record<string, string> = {
  // Draft Modes
  point_budget: "Draft por Pontos",
  tier_slot: "Draft por Níveis",
  open: "Pool Aberto",
  auction: "Leilão de Elenco",

  // Pacing Modes
  live: "Draft ao Vivo com Relógio",
  async: "Draft Assíncrono (Limite de 7 Dias)",

  // Order Types
  snake: "Ordem Cobra",
  linear: "Ordem Linear",
  "3rr": "Inversão na 3ª Rodada",
  third_round_reversal: "Inversão na 3ª Rodada",
  champions_reg_md: "Pokémon Champions — Regulation Set M-D",
  sv_reg_h: "Scarlet & Violet — Regulation H (Arquivado)",

  // Season Formats
  single_round_robin: "Turno Único (Todos Contra Todos)",
  double_round_robin: "Turno e Returno",
  custom_weeks: "Número Personalizado de Semanas",
  divisions_conferences: "Divisões e Conferências",
  round_robin: "Turno Único",
  swiss: "Sistema Suíço",
  conferences: "Divisões e Conferências",

  // Match Formats
  bo3: "Melhor de 3 (Md3)",
  bo1: "Melhor de 3 (Md3)",
  bo5: "Melhor de 3 (Md3)",

  // Scoring & Tiebreakers
  standard_wl: "Vitória / Derrota Padrão",
  play_pokemon_3_1_0: "Pontuação Oficial (3 / 1 / 0)",
  weighted_bo3: "Melhor de 3 Ponderada",
  game_diff: "Saldo de Partidas",
  h2h: "Confronto Direto",
  swiss_owp: "Força de Tabela",
  swiss_oowp: "Força Estendida de Tabela",
  ko_diff: "Saldo de Nocautes",
  play_in: "Partida de Desempate",

  // Waiver Systems
  rolling_priority: "Prioridade Inversa à Classificação",
  fab: "Waiver Inverso à Classificação",
  free_agency: "Agência Livre",

  // Privacy & Roles
  private: "Privada (Somente por Convite)",
  commissioner: "Comissário",
  co_commissioner: "Co-Comissário",
  coach: "Treinador",
  spectator: "Espectador",

  // Statuses
  setup: "Lobby Pré-Draft",
  drafting: "Draft em Andamento",
  active: "Temporada Ativa",
  playoffs: "Playoffs Ativos",
  completed: "Concluído",
  archived: "Arquivado",
  scheduled: "Agendada",
  paused: "Pausado",
  ready: "Pronto",
  in_progress: "Em Andamento",
  awaiting_confirmation: "Aguardando Confirmação",
  disputed: "Em Disputa",
  forfeit: "W.O. / Desistência",
  bye: "Semana de Folga",
  exhausted: "Vagas Preenchidas",
  revoked: "Revogado",
  accepted: "Aceito",
  draft: "Rascunho",
  proposed: "Proposta Enviada",
  rejected: "Recusada",
  vetoed: "Vetada pelo Comissário",
  cancelled: "Cancelada",
  pending: "Pendente",
  approved: "Aprovada",
  processed: "Processada",
  published: "Publicado",
  resolved: "Resolvido",
  under_review: "Em Análise",

  // Audit Actions
  league_created_and_locked: "Liga Criada",
  coach_joined_via_invite: "Treinador Ingressou via Convite",
  lobby_seat_reopened: "Vaga Reaberta no Lobby",
  draft_started_randomized: "Draft Iniciado (Ordem Aleatória)",
  draft_paused: "Draft Pausado",
  draft_resumed: "Draft Retomado",
  draft_pick: "Escolha no Draft",
  auto_draft_timeout: "Escolha Automática por Tempo",
  season_schedule_generated: "Calendário Gerado",
  match_result_reported: "Placar Reportado",
  match_result_confirmed: "Placar Confirmado",
  match_result_overridden: "Placar Ajustado pelo Comissário",
  dispute_resolved: "Disputa Resolvida",
  emergency_rematch_minted: "Revanche de Emergência Emitida",
  orphaned_roster_transferred: "Elenco Transferido",
  trade_completed: "Troca Concluída",
  waiver_processed: "Waivers Processados",
  ots_sheet_locked: "Team Sheet Travada",
  ots_simultaneous_reveal: "Team Sheets Reveladas",
};

function toTitleCaseFallback(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Converts any internal database enum / snake_case key into human-readable
 * Title Case (EN) or localized Portuguese (PT-BR).
 */
export function humanizeLabel(
  rawKey: string | null | undefined,
  locale: string = "en"
): string {
  if (!rawKey) return "Pending";
  const normalized = rawKey.trim().toLowerCase();
  const isPt = locale.toLowerCase().startsWith("pt");
  if (isPt && LABELS_PT_BR[normalized]) {
    return LABELS_PT_BR[normalized];
  }
  if (LABELS_EN[normalized]) {
    return LABELS_EN[normalized];
  }
  return toTitleCaseFallback(rawKey);
}
