/**
 * Triple Production Kill-Switch for Staging Dev QA Harness.
 * Per AGENTS.md Law 4 and .agents/rules/04-qa-and-testing.md:
 * QA UI components (`src/components/qa/*`) and API routes (`/api/qa/*`)
 * MUST return 404 / null unless ALL THREE conditions hold simultaneously:
 *   1. NEXT_PUBLIC_QA_HARNESS_ENABLED === "true"
 *   2. VERCEL_ENV !== "production"
 *   3. NODE_ENV !== "production"
 */
export function isQaHarnessEnabled(): boolean {
  return (
    process.env.NEXT_PUBLIC_QA_HARNESS_ENABLED === "true" &&
    process.env.VERCEL_ENV !== "production" &&
    process.env.NODE_ENV !== "production"
  );
}
