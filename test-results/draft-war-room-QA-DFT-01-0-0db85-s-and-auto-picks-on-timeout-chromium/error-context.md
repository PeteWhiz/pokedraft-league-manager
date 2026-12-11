# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: draft-war-room.spec.ts >> QA-DFT-01..04: 15-Coach Draft War Room, RLS Blindness, Snipe Alerts & Timeout Auto-Pick >> executes live picks, triggers Realtime snipe alert, enforces RLS queue blindness, and auto-picks on timeout
- Location: tests\e2e\draft-war-room.spec.ts:4:3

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
  3   | test.describe("QA-DFT-01..04: 15-Coach Draft War Room, RLS Blindness, Snipe Alerts & Timeout Auto-Pick", () => {
  4   |   test("executes live picks, triggers Realtime snipe alert, enforces RLS queue blindness, and auto-picks on timeout", async ({
  5   |     browser,
  6   |     request,
  7   |   }) => {
  8   |     const leagueSlug = `qa-staging-dft-${Date.now()}`;
  9   | 
  10  |     // 1. Spawn 15 real Supabase Auth coaches + live 15-coach odd-bye draft session
  11  |     const spawnRes = await request.post("/api/qa/spawn-coaches", {
  12  |       data: {
  13  |         count: 15,
  14  |         leagueSlug,
  15  |         initDraftSession: true,
  16  |       },
  17  |     });
> 18  |     expect(spawnRes.ok()).toBe(true);
      |                           ^ Error: expect(received).toBe(expected) // Object.is equality
  19  |     const spawnJson = (await spawnRes.json()) as {
  20  |       leagueId: string;
  21  |       draftSessionId: string;
  22  |       spawnedCount: number;
  23  |       draftOrder: string[];
  24  |     };
  25  |     expect(spawnJson.spawnedCount).toBe(15);
  26  |     expect(spawnJson.draftOrder).toHaveLength(15);
  27  | 
  28  |     const draftPath = `/en/leagues/${spawnJson.leagueId}/draft`;
  29  | 
  30  |     // Two isolated browser contexts: Context A (Playing Comm / Coach A) & Context B (Coach B)
  31  |     const ctxA = await browser.newContext({
  32  |       viewport: { width: 1440, height: 900 },
  33  |     });
  34  |     const ctxB = await browser.newContext({
  35  |       viewport: { width: 1440, height: 900 },
  36  |     });
  37  | 
  38  |     try {
  39  |       const pageA = await ctxA.newPage();
  40  |       const pageB = await ctxB.newPage();
  41  | 
  42  |       // 2. Context B signs in as Coach B (Pick #2), queues Incineroar (#1) & Rillaboom (#2)
  43  |       const switchB = await ctxB.request.post("/api/qa/auth-switch", {
  44  |         data: { role: "coach_b" },
  45  |       });
  46  |       expect(switchB.ok()).toBe(true);
  47  | 
  48  |       await pageB.goto(draftPath, { waitUntil: "networkidle" });
  49  |       await expect(pageB.getByTestId("draft-broadcast-ticker")).toBeVisible();
  50  |       await expect(pageB.getByTestId("draft-broadcast-ticker")).toContainText(
  51  |         "15 COACHES"
  52  |       );
  53  | 
  54  |       await pageB.getByTestId("queue-species-incineroar").click();
  55  |       await expect(pageB.getByTestId("queue-item-incineroar")).toBeVisible();
  56  |       await pageB.getByTestId("queue-species-rillaboom").click();
  57  |       await expect(pageB.getByTestId("queue-item-rillaboom")).toBeVisible();
  58  | 
  59  |       // 3. Context A signs in as Playing Commissioner -> verify RLS Queue Blindness (0 visible rows)
  60  |       const switchComm = await ctxA.request.post("/api/qa/auth-switch", {
  61  |         data: { role: "playing_commissioner" },
  62  |       });
  63  |       expect(switchComm.ok()).toBe(true);
  64  | 
  65  |       await pageA.goto(draftPath, { waitUntil: "networkidle" });
  66  |       await expect(pageA.getByTestId("empty-queue-message")).toBeVisible();
  67  |       await expect(pageA.getByTestId("queue-item-incineroar")).toHaveCount(0);
  68  | 
  69  |       // 4. Context A switches to Coach A (Pick #1 on the clock) and drafts Incineroar
  70  |       const switchA = await ctxA.request.post("/api/qa/auth-switch", {
  71  |         data: { role: "coach_a" },
  72  |       });
  73  |       expect(switchA.ok()).toBe(true);
  74  | 
  75  |       await pageA.reload({ waitUntil: "networkidle" });
  76  |       await expect(pageA.getByTestId("on-clock-badge")).toContainText(
  77  |         "YOUR TURN"
  78  |       );
  79  | 
  80  |       await pageA.getByTestId("draft-species-incineroar").click();
  81  | 
  82  |       // Verify Pick #1 committed, budget 100 -> 80, Synergy updated, turn moved to #2
  83  |       await expect(pageA.getByTestId("coach-remaining-budget")).toContainText(
  84  |         "80 PTS",
  85  |         { timeout: 10_000 }
  86  |       );
  87  |       await expect(pageA.getByTestId("war-room-error")).toHaveCount(0);
  88  |       await expect(pageA.getByTestId("synergy-roster-count")).toContainText(
  89  |         "1 DRAFTED"
  90  |       );
  91  |       await expect(pageA.getByTestId("ticker-pick-counter")).toContainText(
  92  |         "R1 · #2/150"
  93  |       );
  94  | 
  95  |       // 5. Verify Context B receives real-time Snipe Alert for Incineroar & queue compacts
  96  |       await expect(pageB.getByTestId("snipe-alert-banner")).toBeVisible({
  97  |         timeout: 10_000,
  98  |       });
  99  |       await expect(pageB.getByTestId("snipe-alert-banner")).toContainText(
  100 |         "Incineroar"
  101 |       );
  102 |       await expect(pageB.getByTestId("queue-item-incineroar")).toHaveCount(0);
  103 |       await expect(pageB.getByTestId("on-clock-badge")).toContainText(
  104 |         "YOUR TURN"
  105 |       );
  106 | 
  107 |       // 6. Coach B drafts Rillaboom (Pick #2) -> advances to Pick #3 (Playing Commissioner)
  108 |       await pageB.getByTestId("draft-species-rillaboom").click();
  109 |       await expect(pageB.getByTestId("coach-remaining-budget")).toContainText(
  110 |         "81 PTS"
  111 |       );
  112 |       await expect(pageB.getByTestId("ticker-pick-counter")).toContainText(
  113 |         "R1 · #3/150"
  114 |       );
  115 | 
  116 |       // 7. Playing Commissioner (Pick #3) queues Charizard-Mega-Y, time-travels -15m, and triggers timeout auto-pick
  117 |       const switchCommBack = await ctxA.request.post("/api/qa/auth-switch", {
  118 |         data: { role: "playing_commissioner" },
```