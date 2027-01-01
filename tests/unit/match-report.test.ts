import { describe, expect, it } from "vitest";
import { isShowdownReplayUrl, validateMatchReport } from "@/lib/engine/match-report";

const a = "coach-a";
const b = "coach-b";
const replay = "https://replay.pokemonshowdown.com/gen9vgc-123-abc123pw";
const game = (number: number, winner: string | null, url?: string) => ({
  game_number: number, winner_member_id: winner, replay_url: url,
});

describe("reviewable match reports", () => {
  it("allows only HTTPS Showdown replay links, not lookalikes or active URLs", () => {
    expect(isShowdownReplayUrl(replay)).toBe(true);
    for (const url of [
      "http://replay.pokemonshowdown.com/gen9vgc-123",
      "https://replay.pokemonshowdown.com.evil.example/gen9vgc-123",
      "javascript:alert(1)", "https://replay.pokemonshowdown.com/@evil",
      "https://replay.pokemonshowdown.com/foo?redirect=bar",
      "https://replay.pokemonshowdown.com/user%2Fsecret",
    ]) expect(isShowdownReplayUrl(url)).toBe(false);
  });

  it("accepts complete BO1, BO3 and BO5, with optional distinct replays", () => {
    expect(validateMatchReport([game(1, a)], 1, a, b)).toBeNull();
    expect(validateMatchReport([game(1, a, replay), game(2, b), game(3, a)], 3, a, b)).toBeNull();
    expect(validateMatchReport([game(1, a), game(2, b), game(3, b), game(4, b)], 5, a, b)).toBeNull();
  });

  it("rejects reports with no winner, incorrect participants or incomplete series", () => {
    expect(validateMatchReport([game(1, null)], 1, a, b)).not.toBeNull();
    expect(validateMatchReport([game(1, "spectator")], 1, a, b)).not.toBeNull();
    expect(validateMatchReport([game(1, a), game(2, b)], 3, a, b)).not.toBeNull();
  });

  it("rejects extra games after clinching, nonconsecutive numbering, and duplicate replay evidence", () => {
    expect(validateMatchReport([game(1, a), game(2, a), game(3, b)], 3, a, b)).not.toBeNull();
    expect(validateMatchReport([game(1, a), game(3, a)], 3, a, b)).not.toBeNull();
    expect(validateMatchReport([game(1, a, replay), game(2, a, replay)], 3, a, b)).not.toBeNull();
  });
});
