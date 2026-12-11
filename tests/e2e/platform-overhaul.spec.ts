import { expect, test } from "@playwright/test";

test.describe("Platform Overhaul — Role Nav, 5-Step Wizard, Invites, Draft Lobby, Pause/Async & Post-Draft Operations", () => {
  test("verifies role-aware nav, 5-step button-gated wizard, capped link + email invites, lobby start, pause/resume, Bo3 override & inverse waivers", async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);

    // 1. Logged-Out Navigation Visibility: only Overview & Sign In, zero league tabs, zero Format Registry
    const anonCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const anonPage = await anonCtx.newPage();
      await anonPage.goto("/en", { waitUntil: "networkidle" });
      await expect(anonPage.getByTestId("public-landing-page")).toBeVisible();
      await expect(anonPage.getByTestId("nav-item-home")).toBeVisible();
      await expect(anonPage.getByTestId("nav-item-sign-in")).toBeVisible();
      await expect(anonPage.getByTestId("nav-item-hub")).toHaveCount(0);
      await expect(anonPage.getByTestId("nav-item-matches")).toHaveCount(0);
      await expect(anonPage.getByTestId("nav-item-standings")).toHaveCount(0);
      await expect(anonPage.getByTestId("nav-item-admin")).toHaveCount(0);
    } finally {
      await anonCtx.close();
    }

    // Ensure fresh seeded state before testing 0-league onboarding vs active league roles
    const resetRes = await request.post("/api/qa/reset");
    expect(resetRes.ok()).toBe(true);

    // 2. Logged-In 0-League User (`spectator` with 0 memberships): Onboarding Screen, zero league tabs
    const zeroLeagueCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      expect(
        (
          await zeroLeagueCtx.request.post("/api/qa/auth-switch", {
            data: { role: "spectator" },
          })
        ).ok()
      ).toBe(true);

      const page = await zeroLeagueCtx.newPage();
      await page.goto("/en", { waitUntil: "networkidle" });
      await expect(page.getByTestId("onboarding-home-banner")).toBeVisible();
      await expect(page.getByTestId("create-league-cta")).toBeVisible();
      await expect(page.getByTestId("onboarding-join-form")).toBeVisible();
      await expect(page.getByTestId("nav-item-create-league")).toBeVisible();
      await expect(page.getByTestId("nav-item-join-league")).toBeVisible();
      await expect(page.getByTestId("nav-item-hub")).toHaveCount(0);
      await expect(page.getByTestId("nav-item-admin")).toHaveCount(0);
    } finally {
      await zeroLeagueCtx.close();
    }

    // 3. 5-Step Button-Gated Wizard, Async 7-Day League Creation, Capped Link + Email Invite & Draft Room Controls
    const commCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const coachACtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const coachBCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });

    try {
      expect(
        (
          await commCtx.request.post("/api/qa/auth-switch", {
            data: { role: "playing_commissioner" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await coachACtx.request.post("/api/qa/auth-switch", {
            data: { role: "coach_a" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await coachBCtx.request.post("/api/qa/auth-switch", {
            data: { role: "coach_b" },
          })
        ).ok()
      ).toBe(true);

      const commPage = await commCtx.newPage();
      await commPage.goto("/en/leagues/create", { waitUntil: "networkidle" });
      await expect(commPage.getByTestId("wizard-panel-1")).toBeVisible();

      // Verify zero snake_case enum tokens rendered in Step 1 visible text
      const step1Text = await commPage.locator("main").innerText();
      expect(step1Text).not.toMatch(/\b(champions_reg_md|sv_reg_h|point_budget|single_round_robin)\b/);

      // Step 1: Reg M-D + Reg H both present, Next blocked until League Name entered
      await expect(commPage.getByTestId("input-regulation-select")).toContainText(
        "Regulation Set M-D"
      );
      await expect(commPage.getByTestId("wizard-next-button")).toBeDisabled();
      await commPage
        .getByTestId("input-league-name")
        .fill(`Async Overhaul Cup ${Date.now()}`);
      await commPage.getByTestId("wizard-next-button").click();
      await expect(commPage.getByTestId("wizard-panel-2")).toBeVisible();

      // Step 2: 2 Coaches, dynamic bounds, zero special slot caps
      await commPage.getByTestId("input-coach-count").fill("2");
      await commPage.getByTestId("input-max-roster-size").fill("6");
      await commPage.getByTestId("wizard-next-button").click();
      await expect(commPage.getByTestId("wizard-panel-3")).toBeVisible();

      // Step 3: Draft Mode Selection + Async Pacing 7-Day Cap + zero snake_case
      const step3Text = await commPage.getByTestId("wizard-panel-3").innerText();
      expect(step3Text).toContain("Point-Buy Draft");
      expect(step3Text).toContain("Tiered Pool Draft");
      expect(step3Text).toContain("Auction Draft");
      expect(step3Text).not.toMatch(/\b(point_budget|tier_slot|single_round_robin)\b/);

      await commPage.getByTestId("pacing-async-btn").click();
      await expect(commPage.getByTestId("wizard-panel-3")).toContainText(
        "7-Calendar-Day (168-Hour) Hard Deadline"
      );
      await commPage.getByTestId("wizard-next-button").click();
      await expect(commPage.getByTestId("wizard-panel-4")).toBeVisible();

      // Step 4: Season Format & Playoffs (Best-of-3 locked)
      const step4Text = await commPage.getByTestId("wizard-panel-4").innerText();
      expect(step4Text).toContain("Single Round-Robin");
      expect(step4Text).toContain("Best-of-3 (Bo3)");
      expect(step4Text).not.toMatch(/\b(single_round_robin|double_round_robin|custom_weeks)\b/);
      await commPage.getByTestId("wizard-next-button").click();
      await expect(commPage.getByTestId("wizard-panel-5")).toBeVisible();

      // Step 5: Create League -> redirects to League Hub
      await commPage.getByTestId("create-and-lock-button").click();
      await commPage.waitForURL(/\/en\/leagues\/[0-9a-f-]+$/i, {
        timeout: 20_000,
      });

      const createdLeagueUrl = commPage.url();
      const leagueId = createdLeagueUrl.split("/leagues/")[1].split("/")[0];

      // Commissioner sees League Settings, NOT Format Registry
      await expect(commPage.getByTestId("nav-item-settings")).toBeVisible();
      await expect(commPage.getByTestId("nav-item-admin")).toHaveCount(0);

      // Verify capped invite link has maxUses = 1 (`0 / 1 Used`)
      await expect(commPage.getByTestId("link-invite-usage")).toContainText(
        "0 / 1 Used"
      );
      const linkToken = (
        await commPage.getByTestId("league-invite-token").textContent()
      )?.trim();
      expect(linkToken).toBeTruthy();

      // Send direct email invite to coach_a (`bot_05@pdlm.local`)
      await commPage.getByTestId("input-invite-email").fill("bot_05@pdlm.local");
      await commPage.getByTestId("send-email-invite-btn").click();
      await expect(
        commPage.getByTestId("invite-action-feedback")
      ).toContainText("bot_05@pdlm.local", { timeout: 10_000 });

      // Coach A accepts pending email invite on /en & completes onboarding
      const coachAPage = await coachACtx.newPage();
      await coachAPage.goto("/en", { waitUntil: "networkidle" });
      await expect(
        coachAPage.getByTestId("pending-email-invites")
      ).toBeVisible();
      await coachAPage.locator('[data-testid^="accept-email-invite-"]').first().click();
      await coachAPage.waitForURL(/\/en\/join\//, { timeout: 10_000 });

      await expect(
        coachAPage.getByTestId("coach-onboarding-form")
      ).toBeVisible();
      await coachAPage
        .getByTestId("input-onboarding-team-name")
        .fill("Cobalt Rillabooms");
      await coachAPage.getByTestId("submit-join-onboarding-btn").click();
      await coachAPage.waitForURL(new RegExp(`/en/leagues/${leagueId}$`), {
        timeout: 15_000,
      });

      // Coach A (non-commissioner) must NOT see League Settings or Format Registry
      await expect(coachAPage.getByTestId("league-switcher")).toBeVisible();
      await expect(coachAPage.getByTestId("nav-item-settings")).toHaveCount(0);
      await expect(coachAPage.getByTestId("nav-item-admin")).toHaveCount(0);

      // Coach B attempts to redeem capped link token -> rejected because 2/2 seats filled
      const coachBPage = await coachBCtx.newPage();
      await coachBPage.goto(`/en/join/${linkToken}`, {
        waitUntil: "networkidle",
      });
      await expect(
        coachBPage.getByTestId("invite-invalid-banner")
      ).toBeVisible();

      // Commissioner visits Draft Lobby, starts randomized draft -> Async 7-day cap + Pause/Resume
      await commPage.goto(`/en/leagues/${leagueId}/draft/lobby`, {
        waitUntil: "networkidle",
      });
      await expect(
        commPage.getByTestId("lobby-seat-occupancy")
      ).toContainText("2 / 2");
      await commPage.getByTestId("start-randomized-draft-btn").click();
      await commPage.waitForURL(new RegExp(`/en/leagues/${leagueId}/draft$`), {
        timeout: 15_000,
      });

      await expect(
        commPage.getByTestId("async-hard-deadline-badge")
      ).toBeVisible();
      await expect(
        commPage.getByTestId("draft-pause-resume-btn")
      ).toContainText("Pause Draft");
      await commPage.getByTestId("draft-pause-resume-btn").click();
      await expect(
        commPage.getByTestId("draft-pause-resume-btn")
      ).toContainText("Resume Draft", { timeout: 10_000 });
      await commPage.getByTestId("draft-pause-resume-btn").click();
      await expect(
        commPage.getByTestId("draft-pause-resume-btn")
      ).toContainText("Pause Draft", { timeout: 10_000 });
    } finally {
      await commCtx.close();
      await coachACtx.close();
      await coachBCtx.close();
    }

    // 4. Platform Admin sees Format Registry + Bo3 Override + Inverse Standings Waivers
    const adminCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const coCommCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      expect(
        (
          await adminCtx.request.post("/api/qa/auth-switch", {
            data: { role: "platform_admin" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await coCommCtx.request.post("/api/qa/auth-switch", {
            data: { role: "co_commissioner" },
          })
        ).ok()
      ).toBe(true);

      const spawnRes = await request.post("/api/qa/spawn-coaches", {
        data: {
          count: 8,
          leagueSlug: `qa-overhaul-season-${Date.now()}`,
          initSeasonFixture: true,
        },
      });
      expect(spawnRes.ok()).toBe(true);
      const { leagueId: seasonLeagueId } = (await spawnRes.json()) as {
        leagueId: string;
      };

      const adminPage = await adminCtx.newPage();
      await adminPage.goto(`/en/leagues/${seasonLeagueId}`, {
        waitUntil: "networkidle",
      });
      await expect(adminPage.getByTestId("nav-item-admin")).toBeVisible();

      // Uninvolved co_commissioner verifies Inverse Standings Waiver priority & Bo3 Override
      const coCommPage = await coCommCtx.newPage();
      await coCommPage.goto(`/en/leagues/${seasonLeagueId}/trades`, {
        waitUntil: "networkidle",
      });
      await expect(
        coCommPage.getByTestId("waiver-priority-order")
      ).toBeVisible();

      await coCommPage.goto(`/en/leagues/${seasonLeagueId}/standings`, {
        waitUntil: "networkidle",
      });
      await expect(coCommPage.getByTestId("standings-table")).toBeVisible();
      const overrideToggle = coCommPage
        .locator('[data-testid^="toggle-override-btn-"]')
        .first();
      await expect(overrideToggle).toBeVisible();
      await overrideToggle.click();

      const justifyInput = coCommPage
        .locator('[data-testid^="override-justification-"]')
        .first();
      await justifyInput.fill(
        "Uninvolved commissioner resolved Bo3 confirmation timeout."
      );
      await coCommPage
        .locator('[data-testid^="submit-override-btn-"]')
        .first()
        .click();
      await expect(
        coCommPage.getByTestId("match-report-feedback")
      ).toContainText("Commissioner override applied", { timeout: 10_000 });
    } finally {
      await adminCtx.close();
      await coCommCtx.close();
    }
  });
});
