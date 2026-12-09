# AGENTS.md — PokeDraft League Manager (PDLM) Constitution

## Project Identity & Architecture
PokeDraft League Manager (PDLM) is an enterprise-grade competitive Pokémon drafting and tournament management platform, purpose-built for VGC Doubles on Pokémon Champions (format-agnostic, toggle-driven, accommodating all official regulation windows and legacy battle formats).

### Core Stack
* Frontend: Next.js 15+ (App Router, strict TypeScript, React Server Components where state allows).
* Styling: Tailwind CSS v4, shadcn/ui custom atomic components, strict Arena Broadcast Design System.
* Backend / Database: Supabase PostgreSQL 15+, Row-Level Security (RLS), Realtime Broadcast Channels, Edge Functions (Deno), pg_cron.
* Localization: next-intl across 11 official competitive languages with strict UI/entity key parity.
* Hosting & Deployment: Vercel (Web frontend & API edge routes) + Supabase Platform (Database, Auth, Storage, Edge Functions).

## Non-Negotiable Engineering Laws
1. Zero RLS Bypass in Server Actions: Never use `SUPABASE_SECRET_KEY` inside user-initiated Server Actions or client-exposed routes. Every query must forward the calling coach's session JWT. The secret key is strictly for headless background workers (Edge Functions, cron) and Staging QA seeding.
2. Immutability Lock Enforcement: Never mutate `leagues.config` once `leagues.locked_at IS NOT NULL`. Any mid-season parameter alteration must execute through the official Governance Amendment process (`league_amendments` audit trail with unanimous coach signatures).
3. Absolute Playing-Commissioner Blindness: Never expose unrevealed opponent data to league commissioners who are also active participants. Specifically:
   * `draft_queues` are private to the owning coach.
   * `team_sheets` remain hidden until both coaches lock or the simultaneous OTS reveal gate triggers (`scheduled_time <= NOW()`).
   * Trade offers in `draft` status remain private to the proposing coach.
   * Commissioner dispute inspections require calling `inspect_disputed_sheet()` with a mandatory 15+ character justification, self-dispute recusal, and an automated `league_audit_logs` record.
4. Production QA Isolation: Staging QA Harness code (`src/components/qa/*`) and endpoints (`/api/qa/*`) must never be accessible in production. Enforce triple kill-switch: `NEXT_PUBLIC_QA_HARNESS_ENABLED === "true"`, `VERCEL_ENV !== "production"`, and `NODE_ENV !== "production"`.
5. Analytic Engine Decoupling: Keep `src/lib/analytics/trade-fairness.ts` completely decoupled from external linear programming solvers. It must execute synchronously on pure in-memory roster heuristics and materialized usage views.
6. Legacy Battle Mechanics Quarantine: Keep non-Champions battle gimmicks (Dynamax, Terastallization, Z-Moves) strictly behind their schema feature flags (`gimmick_definitions.is_public_v1 = FALSE`). Pokémon Champions Regulation Set M-D is the native v1 target.

## Gate-Checked Verification Protocol
Before marking any feature, migration, or ticket complete:
1. Run `npm run typecheck` (strict TypeScript validation with zero errors).
2. Run `npm run lint` (Next.js and ESLint standard rule enforcement).
3. Run `npm run test:unit` (Vitest engine and calculation suites).
4. Run `npx supabase test db` (pgTAP suite testing schema, triggers, and RLS policies).
5. If UI components were modified, run `npx playwright test tests/e2e/anti-slop-ui.spec.ts`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
