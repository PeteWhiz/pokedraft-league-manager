import { expect, test } from "@playwright/test";

test.describe("QA-IMM-01: 5-Step Button-Gated League Wizard & Ruleset Immutability Lock", () => {
  test("creates and locks a 15-coach league via the 5-step wizard and rejects post-lock mutations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Authenticate with a genuine Supabase Auth JWT via Staging QA Harness
    const switchResponse = await page.request.post("/api/qa/auth-switch", {
      data: { role: "playing_commissioner" },
    });
    expect(switchResponse.ok()).toBe(true);

    // 2. Open the 5-Step League Creation Wizard
    await page.goto("/en/leagues/new", { waitUntil: "networkidle" });
    await expect(page.getByTestId("wizard-panel-1")).toBeVisible();

    // Non-clickable step header indicators: Step 3 cannot be clicked to skip ahead
    const step3HeaderTag = await page
      .getByTestId("wizard-step-3")
      .evaluate((el) => el.tagName.toLowerCase());
    expect(step3HeaderTag).toBe("li");

    // Step 1: Regulation Set M-D selected by default, Name required
    await expect(page.getByTestId("input-league-name")).toHaveValue("");
    await expect(page.getByTestId("wizard-next-button")).toBeDisabled();
    await expect(page.getByTestId("input-regulation-select")).toContainText(
      "Regulation Set M-D"
    );

    const uniqueName = `QA 15-Coach Champions League ${Date.now()}`;
    await page.getByTestId("input-league-name").fill(uniqueName);
    await expect(page.getByTestId("wizard-next-button")).toBeEnabled();
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-2")).toBeVisible();

    // Step 2: 15 coaches -> dynamic roster bounds computed, zero special slot caps
    await page.getByTestId("input-coach-count").fill("15");
    await expect(page.getByTestId("dynamic-bounds-banner")).toContainText("13");
    await expect(page.locator("body")).not.toContainText(/Tera Captain Cap/i);
    await expect(page.locator("body")).not.toContainText(/Mega Slot Cap/i);
    await page.getByTestId("input-max-roster-size").fill("10");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-3")).toBeVisible();

    // Verify Back button retains Step 2 state
    await page.getByTestId("wizard-back-button").click();
    await expect(page.getByTestId("wizard-panel-2")).toBeVisible();
    await expect(page.getByTestId("input-coach-count")).toHaveValue("15");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-3")).toBeVisible();

    // Step 3: Draft Mode Selection (Point-Buy Draft + Automated Order + Live Pacing)
    await page.getByTestId("mode-card-point_budget").click();
    await page.getByTestId("input-point-budget-cap").fill("100");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-4")).toBeVisible();

    // Step 4: Season Format & Playoffs (Best-of-3 locked)
    await expect(page.getByTestId("wizard-panel-4")).toContainText(
      "Best-of-3 (Bo3)"
    );
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-5")).toBeVisible();

    // Step 5: Review & Create -> Redirects to League Hub
    await page.getByTestId("create-and-lock-button").click();
    await page.waitForURL(/\/en\/leagues\/[0-9a-f-]+$/i, { timeout: 20_000 });

    // 4. Verify locked League Hub displays ruleset verification & immutability probe
    await expect(page.getByTestId("league-lock-badge")).toContainText("LOCKED");
    const storedHash = (
      await page.getByTestId("locked-ruleset-hash").textContent()
    )?.trim();
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(await page.getByTestId("snapshot-species-count").textContent()).toBe(
      "200"
    );

    // 5. QA-IMM-01: Attempt post-lock config mutation and confirm PostgreSQL rejects with 55000
    await page.getByTestId("verify-immutability-lock-btn").click();
    const probeResult = page.getByTestId("lock-probe-result");
    await expect(probeResult).toBeVisible();
    await expect(probeResult).toContainText(
      "Blocked by PostgreSQL Trigger (55000)"
    );
    await expect(probeResult).toContainText("League ruleset is locked");

    await page.reload({ waitUntil: "networkidle" });
    expect(
      (await page.getByTestId("locked-ruleset-hash").textContent())?.trim()
    ).toBe(storedHash);
  });
});
