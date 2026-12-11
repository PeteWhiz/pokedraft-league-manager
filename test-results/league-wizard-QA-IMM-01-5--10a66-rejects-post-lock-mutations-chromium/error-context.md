# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: league-wizard.spec.ts >> QA-IMM-01: 5-Step Button-Gated League Wizard & Ruleset Immutability Lock >> creates and locks a 15-coach league via the 5-step wizard and rejects post-lock mutations
- Location: tests\e2e\league-wizard.spec.ts:4:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | 
  3  | test.describe("QA-IMM-01: 5-Step Button-Gated League Wizard & Ruleset Immutability Lock", () => {
  4  |   test("creates and locks a 15-coach league via the 5-step wizard and rejects post-lock mutations", async ({
  5  |     page,
  6  |   }) => {
  7  |     await page.setViewportSize({ width: 1440, height: 900 });
  8  | 
  9  |     // 1. Authenticate with a genuine Supabase Auth JWT via Staging QA Harness
  10 |     const switchResponse = await page.request.post("/api/qa/auth-switch", {
  11 |       data: { role: "playing_commissioner" },
  12 |     });
> 13 |     expect(switchResponse.ok()).toBe(true);
     |                                 ^ Error: expect(received).toBe(expected) // Object.is equality
  14 | 
  15 |     // 2. Open the 5-Step League Creation Wizard
  16 |     await page.goto("/en/leagues/new", { waitUntil: "networkidle" });
  17 |     await expect(page.getByTestId("wizard-panel-1")).toBeVisible();
  18 | 
  19 |     // Non-clickable step header indicators: Step 3 cannot be clicked to skip ahead
  20 |     const step3HeaderTag = await page
  21 |       .getByTestId("wizard-step-3")
  22 |       .evaluate((el) => el.tagName.toLowerCase());
  23 |     expect(step3HeaderTag).toBe("li");
  24 | 
  25 |     // Step 1: Regulation Set M-D selected by default, Name required
  26 |     await expect(page.getByTestId("input-league-name")).toHaveValue("");
  27 |     await expect(page.getByTestId("wizard-next-button")).toBeDisabled();
  28 |     await expect(page.getByTestId("input-regulation-select")).toContainText(
  29 |       "Regulation Set M-D"
  30 |     );
  31 | 
  32 |     const uniqueName = `QA 15-Coach Champions League ${Date.now()}`;
  33 |     await page.getByTestId("input-league-name").fill(uniqueName);
  34 |     await expect(page.getByTestId("wizard-next-button")).toBeEnabled();
  35 |     await page.getByTestId("wizard-next-button").click();
  36 |     await expect(page.getByTestId("wizard-panel-2")).toBeVisible();
  37 | 
  38 |     // Step 2: 15 coaches -> dynamic roster bounds computed, zero special slot caps
  39 |     await page.getByTestId("input-coach-count").fill("15");
  40 |     await expect(page.getByTestId("dynamic-bounds-banner")).toContainText("13");
  41 |     await expect(page.locator("body")).not.toContainText(/Tera Captain Cap/i);
  42 |     await expect(page.locator("body")).not.toContainText(/Mega Slot Cap/i);
  43 |     await page.getByTestId("input-max-roster-size").fill("10");
  44 |     await page.getByTestId("wizard-next-button").click();
  45 |     await expect(page.getByTestId("wizard-panel-3")).toBeVisible();
  46 | 
  47 |     // Verify Back button retains Step 2 state
  48 |     await page.getByTestId("wizard-back-button").click();
  49 |     await expect(page.getByTestId("wizard-panel-2")).toBeVisible();
  50 |     await expect(page.getByTestId("input-coach-count")).toHaveValue("15");
  51 |     await page.getByTestId("wizard-next-button").click();
  52 |     await expect(page.getByTestId("wizard-panel-3")).toBeVisible();
  53 | 
  54 |     // Step 3: Draft Mode Selection (Point-Buy Draft + Automated Order + Live Pacing)
  55 |     await page.getByTestId("mode-card-point_budget").click();
  56 |     await page.getByTestId("input-point-budget-cap").fill("100");
  57 |     await page.getByTestId("wizard-next-button").click();
  58 |     await expect(page.getByTestId("wizard-panel-4")).toBeVisible();
  59 | 
  60 |     // Step 4: Season Format & Playoffs (Best-of-3 locked)
  61 |     await expect(page.getByTestId("wizard-panel-4")).toContainText(
  62 |       "Best-of-3 (Bo3)"
  63 |     );
  64 |     await page.getByTestId("wizard-next-button").click();
  65 |     await expect(page.getByTestId("wizard-panel-5")).toBeVisible();
  66 | 
  67 |     // Step 5: Review & Create -> Redirects to League Hub
  68 |     await page.getByTestId("create-and-lock-button").click();
  69 |     await page.waitForURL(/\/en\/leagues\/[0-9a-f-]+$/i, { timeout: 20_000 });
  70 | 
  71 |     // 4. Verify locked League Hub displays ruleset verification & immutability probe
  72 |     await expect(page.getByTestId("league-lock-badge")).toContainText("LOCKED");
  73 |     const storedHash = (
  74 |       await page.getByTestId("locked-ruleset-hash").textContent()
  75 |     )?.trim();
  76 |     expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
  77 |     expect(await page.getByTestId("snapshot-species-count").textContent()).toBe(
  78 |       "200"
  79 |     );
  80 | 
  81 |     // 5. QA-IMM-01: Attempt post-lock config mutation and confirm PostgreSQL rejects with 55000
  82 |     await page.getByTestId("verify-immutability-lock-btn").click();
  83 |     const probeResult = page.getByTestId("lock-probe-result");
  84 |     await expect(probeResult).toBeVisible();
  85 |     await expect(probeResult).toContainText(
  86 |       "Blocked by PostgreSQL Trigger (55000)"
  87 |     );
  88 |     await expect(probeResult).toContainText("League ruleset is locked");
  89 | 
  90 |     await page.reload({ waitUntil: "networkidle" });
  91 |     expect(
  92 |       (await page.getByTestId("locked-ruleset-hash").textContent())?.trim()
  93 |     ).toBe(storedHash);
  94 |   });
  95 | });
  96 | 
```