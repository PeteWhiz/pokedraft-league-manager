# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: season-and-transactions.spec.ts >> QA-SEA & QA-TXN: Standings, Disputes, Emergency Rematch & Trade Fairness E2E >> executes match result reporting with Indirect KOs, live standings recalculation, Emergency Rematch Valve with recusal, and blinded->completed atomic trade
- Location: tests\e2e\season-and-transactions.spec.ts:4:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Test source

```ts
  1   | import { expect, test } from "@playwright/test";
  2   | 
  3   | test.describe("QA-SEA & QA-TXN: Standings, Disputes, Emergency Rematch & Trade Fairness E2E", () => {
  4   |   test("executes match result reporting with Indirect KOs, live standings recalculation, Emergency Rematch Valve with recusal, and blinded->completed atomic trade", async ({
  5   |     browser,
  6   |     request,
  7   |   }) => {
  8   |     test.setTimeout(90_000);
  9   |     const leagueSlug = `qa-staging-b2-${Date.now()}`;
  10  | 
  11  |     // 1. Spawn 8 coaches + Season Fixture (4 rosters, Match 1 scheduled, Match 2 completed, Match 3 disputed with Game 1 preserved)
  12  |     const spawnRes = await request.post("/api/qa/spawn-coaches", {
  13  |       data: {
  14  |         count: 8,
  15  |         leagueSlug,
  16  |         initSeasonFixture: true,
  17  |       },
  18  |     });
> 19  |     expect(spawnRes.ok()).toBe(true);
      |                           ^ Error: expect(received).toBe(expected) // Object.is equality
  20  | 
  21  |     const spawnJson = (await spawnRes.json()) as {
  22  |       leagueId: string;
  23  |       seasonFixture: {
  24  |         reportableMatchId: string;
  25  |         disputedMatchId: string;
  26  |         disputeId: string;
  27  |       };
  28  |     };
  29  |     expect(spawnJson.seasonFixture).toBeTruthy();
  30  | 
  31  |     const { leagueId, seasonFixture } = spawnJson;
  32  |     const { reportableMatchId, disputeId } = seasonFixture;
  33  | 
  34  |     const ctxComm = await browser.newContext({
  35  |       viewport: { width: 1440, height: 900 },
  36  |     });
  37  |     const ctxCoachB = await browser.newContext({
  38  |       viewport: { width: 1440, height: 900 },
  39  |     });
  40  |     const ctxCoComm = await browser.newContext({
  41  |       viewport: { width: 1440, height: 900 },
  42  |     });
  43  | 
  44  |     try {
  45  |       const pageComm = await ctxComm.newPage();
  46  |       const pageCoachB = await ctxCoachB.newPage();
  47  |       const pageCoComm = await ctxCoComm.newPage();
  48  | 
  49  |       // Switch sessions via Real-JWT Staging QA Harness
  50  |       expect(
  51  |         (
  52  |           await ctxComm.request.post("/api/qa/auth-switch", {
  53  |             data: { role: "playing_commissioner" },
  54  |           })
  55  |         ).ok()
  56  |       ).toBe(true);
  57  |       expect(
  58  |         (
  59  |           await ctxCoachB.request.post("/api/qa/auth-switch", {
  60  |             data: { role: "coach_b" },
  61  |           })
  62  |         ).ok()
  63  |       ).toBe(true);
  64  |       expect(
  65  |         (
  66  |           await ctxCoComm.request.post("/api/qa/auth-switch", {
  67  |             data: { role: "co_commissioner" },
  68  |           })
  69  |         ).ok()
  70  |       ).toBe(true);
  71  | 
  72  |       // 2. Playing Commissioner reports a 2-1 match result with Direct + Indirect KOs
  73  |       const standingsUrl = `/en/leagues/${leagueId}/standings`;
  74  |       await pageComm.goto(standingsUrl, { waitUntil: "networkidle" });
  75  |       await expect(pageComm.getByTestId("standings-table")).toBeVisible();
  76  | 
  77  |       await pageComm.getByTestId(`toggle-report-btn-${reportableMatchId}`).click();
  78  |       await pageComm
  79  |         .getByTestId(`submit-match-report-btn-${reportableMatchId}`)
  80  |         .click();
  81  | 
  82  |       await expect(
  83  |         pageComm.getByTestId(`match-status-pill-${reportableMatchId}`)
  84  |       ).toContainText(/awaiting confirmation/i, { timeout: 10_000 });
  85  | 
  86  |       // 3. Coach B confirms the reported match result -> standings recalculate live
  87  |       await pageCoachB.goto(standingsUrl, { waitUntil: "networkidle" });
  88  |       await expect(
  89  |         pageCoachB.getByTestId(`confirm-match-btn-${reportableMatchId}`)
  90  |       ).toBeVisible();
  91  |       await pageCoachB.getByTestId(`confirm-match-btn-${reportableMatchId}`).click();
  92  | 
  93  |       await expect(
  94  |         pageCoachB.getByTestId(`match-status-pill-${reportableMatchId}`)
  95  |       ).toContainText(/completed/i, { timeout: 10_000 });
  96  | 
  97  |       // 4. Governance Console: Playing Commissioner is RECUSED on their own disputed match
  98  |       const govUrl = `/en/leagues/${leagueId}/governance`;
  99  |       await pageComm.goto(govUrl, { waitUntil: "networkidle" });
  100 |       await expect(
  101 |         pageComm.getByTestId(`self-recusal-banner-${disputeId}`)
  102 |       ).toBeVisible();
  103 |       await expect(
  104 |         pageComm.getByTestId(`resolve-dispute-btn-${disputeId}`)
  105 |       ).toHaveCount(0);
  106 | 
  107 |       // 5. Uninvolved Co-Commissioner resolves via Online Emergency Rematch Valve -> preserves Game 1 & mints RMV-* token
  108 |       await pageCoComm.goto(govUrl, { waitUntil: "networkidle" });
  109 |       await expect(
  110 |         pageCoComm.getByTestId(`resolve-dispute-btn-${disputeId}`)
  111 |       ).toBeVisible();
  112 |       await pageCoComm
  113 |         .getByTestId(`dispute-justification-${disputeId}`)
  114 |         .fill(
  115 |           "Verified relay disconnect during Game 2; issuing Emergency Rematch Valve preserving Game 1."
  116 |         );
  117 |       await pageCoComm.getByTestId(`resolve-dispute-btn-${disputeId}`).click();
  118 | 
  119 |       await expect(
```