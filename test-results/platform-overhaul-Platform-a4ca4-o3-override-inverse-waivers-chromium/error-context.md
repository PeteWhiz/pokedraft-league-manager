# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform-overhaul.spec.ts >> Platform Overhaul — Role Nav, 5-Step Wizard, Invites, Draft Lobby, Pause/Async & Post-Draft Operations >> verifies role-aware nav, 5-step button-gated wizard, capped link + email invites, lobby start, pause/resume, Bo3 override & inverse waivers
- Location: tests\e2e\platform-overhaul.spec.ts:4:3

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
  3   | test.describe("Platform Overhaul — Role Nav, 5-Step Wizard, Invites, Draft Lobby, Pause/Async & Post-Draft Operations", () => {
  4   |   test("verifies role-aware nav, 5-step button-gated wizard, capped link + email invites, lobby start, pause/resume, Bo3 override & inverse waivers", async ({
  5   |     browser,
  6   |     request,
  7   |   }) => {
  8   |     test.setTimeout(150_000);
  9   | 
  10  |     // 1. Logged-Out Navigation Visibility: only Overview & Sign In, zero league tabs, zero Format Registry
  11  |     const anonCtx = await browser.newContext({
  12  |       viewport: { width: 1440, height: 900 },
  13  |     });
  14  |     try {
  15  |       const anonPage = await anonCtx.newPage();
  16  |       await anonPage.goto("/en", { waitUntil: "networkidle" });
  17  |       await expect(anonPage.getByTestId("public-landing-page")).toBeVisible();
  18  |       await expect(anonPage.getByTestId("nav-item-home")).toBeVisible();
  19  |       await expect(anonPage.getByTestId("nav-item-sign-in")).toBeVisible();
  20  |       await expect(anonPage.getByTestId("nav-item-hub")).toHaveCount(0);
  21  |       await expect(anonPage.getByTestId("nav-item-matches")).toHaveCount(0);
  22  |       await expect(anonPage.getByTestId("nav-item-standings")).toHaveCount(0);
  23  |       await expect(anonPage.getByTestId("nav-item-admin")).toHaveCount(0);
  24  |     } finally {
  25  |       await anonCtx.close();
  26  |     }
  27  | 
  28  |     // Ensure fresh seeded state before testing 0-league onboarding vs active league roles
  29  |     const resetRes = await request.post("/api/qa/reset");
> 30  |     expect(resetRes.ok()).toBe(true);
      |                           ^ Error: expect(received).toBe(expected) // Object.is equality
  31  | 
  32  |     // 2. Logged-In 0-League User (`spectator` with 0 memberships): Onboarding Screen, zero league tabs
  33  |     const zeroLeagueCtx = await browser.newContext({
  34  |       viewport: { width: 1440, height: 900 },
  35  |     });
  36  |     try {
  37  |       expect(
  38  |         (
  39  |           await zeroLeagueCtx.request.post("/api/qa/auth-switch", {
  40  |             data: { role: "spectator" },
  41  |           })
  42  |         ).ok()
  43  |       ).toBe(true);
  44  | 
  45  |       const page = await zeroLeagueCtx.newPage();
  46  |       await page.goto("/en", { waitUntil: "networkidle" });
  47  |       await expect(page.getByTestId("onboarding-home-banner")).toBeVisible();
  48  |       await expect(page.getByTestId("create-league-cta")).toBeVisible();
  49  |       await expect(page.getByTestId("onboarding-join-form")).toBeVisible();
  50  |       await expect(page.getByTestId("nav-item-create-league")).toBeVisible();
  51  |       await expect(page.getByTestId("nav-item-join-league")).toBeVisible();
  52  |       await expect(page.getByTestId("nav-item-hub")).toHaveCount(0);
  53  |       await expect(page.getByTestId("nav-item-admin")).toHaveCount(0);
  54  |     } finally {
  55  |       await zeroLeagueCtx.close();
  56  |     }
  57  | 
  58  |     // 3. 5-Step Button-Gated Wizard, Async 7-Day League Creation, Capped Link + Email Invite & Draft Room Controls
  59  |     const commCtx = await browser.newContext({
  60  |       viewport: { width: 1440, height: 900 },
  61  |     });
  62  |     const coachACtx = await browser.newContext({
  63  |       viewport: { width: 1440, height: 900 },
  64  |     });
  65  |     const coachBCtx = await browser.newContext({
  66  |       viewport: { width: 1440, height: 900 },
  67  |     });
  68  | 
  69  |     try {
  70  |       expect(
  71  |         (
  72  |           await commCtx.request.post("/api/qa/auth-switch", {
  73  |             data: { role: "playing_commissioner" },
  74  |           })
  75  |         ).ok()
  76  |       ).toBe(true);
  77  |       expect(
  78  |         (
  79  |           await coachACtx.request.post("/api/qa/auth-switch", {
  80  |             data: { role: "coach_a" },
  81  |           })
  82  |         ).ok()
  83  |       ).toBe(true);
  84  |       expect(
  85  |         (
  86  |           await coachBCtx.request.post("/api/qa/auth-switch", {
  87  |             data: { role: "coach_b" },
  88  |           })
  89  |         ).ok()
  90  |       ).toBe(true);
  91  | 
  92  |       const commPage = await commCtx.newPage();
  93  |       await commPage.goto("/en/leagues/create", { waitUntil: "networkidle" });
  94  |       await expect(commPage.getByTestId("wizard-panel-1")).toBeVisible();
  95  | 
  96  |       // Verify zero snake_case enum tokens rendered in Step 1 visible text
  97  |       const step1Text = await commPage.locator("main").innerText();
  98  |       expect(step1Text).not.toMatch(/\b(champions_reg_md|sv_reg_h|point_budget|single_round_robin)\b/);
  99  | 
  100 |       // Step 1: Reg M-D + Reg H both present, Next blocked until League Name entered
  101 |       await expect(commPage.getByTestId("input-regulation-select")).toContainText(
  102 |         "Regulation Set M-D"
  103 |       );
  104 |       await expect(commPage.getByTestId("wizard-next-button")).toBeDisabled();
  105 |       await commPage
  106 |         .getByTestId("input-league-name")
  107 |         .fill(`Async Overhaul Cup ${Date.now()}`);
  108 |       await commPage.getByTestId("wizard-next-button").click();
  109 |       await expect(commPage.getByTestId("wizard-panel-2")).toBeVisible();
  110 | 
  111 |       // Step 2: 2 Coaches, dynamic bounds, zero special slot caps
  112 |       await commPage.getByTestId("input-coach-count").fill("2");
  113 |       await commPage.getByTestId("input-max-roster-size").fill("6");
  114 |       await commPage.getByTestId("wizard-next-button").click();
  115 |       await expect(commPage.getByTestId("wizard-panel-3")).toBeVisible();
  116 | 
  117 |       // Step 3: Draft Mode Selection + Async Pacing 7-Day Cap + zero snake_case
  118 |       const step3Text = await commPage.getByTestId("wizard-panel-3").innerText();
  119 |       expect(step3Text).toContain("Point-Buy Draft");
  120 |       expect(step3Text).toContain("Tiered Pool Draft");
  121 |       expect(step3Text).toContain("Auction Draft");
  122 |       expect(step3Text).not.toMatch(/\b(point_budget|tier_slot|single_round_robin)\b/);
  123 | 
  124 |       await commPage.getByTestId("pacing-async-btn").click();
  125 |       await expect(commPage.getByTestId("wizard-panel-3")).toContainText(
  126 |         "7-Calendar-Day (168-Hour) Hard Deadline"
  127 |       );
  128 |       await commPage.getByTestId("wizard-next-button").click();
  129 |       await expect(commPage.getByTestId("wizard-panel-4")).toBeVisible();
  130 | 
```