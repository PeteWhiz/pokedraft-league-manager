# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: matchup-ots-scheduling.spec.ts >> QA-TS-01..05 & QA-SCH-01..06: Matchup Hub, Sealed OTS Gate, When2Meet & Dispute Audit >> enforces OTS blindness until dual lock, renders Combined Speed Tier, locks mutual When2Meet overlap, and audits dispute inspection
- Location: tests\e2e\matchup-ots-scheduling.spec.ts:4:3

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
  3   | test.describe("QA-TS-01..05 & QA-SCH-01..06: Matchup Hub, Sealed OTS Gate, When2Meet & Dispute Audit", () => {
  4   |   test("enforces OTS blindness until dual lock, renders Combined Speed Tier, locks mutual When2Meet overlap, and audits dispute inspection", async ({
  5   |     browser,
  6   |     request,
  7   |   }) => {
  8   |     const leagueSlug = `qa-staging-ots-${Date.now()}`;
  9   | 
  10  |     // 1. Spawn 8 coaches + Match 1 (Playing Comm vs Coach B) + Match 2 (Disputed match)
  11  |     const spawnRes = await request.post("/api/qa/spawn-coaches", {
  12  |       data: {
  13  |         count: 8,
  14  |         leagueSlug,
  15  |         initMatchFixture: true,
  16  |       },
  17  |     });
> 18  |     expect(spawnRes.ok()).toBe(true);
      |                           ^ Error: expect(received).toBe(expected) // Object.is equality
  19  | 
  20  |     const spawnJson = (await spawnRes.json()) as {
  21  |       leagueId: string;
  22  |       matchFixture: {
  23  |         matchId: string;
  24  |         disputedMatchId: string;
  25  |         disputeId: string;
  26  |         commPokepaste: string;
  27  |         coachBPokepaste: string;
  28  |       };
  29  |     };
  30  |     expect(spawnJson.matchFixture).toBeTruthy();
  31  | 
  32  |     const { matchId, disputedMatchId, commPokepaste, coachBPokepaste } =
  33  |       spawnJson.matchFixture;
  34  |     const matchPath = `/en/leagues/${spawnJson.leagueId}/matches/${matchId}`;
  35  |     const disputedMatchPath = `/en/leagues/${spawnJson.leagueId}/matches/${disputedMatchId}`;
  36  | 
  37  |     const ctxA = await browser.newContext({
  38  |       viewport: { width: 1440, height: 900 },
  39  |     });
  40  |     const ctxB = await browser.newContext({
  41  |       viewport: { width: 1440, height: 900 },
  42  |     });
  43  | 
  44  |     try {
  45  |       const pageA = await ctxA.newPage();
  46  |       const pageB = await ctxB.newPage();
  47  | 
  48  |       // 2. Coach B opens Match 1, submits & locks valid 6-Pokémon Pokepaste -> SEALED
  49  |       const switchB = await ctxB.request.post("/api/qa/auth-switch", {
  50  |         data: { role: "coach_b" },
  51  |       });
  52  |       expect(switchB.ok()).toBe(true);
  53  | 
  54  |       await pageB.goto(matchPath, { waitUntil: "networkidle" });
  55  |       await expect(pageB.getByTestId("ots-sealed-banner")).toBeVisible();
  56  | 
  57  |       await pageB.getByTestId("ots-pokepaste-input").fill(coachBPokepaste);
  58  |       await expect(pageB.getByTestId("ots-validation-pass")).toBeVisible();
  59  |       await pageB.getByTestId("lock-ots-button").click();
  60  | 
  61  |       await expect(pageB.getByTestId("caller-ots-locked-badge")).toBeVisible({
  62  |         timeout: 10_000,
  63  |       });
  64  |       await expect(pageB.getByTestId("ots-opponent-sealed")).toBeVisible();
  65  | 
  66  |       // 3. Playing Commissioner (Coach A) opens Match 1 -> MUST BE BLIND to Coach B's locked OTS!
  67  |       const switchComm = await ctxA.request.post("/api/qa/auth-switch", {
  68  |         data: { role: "playing_commissioner" },
  69  |       });
  70  |       expect(switchComm.ok()).toBe(true);
  71  | 
  72  |       await pageA.goto(matchPath, { waitUntil: "networkidle" });
  73  |       await expect(pageA.getByTestId("ots-sealed-banner")).toBeVisible();
  74  |       await expect(pageA.getByTestId("ots-opponent-sealed")).toBeVisible();
  75  |       await expect(pageA.getByTestId("combined-speed-tier")).toHaveCount(0);
  76  | 
  77  |       // 4. Playing Commissioner submits & locks own 6-Pokémon Pokepaste -> Simultaneous Reveal triggers!
  78  |       await pageA.getByTestId("ots-pokepaste-input").fill(commPokepaste);
  79  |       await expect(pageA.getByTestId("ots-validation-pass")).toBeVisible();
  80  |       await pageA.getByTestId("lock-ots-button").click();
  81  | 
  82  |       await expect(pageA.getByTestId("ots-revealed-banner")).toBeVisible({
  83  |         timeout: 10_000,
  84  |       });
  85  |       await expect(pageA.getByTestId("ots-opponent-revealed")).toContainText(
  86  |         "Metagross-Mega"
  87  |       );
  88  | 
  89  |       // Combined Head-to-Head Speed Tier ladder renders 12 Pokémon rows
  90  |       await expect(pageA.getByTestId("combined-speed-tier")).toBeVisible();
  91  |       await expect(pageA.getByTestId("speed-tier-row")).toHaveCount(12);
  92  | 
  93  |       // Reload Coach B and verify Coach B also sees revealed OTS + 12-Pokémon Speed Tier
  94  |       await pageB.reload({ waitUntil: "networkidle" });
  95  |       await expect(pageB.getByTestId("ots-revealed-banner")).toBeVisible();
  96  |       await expect(pageB.getByTestId("ots-opponent-revealed")).toContainText(
  97  |         "Charizard-Mega-Y"
  98  |       );
  99  | 
  100 |       // 5. When2Meet Mutual Overlap + Lock Match Time + .ics Download (QA-SCH-01..06)
  101 |       await pageB.getByTestId("toggle-slot-2").click();
  102 |       await pageB.getByTestId("save-availability-btn").click();
  103 |       await expect(pageB.getByTestId("match-activity-log-list")).toContainText(
  104 |         "availability_submitted"
  105 |       );
  106 | 
  107 |       await pageA.reload({ waitUntil: "networkidle" });
  108 |       await pageA.getByTestId("toggle-slot-2").click();
  109 |       await pageA.getByTestId("save-availability-btn").click();
  110 | 
  111 |       await expect(pageA.getByTestId("mutual-overlap-count")).toContainText("1");
  112 |       await expect(pageA.getByTestId("mutual-overlap-slot")).toBeVisible();
  113 | 
  114 |       await pageA.getByTestId("lock-match-time-btn").click();
  115 |       await expect(pageA.getByTestId("locked-schedule-badge")).toBeVisible({
  116 |         timeout: 10_000,
  117 |       });
  118 |       await expect(pageA.getByTestId("download-ics-btn")).toBeVisible();
```