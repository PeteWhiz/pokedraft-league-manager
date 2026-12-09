---
trigger: glob
globs:
  - "src/lib/engine/**"
  - "src/lib/analytics/**"
  - "src/lib/integrations/**"
  - "messages/**"
---
# Engines, Integrations & Localization (i18n) Rules

## 1. Pure Functional Engine Requirements
All modules inside `src/lib/engine/` must be pure, deterministic TypeScript functions with zero I/O, zero network calls, and explicit timestamp parameters (no `Date.now()`):
1. `draft-ordering.ts`: Snake, Linear, 3rd Round Reversal (3RR), and Custom Ordered arrays.
2. `draft-economy.ts`: Point-Budget decrements, Tier-Slot matrices, Open, and Live Auction balance checks.
3. `season-generator.ts`: Round Robin, Swiss, Conferences, and Play-In / Playoff brackets (handling odd-coach Byes cleanly).
4. `scoring-models.ts`: Standard W/L (1/0), Play! Pokémon (3/1/0), and Weighted Bo3 (3/2/1/0).
5. `tiebreakers.ts`: Game Diff -> H2H (with 3-way mini-league toggle) -> Swiss OWP/OOWP (strictly excluding Byes) -> KO Differential (with Indirect KO toggle) -> Sudden-Death Play-In.
6. `team-sheet-validator.ts`: Pokepaste / Showdown text parser validating Active Roster membership, Species Clause, Item Clause, Level 50 rules, and active Pokémon Champions regulation legality.

## 2. Localization (i18n) Architecture
* Maintain 100% key parity across all 11 locales: `en`, `ja`, `de`, `es-ES`, `es-419`, `fr`, `it`, `ko`, `zh-Hans`, `zh-Hant`, `pt-BR`.
* `pt-BR` Rule: Render all UI chrome, buttons, rules, and notifications in natural Brazilian Portuguese, while resolving Pokémon species names, moves, abilities, and held items to their official English VGC names.

## 3. External Integrations
* Discord Interactions run serverlessly via Supabase Edge Functions verifying `X-Signature-Ed25519`.
* Google Calendar creates match events on "Lock Match Time" and falls back to RFC 5545 `.ics` downloads for unlinked users.
