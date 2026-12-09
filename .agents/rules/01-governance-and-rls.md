---
trigger: glob
globs:
  - "supabase/**"
  - "src/app/api/**"
  - "src/lib/supabase/**"
---
# Governance, PostgreSQL Security & RLS Rules

## 1. Automated RLS on New Tables
Every migration creating a table under the `public` schema must explicitly enable RLS and rely on the `auto_enable_rls` DDL event trigger.

## 2. Playing-Commissioner Blindness Matrix
* `draft_queues`: Policy must restrict `ALL` operations to the owning member (`user_id = auth.uid()`). Commissioners have ZERO read privilege on queues other than their own.
* `team_sheets`: Read policy allows viewing unrevealed sheets ONLY if the viewer owns the sheet, `is_revealed = TRUE`, `scheduled_time <= NOW()`, or both competing coaches have locked (`locked_at IS NOT NULL`).
* Disputed Team Sheets: Commissioners cannot query unrevealed sheets directly. Uninvolved commissioners must invoke `inspect_disputed_sheet(p_dispute_id, p_justification)` with 15+ chars of justification, enforcing recusal on own matches and writing atomically to `league_audit_logs`.

## 3. Append-Only Audit Logging & Ruleset Lock
* `league_audit_logs` MUST block all `UPDATE` and `DELETE` statements via trigger.
* `leagues` MUST block any `UPDATE` to `config` or `ruleset_hash` once `locked_at IS NOT NULL`.

## 4. Composite RLS Indexing & Key Hygiene
* Index every foreign key referenced in RLS `USING`/`WITH CHECK` policies.
* Client instantiation uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
* Never import or use `SUPABASE_SECRET_KEY` inside `src/app/[locale]/(desktop)` or `src/app/[locale]/(mobile)`.
