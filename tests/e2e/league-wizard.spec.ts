import { expect, test } from "@playwright/test";

test.describe("QA-IMM-01: 8-Step League Wizard & Cryptographic Ruleset Immutability Lock", () => {
  test("creates and locks a 15-coach league and rejects post-lock config mutations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Authenticate with a genuine Supabase Auth JWT via Staging QA Harness
    const switchResponse = await page.request.post("/api/qa/auth-switch", {
      data: { role: "playing_commissioner" },
    });
    expect(switchResponse.ok()).toBe(true);

    // 2. Open the 8-Step League Creation Wizard
    await page.goto("/en/leagues/new", { waitUntil: "networkidle" });
    await expect(page.getByTestId("wizard-panel-1")).toBeVisible();

    // Step 1 -> Step 2 (confirm Regulation Set M-D selected by default)
    await expect(page.getByTestId("input-regulation-code")).toHaveValue(
      "champions_reg_md"
    );
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-2")).toBeVisible();

    // Step 2 -> Step 3
    await page.getByTestId("input-conference-count").fill("1");
    await page.getByTestId("input-division-count").fill("3");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-3")).toBeVisible();

    // Step 3 -> Step 4 (Point Budget 100, Max Roster 10)
    await page.getByTestId("input-point-budget-cap").fill("100");
    await page.getByTestId("input-min-roster-size").fill("8");
    await page.getByTestId("input-max-roster-size").fill("10");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-4")).toBeVisible();

    // Step 4 -> Step 5 (15-coach odd-bye league)
    await page.getByTestId("input-planned-coach-count").fill("15");
    await expect(page.getByTestId("odd-coach-bye-badge")).toBeVisible();
    await expect(page.getByTestId("odd-coach-bye-badge")).toContainText(
      "15 COACHES"
    );
    await page.getByTestId("input-odd-coach-bye").selectOption("rotate_bye_round");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-5")).toBeVisible();

    // Verify Step 3 pool math passes for 15 × 10 = 150 <= 200 if revisited
    await page.getByTestId("wizard-step-3").click();
    await expect(page.getByTestId("pool-math-banner")).toContainText(
      "150 required / 200 legal species"
    );
    await page.getByTestId("wizard-step-5").click();

    // Step 5 -> Step 6
    await page.getByTestId("input-regular-rounds").fill("7");
    await page.getByTestId("input-match-format").selectOption("bo3");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-6")).toBeVisible();

    // Step 6 -> Step 7
    await page.getByTestId("input-scoring-model").selectOption("weighted_bo3");
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-7")).toBeVisible();

    // Step 7 -> Step 8 (Playing Commissioner checked)
    await expect(
      page.getByTestId("input-is-playing-commissioner")
    ).toBeChecked();
    await page.getByTestId("wizard-next-button").click();
    await expect(page.getByTestId("wizard-panel-8")).toBeVisible();

    // Step 8: Enter 15-coach league identity + low-contrast color #222222 -> clamped >= 4.5:1
    const uniqueSlug = `qa-15-coach-${Date.now()}`;
    await page.getByTestId("input-league-name").fill("QA 15-Coach Champions League");
    await page.getByTestId("input-league-slug").fill(uniqueSlug);
    await page.getByTestId("input-accent-color").fill("#222222");

    const darkRatioText = await page.getByTestId("accent-dark-ratio").textContent();
    const lightRatioText = await page.getByTestId("accent-light-ratio").textContent();
    expect(darkRatioText).not.toContain("#222222"); // #222222 fails 4.5:1 on #0B0D12 so it must be clamped
    expect(lightRatioText).toContain("#222222");

    const previewHash = (
      await page.getByTestId("preview-ruleset-hash").textContent()
    )?.trim();
    expect(previewHash).toMatch(/^[a-f0-9]{64}$/);

    // 3. Create & Lock Ruleset
    await page.getByTestId("create-and-lock-button").click();
    await page.waitForURL(`**/en/leagues/${uniqueSlug}`, { timeout: 20_000 });

    // 4. Verify locked league page displays exact hash, LOCKED badge, 200-species snapshot, and audit entry
    await expect(page.getByTestId("league-lock-badge")).toContainText("LOCKED");
    const lockedAtText = (
      await page.getByTestId("locked-at-value").textContent()
    )?.trim();
    expect(lockedAtText).toBeTruthy();
    expect(lockedAtText).not.toBe("null");

    const storedHash = (
      await page.getByTestId("locked-ruleset-hash").textContent()
    )?.trim();
    expect(storedHash).toBe(previewHash);
    expect(await page.getByTestId("snapshot-species-count").textContent()).toBe(
      "200"
    );
    await expect(page.getByTestId("league-audit-list")).toContainText(
      "league_created_and_locked"
    );

    // 5. QA-IMM-01: Attempt post-lock config mutation and confirm PostgreSQL rejects with 55000
    await page.getByTestId("verify-immutability-lock-btn").click();
    const probeResult = page.getByTestId("lock-probe-result");
    await expect(probeResult).toBeVisible();
    await expect(probeResult).toContainText(
      "Blocked by PostgreSQL Trigger (55000)"
    );
    await expect(probeResult).toContainText("League ruleset is locked");

    // Reload and confirm ruleset_hash remained unchanged
    await page.reload({ waitUntil: "networkidle" });
    expect(
      (await page.getByTestId("locked-ruleset-hash").textContent())?.trim()
    ).toBe(previewHash);
  });
});
