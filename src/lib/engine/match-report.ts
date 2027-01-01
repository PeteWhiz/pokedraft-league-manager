/** Replay links are optional user-submitted evidence, never fetched by the app. */
export function isShowdownReplayUrl(value: string): boolean {
  return value.length <= 400 &&
    /^https:\/\/replay\.pokemonshowdown\.com\/[A-Za-z0-9][A-Za-z0-9-]*$/.test(value);
}

export interface ReportedGame {
  game_number: number;
  winner_member_id: string | null;
  replay_url?: string | null;
}

/** Check series completeness before submission; the database enforces it independently. */
export function validateMatchReport(
  games: readonly ReportedGame[],
  bestOf: number,
  coachA: string,
  coachB: string | null
): string | null {
  if (![1, 3, 5].includes(bestOf) || !coachB) return "Invalid match format.";
  const needed = Math.floor(bestOf / 2) + 1;
  const wins = { a: 0, b: 0 };
  const urls = new Set<string>();
  if (games.length < needed || games.length > bestOf) return "Enter a complete series.";
  for (const [index, game] of games.entries()) {
    if (game.game_number !== index + 1 || wins.a === needed || wins.b === needed)
      return "Enter consecutive games, ending as soon as the series is clinched.";
    if (game.winner_member_id === coachA) wins.a++;
    else if (game.winner_member_id === coachB) wins.b++;
    else return "Select the winner of each game.";
    const replay = game.replay_url?.trim();
    if (replay) {
      if (!isShowdownReplayUrl(replay) || urls.has(replay))
        return "Use a distinct HTTPS Pokémon Showdown replay URL for each game.";
      urls.add(replay);
    }
  }
  return wins.a === needed || wins.b === needed ? null : "Enter a complete series.";
}
