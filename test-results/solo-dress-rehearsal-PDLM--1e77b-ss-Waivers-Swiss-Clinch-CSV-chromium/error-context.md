# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: solo-dress-rehearsal.spec.ts >> PDLM v1.0 Solo Dress Rehearsal — Full 15-Coach Competitive Season >> executes entire 15-coach Champions Reg Set M-D season: Creation Lock -> Draft/Queue/Snipe/AutoPick -> Sealed/Simultaneous OTS -> Indirect KOs/Disputes/RMV/Anti-Skew -> Trade Blindness/Waivers/Swiss Clinch/CSV
- Location: tests\e2e\solo-dress-rehearsal.spec.ts:4:3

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
  3   | test.describe("PDLM v1.0 Solo Dress Rehearsal — Full 15-Coach Competitive Season", () => {
  4   |   test("executes entire 15-coach Champions Reg Set M-D season: Creation Lock -> Draft/Queue/Snipe/AutoPick -> Sealed/Simultaneous OTS -> Indirect KOs/Disputes/RMV/Anti-Skew -> Trade Blindness/Waivers/Swiss Clinch/CSV", async ({
  5   |     browser,
  6   |     request,
  7   |   }) => {
  8   |     test.setTimeout(180_000);
  9   | 
  10  |     const ctxComm = await browser.newContext({
  11  |       viewport: { width: 1440, height: 900 },
  12  |     });
  13  |     const ctxCoachA = await browser.newContext({
  14  |       viewport: { width: 1440, height: 900 },
  15  |     });
  16  |     const ctxCoachB = await browser.newContext({
  17  |       viewport: { width: 1440, height: 900 },
  18  |     });
  19  |     const ctxCoComm = await browser.newContext({
  20  |       viewport: { width: 1440, height: 900 },
  21  |     });
  22  | 
  23  |     try {
  24  |       const pageComm = await ctxComm.newPage();
  25  |       const pageCoachA = await ctxCoachA.newPage();
  26  |       const pageCoachB = await ctxCoachB.newPage();
  27  |       const pageCoComm = await ctxCoComm.newPage();
  28  | 
  29  |       // Ensure bot personas are initialized before Phase 1 wizard login
  30  |       const baseSlug = `qa-staging-rehearsal-${Date.now()}`;
  31  |       const preSpawn = await request.post("/api/qa/spawn-coaches", {
  32  |         data: { count: 15, leagueSlug: `${baseSlug}-seed` },
  33  |       });
> 34  |       expect(preSpawn.ok()).toBe(true);
      |                             ^ Error: expect(received).toBe(expected) // Object.is equality
  35  | 
  36  |       expect(
  37  |         (
  38  |           await ctxComm.request.post("/api/qa/auth-switch", {
  39  |             data: { role: "playing_commissioner" },
  40  |           })
  41  |         ).ok()
  42  |       ).toBe(true);
  43  |       expect(
  44  |         (
  45  |           await ctxCoachA.request.post("/api/qa/auth-switch", {
  46  |             data: { role: "coach_a" },
  47  |           })
  48  |         ).ok()
  49  |       ).toBe(true);
  50  |       expect(
  51  |         (
  52  |           await ctxCoachB.request.post("/api/qa/auth-switch", {
  53  |             data: { role: "coach_b" },
  54  |           })
  55  |         ).ok()
  56  |       ).toBe(true);
  57  |       expect(
  58  |         (
  59  |           await ctxCoComm.request.post("/api/qa/auth-switch", {
  60  |             data: { role: "co_commissioner" },
  61  |           })
  62  |         ).ok()
  63  |       ).toBe(true);
  64  | 
  65  |       // ======================================================================
  66  |       // PHASE 1: 15-Coach Odd-Bye League Creation & SHA-256 Lock (QA-IMM-01)
  67  |       // ======================================================================
  68  |       await pageComm.goto("/en/leagues/create", { waitUntil: "networkidle" });
  69  |       await expect(pageComm.getByTestId("wizard-panel-1")).toBeVisible();
  70  |       await pageComm
  71  |         .getByTestId("input-league-name")
  72  |         .fill("PDLM 15-Coach Dress Rehearsal");
  73  |       await pageComm.getByTestId("wizard-next-button").click(); // -> Step 2 (League Size)
  74  |       await pageComm.getByTestId("input-coach-count").fill("15");
  75  |       await pageComm.getByTestId("input-max-roster-size").fill("10");
  76  |       await pageComm.getByTestId("wizard-next-button").click(); // -> Step 3 (Draft Mode)
  77  |       await pageComm.getByTestId("mode-card-point_budget").click();
  78  |       await pageComm.getByTestId("input-point-budget-cap").fill("100");
  79  |       await pageComm.getByTestId("wizard-next-button").click(); // -> Step 4 (Season Format)
  80  |       await pageComm.getByTestId("wizard-next-button").click(); // -> Step 5 (Review)
  81  |       await pageComm.getByTestId("create-and-lock-button").click();
  82  | 
  83  |       await pageComm.waitForURL(/\/en\/leagues\/[0-9a-f-]+$/i, {
  84  |         timeout: 20_000,
  85  |       });
  86  |       await expect(pageComm.getByTestId("league-lock-badge")).toHaveText(
  87  |         "LOCKED"
  88  |       );
  89  |       await pageComm.getByTestId("verify-immutability-lock-btn").click();
  90  |       await expect(pageComm.getByTestId("lock-probe-result")).toContainText(
  91  |         "Blocked by PostgreSQL Trigger (55000)",
  92  |         { timeout: 10_000 }
  93  |       );
  94  | 
  95  |       // ======================================================================
  96  |       // PHASE 2: 15-Coach Live + Async Draft, Blindness, Snipe, Queue & BPA Timeout
  97  |       // ======================================================================
  98  |       const draftSlug = `${baseSlug}-draft`;
  99  |       const spawnDraftRes = await request.post("/api/qa/spawn-coaches", {
  100 |         data: {
  101 |           count: 15,
  102 |           leagueSlug: draftSlug,
  103 |           initDraftSession: true,
  104 |         },
  105 |       });
  106 |       expect(spawnDraftRes.ok()).toBe(true);
  107 |       const draftJson = (await spawnDraftRes.json()) as {
  108 |         leagueId: string;
  109 |         draftSessionId: string;
  110 |         spawnedCount: number;
  111 |         draftOrder: string[];
  112 |       };
  113 |       expect(draftJson.spawnedCount).toBe(15);
  114 |       expect(draftJson.draftOrder).toHaveLength(15);
  115 | 
  116 |       const draftPath = `/en/leagues/${draftJson.leagueId}/draft`;
  117 |       await pageCoachB.goto(draftPath, { waitUntil: "networkidle" });
  118 |       await pageCoachB.getByTestId("queue-species-incineroar").click();
  119 |       await expect(
  120 |         pageCoachB.getByTestId("queue-item-incineroar")
  121 |       ).toBeVisible();
  122 | 
  123 |       // Playing Commissioner checks draft room -> blind to Coach B's private queue
  124 |       await pageComm.goto(draftPath, { waitUntil: "networkidle" });
  125 |       await expect(pageComm.getByTestId("queue-item-incineroar")).toHaveCount(
  126 |         0
  127 |       );
  128 | 
  129 |       // Coach A drafts Incineroar (Pick #1) -> Coach B receives Snipe Alert & drafts Rillaboom (Pick #2)
  130 |       await pageCoachA.goto(draftPath, { waitUntil: "networkidle" });
  131 |       await pageCoachA.getByTestId("draft-species-incineroar").click();
  132 |       await expect(pageCoachB.getByTestId("snipe-alert-banner")).toBeVisible({
  133 |         timeout: 10_000,
  134 |       });
```