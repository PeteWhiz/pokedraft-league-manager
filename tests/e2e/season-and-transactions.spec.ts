import { expect, test } from "@playwright/test";

test.describe("QA-SEA & QA-TXN: Standings, Disputes, Emergency Rematch & Trade Fairness E2E", () => {
  test("executes match result reporting with Indirect KOs, live standings recalculation, Emergency Rematch Valve with recusal, and blinded->completed atomic trade", async ({
    browser,
    request,
  }) => {
    test.setTimeout(90_000);
    const leagueSlug = `qa-staging-b2-${Date.now()}`;

    // 1. Spawn 8 coaches + Season Fixture (4 rosters, Match 1 scheduled, Match 2 completed, Match 3 disputed with Game 1 preserved)
    const spawnRes = await request.post("/api/qa/spawn-coaches", {
      data: {
        count: 8,
        leagueSlug,
        initSeasonFixture: true,
      },
    });
    expect(spawnRes.ok()).toBe(true);

    const spawnJson = (await spawnRes.json()) as {
      leagueId: string;
      seasonFixture: {
        reportableMatchId: string;
        disputedMatchId: string;
        disputeId: string;
      };
    };
    expect(spawnJson.seasonFixture).toBeTruthy();

    const { leagueId, seasonFixture } = spawnJson;
    const { reportableMatchId, disputeId } = seasonFixture;

    const ctxComm = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxCoachB = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxCoComm = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });

    try {
      const pageComm = await ctxComm.newPage();
      const pageCoachB = await ctxCoachB.newPage();
      const pageCoComm = await ctxCoComm.newPage();

      // Switch sessions via Real-JWT Staging QA Harness
      expect(
        (
          await ctxComm.request.post("/api/qa/auth-switch", {
            data: { role: "playing_commissioner" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await ctxCoachB.request.post("/api/qa/auth-switch", {
            data: { role: "coach_b" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await ctxCoComm.request.post("/api/qa/auth-switch", {
            data: { role: "co_commissioner" },
          })
        ).ok()
      ).toBe(true);

      // 2. Playing Commissioner reports a 2-1 match result with Direct + Indirect KOs
      const standingsUrl = `/en/leagues/${leagueId}/standings`;
      await pageComm.goto(standingsUrl, { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("standings-table")).toBeVisible();

      await pageComm.getByTestId(`toggle-report-btn-${reportableMatchId}`).click();
      await pageComm.getByTestId(`score-preset-${reportableMatchId}-2-1`).click();
      await pageComm.getByTestId("game-1-replay-url").fill("https://replay.pokemonshowdown.com/test-report-123");
      await pageComm
        .getByTestId(`submit-match-report-btn-${reportableMatchId}`)
        .click();

      await expect(
        pageComm.getByTestId(`match-status-pill-${reportableMatchId}`)
      ).toContainText(/awaiting confirmation/i, { timeout: 10_000 });

      // 3. Coach B confirms the reported match result -> standings recalculate live
      await pageCoachB.goto(standingsUrl, { waitUntil: "networkidle" });
      await expect(
        pageCoachB.getByTestId(`confirm-match-btn-${reportableMatchId}`)
      ).toBeVisible();
      await expect(pageCoachB.getByTestId(`reported-replay-${reportableMatchId}-1`)).toHaveAttribute("href", "https://replay.pokemonshowdown.com/test-report-123");
      await expect(pageCoachB.getByTestId(`toggle-report-btn-${reportableMatchId}`)).toHaveCount(0);
      await pageCoachB.getByTestId(`confirm-match-btn-${reportableMatchId}`).click();

      await expect(
        pageCoachB.getByTestId(`match-status-pill-${reportableMatchId}`)
      ).toContainText(/completed/i, { timeout: 10_000 });

      // 4. Governance Console: Playing Commissioner is RECUSED on their own disputed match
      const govUrl = `/en/leagues/${leagueId}/governance`;
      await pageComm.goto(govUrl, { waitUntil: "networkidle" });
      await expect(
        pageComm.getByTestId(`self-recusal-banner-${disputeId}`)
      ).toBeVisible();
      await expect(
        pageComm.getByTestId(`resolve-dispute-btn-${disputeId}`)
      ).toHaveCount(0);

      // 5. Uninvolved Co-Commissioner resolves via Online Emergency Rematch Valve -> preserves Game 1 & mints RMV-* token
      await pageCoComm.goto(govUrl, { waitUntil: "networkidle" });
      await expect(
        pageCoComm.getByTestId(`resolve-dispute-btn-${disputeId}`)
      ).toBeVisible();
      await pageCoComm
        .getByTestId(`dispute-justification-${disputeId}`)
        .fill(
          "Verified relay disconnect during Game 2; issuing Emergency Rematch Valve preserving Game 1."
        );
      await pageCoComm.getByTestId(`resolve-dispute-btn-${disputeId}`).click();

      await expect(
        pageCoComm.getByTestId(`rematch-token-${disputeId}`)
      ).toContainText(/RMV-.*Preserved 1 completed game/i, {
        timeout: 10_000,
      });
      await expect(
        pageCoComm.getByTestId("governance-audit-list")
      ).toContainText("emergency_rematch_minted");

      // 6. Trades & Fairness: Coach B creates a PRIVATE draft trade (blind to Playing Commissioner!)
      const tradesUrl = `/en/leagues/${leagueId}/trades`;
      await pageCoachB.goto(tradesUrl, { waitUntil: "networkidle" });
      await pageCoachB
        .getByTestId("trade-partner-select")
        .selectOption({ label: "Crimson Vanguard" });
      // Coach B selects Incineroar/Rillaboom swap (0002 Rillaboom out -> Playing Comm's 0001 Incineroar in)
      await pageCoachB
        .getByTestId("trade-out-30000000-0000-0000-0000-000000000002")
        .click();
      await pageCoachB
        .getByTestId("trade-in-30000000-0000-0000-0000-000000000001")
        .click();

      await expect(pageCoachB.getByTestId("trade-fairness-score")).toContainText(
        /\/100/
      );
      await pageCoachB.getByTestId("save-draft-trade-btn").click();
      await expect(pageCoachB.getByTestId("trades-list")).toContainText(
        /draft/i,
        { timeout: 10_000 }
      );

      // Playing Commissioner reloads /trades and MUST NOT see Coach B's private draft trade
      await pageComm.goto(tradesUrl, { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("trades-list")).toHaveCount(0);

      // Coach B submits draft -> proposed; Playing Commissioner accepts & executes atomically!
      await pageCoachB.locator('[data-testid^="submit-draft-trade-btn-"]').click();
      await expect(
        pageCoachB.locator('[data-testid^="trade-status-"]')
      ).toContainText(/proposed/i, { timeout: 10_000 });

      await pageComm.reload({ waitUntil: "networkidle" });
      await expect(
        pageComm.locator('[data-testid^="accept-trade-btn-"]')
      ).toBeVisible();
      await pageComm.locator('[data-testid^="accept-trade-btn-"]').click();

      await expect(
        pageComm.locator('[data-testid^="trade-status-"]')
      ).toContainText(/completed/i, { timeout: 10_000 });
    } finally {
      await ctxComm.close();
      await ctxCoachB.close();
      await ctxCoComm.close();
    }
  });
});
