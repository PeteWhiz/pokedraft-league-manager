---
trigger: always_on
---
# QA, Test Suites & Staging Harness Rules

## 1. Required Test Coverage Standards
* Database Migrations: Every new table, policy, or SQL trigger requires a matching `.test.sql` pgTAP suite in `supabase/tests/database/`.
* Engine Logic: Every module in `src/lib/engine/` requires Vitest unit tests in `tests/unit/` covering boundary conditions and odd-coach (15-coach Bye) edge cases.
* Playwright Anti-Slop Audit: UI changes must pass `tests/e2e/anti-slop-ui.spec.ts`.

## 2. Staging Dev QA Harness Safety Architecture
* Enforce triple production kill-switch on `src/components/qa/*` and `/api/qa/*`: return HTTP 404 unless `NEXT_PUBLIC_QA_HARNESS_ENABLED === "true"`, `VERCEL_ENV !== "production"`, and `NODE_ENV !== "production"`.
* Role impersonation in the QA Harness MUST issue real Supabase Auth JWTs—never mock React client auth state.
