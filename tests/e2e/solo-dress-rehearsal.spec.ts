import { expect, test } from "@playwright/test";

test.describe("PDLM v1.0 Solo Dress Rehearsal — Full 15-Coach Competitive Season", () => {
  test("executes entire 15-coach Champions Reg Set M-D season: Creation Lock -> Draft/Queue/Snipe/AutoPick -> Sealed/Simultaneous OTS -> Indirect KOs/Disputes/RMV/Anti-Skew -> Trade Blindness/Waivers/Swiss Clinch/CSV", async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);

    const ctxComm = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxCoachA = await browser.newContext({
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
      const pageCoachA = await ctxCoachA.newPage();
      const pageCoachB = await ctxCoachB.newPage();
      const pageCoComm = await ctxCoComm.newPage();

      // Ensure bot personas are initialized before Phase 1 wizard login
      const baseSlug = `qa-staging-rehearsal-${Date.now()}`;
      const preSpawn = await request.post("/api/qa/spawn-coaches", {
        data: { count: 15, leagueSlug: `${baseSlug}-seed` },
      });
      expect(preSpawn.ok()).toBe(true);

      expect(
        (
          await ctxComm.request.post("/api/qa/auth-switch", {
            data: { role: "playing_commissioner" },
          })
        ).ok()
      ).toBe(true);
      expect(
        (
          await ctxCoachA.request.post("/api/qa/auth-switch", {
            data: { role: "coach_a" },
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

      // ======================================================================
      // PHASE 1: 15-Coach Odd-Bye Swiss League Creation & SHA-256 Lock (QA-IMM-01)
      // ======================================================================
      await pageComm.goto("/en/leagues/new", { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("wizard-panel-1")).toBeVisible();
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 2
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 3
      await pageComm.getByTestId("input-point-budget-cap").fill("100");
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 4
      await pageComm.getByTestId("input-planned-coach-count").fill("15");
      await expect(pageComm.getByTestId("odd-coach-bye-badge")).toBeVisible();
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 5
      await pageComm.getByTestId("input-schedule-format").selectOption("swiss");
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 6
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 7
      await expect(
        pageComm.getByTestId("input-is-playing-commissioner")
      ).toBeChecked();
      await pageComm.getByTestId("wizard-next-button").click(); // -> Step 8

      const wizardSlug = `${baseSlug}-wiz`;
      await pageComm
        .getByTestId("input-league-name")
        .fill("PDLM 15-Coach Dress Rehearsal");
      await pageComm.getByTestId("input-league-slug").fill(wizardSlug);
      await pageComm.getByTestId("create-and-lock-button").click();

      await pageComm.waitForURL(new RegExp(`/en/leagues/${wizardSlug}`), {
        timeout: 15_000,
      });
      await expect(pageComm.getByTestId("league-lock-badge")).toHaveText(
        "LOCKED"
      );
      await pageComm.getByTestId("verify-immutability-lock-btn").click();
      await expect(pageComm.getByTestId("lock-probe-result")).toContainText(
        "Blocked by PostgreSQL Trigger (55000)",
        { timeout: 10_000 }
      );

      // ======================================================================
      // PHASE 2: 15-Coach Live + Async Draft, Blindness, Snipe, Queue & BPA Timeout
      // ======================================================================
      const draftSlug = `${baseSlug}-draft`;
      const spawnDraftRes = await request.post("/api/qa/spawn-coaches", {
        data: {
          count: 15,
          leagueSlug: draftSlug,
          initDraftSession: true,
        },
      });
      expect(spawnDraftRes.ok()).toBe(true);
      const draftJson = (await spawnDraftRes.json()) as {
        leagueId: string;
        draftSessionId: string;
        spawnedCount: number;
        draftOrder: string[];
      };
      expect(draftJson.spawnedCount).toBe(15);
      expect(draftJson.draftOrder).toHaveLength(15);

      const draftPath = `/en/leagues/${draftJson.leagueId}/draft`;
      await pageCoachB.goto(draftPath, { waitUntil: "networkidle" });
      await pageCoachB.getByTestId("queue-species-incineroar").click();
      await expect(
        pageCoachB.getByTestId("queue-item-incineroar")
      ).toBeVisible();

      // Playing Commissioner checks draft room -> blind to Coach B's private queue
      await pageComm.goto(draftPath, { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("queue-item-incineroar")).toHaveCount(
        0
      );

      // Coach A drafts Incineroar (Pick #1) -> Coach B receives Snipe Alert & drafts Rillaboom (Pick #2)
      await pageCoachA.goto(draftPath, { waitUntil: "networkidle" });
      await pageCoachA.getByTestId("draft-species-incineroar").click();
      await expect(pageCoachB.getByTestId("snipe-alert-banner")).toBeVisible({
        timeout: 10_000,
      });
      await pageCoachB.getByTestId("draft-species-rillaboom").click();

      // Pick #3 (Playing Comm): Queue Charizard-Mega-Y, time-travel -> Queue Auto-Pick
      await pageComm.reload({ waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("on-clock-badge")).toContainText(
        "YOUR TURN"
      );
      await pageComm.getByTestId("queue-species-charizard-mega-y").click();

      expect(
        (
          await request.post("/api/qa/time-travel", {
            data: {
              shiftMinutes: -15,
              leagueSlug: draftSlug,
              target: "draft_sessions",
            },
          })
        ).ok()
      ).toBe(true);
      const autoQueueRes = await request.post("/api/qa/process-draft-timeouts", {
        data: { draftSessionId: draftJson.draftSessionId },
      });
      expect(autoQueueRes.ok()).toBe(true);
      const autoQueueJson = (await autoQueueRes.json()) as {
        processed: Array<{ source: string; speciesName: string }>;
      };
      expect(autoQueueJson.processed[0].source).toBe("queue");
      expect(autoQueueJson.processed[0].speciesName).toBe("Charizard-Mega-Y");

      // Pick #4 (bot_08 empty queue): time-travel -> BPA Fallback Auto-Pick
      expect(
        (
          await request.post("/api/qa/time-travel", {
            data: {
              shiftMinutes: -15,
              leagueSlug: draftSlug,
              target: "draft_sessions",
            },
          })
        ).ok()
      ).toBe(true);
      const autoBpaRes = await request.post("/api/qa/process-draft-timeouts", {
        data: { draftSessionId: draftJson.draftSessionId },
      });
      expect(autoBpaRes.ok()).toBe(true);
      const autoBpaJson = (await autoBpaRes.json()) as {
        processed: Array<{ source: string }>;
      };
      expect(autoBpaJson.processed[0].source).toBe("bpa");

      // ======================================================================
      // PHASE 3: Sealed OTS, Simultaneous Reveal, 12-Mon Speed Tier & Dispute Audit
      // ======================================================================
      const otsSlug = `${baseSlug}-ots`;
      const spawnOtsRes = await request.post("/api/qa/spawn-coaches", {
        data: {
          count: 15,
          leagueSlug: otsSlug,
          initMatchFixture: true,
        },
      });
      expect(spawnOtsRes.ok()).toBe(true);
      const otsJson = (await spawnOtsRes.json()) as {
        leagueId: string;
        matchFixture: {
          matchId: string;
          disputedMatchId: string;
          commPokepaste: string;
          coachBPokepaste: string;
        };
      };

      const otsMatchUrl = `/en/leagues/${otsJson.leagueId}/matches/${otsJson.matchFixture.matchId}`;
      await pageCoachB.goto(otsMatchUrl, { waitUntil: "networkidle" });
      await pageCoachB
        .getByTestId("ots-pokepaste-input")
        .fill(otsJson.matchFixture.coachBPokepaste);
      await pageCoachB.getByTestId("lock-ots-button").click();
      await expect(pageCoachB.getByTestId("caller-ots-locked-badge")).toBeVisible({
        timeout: 10_000,
      });

      // Playing Commissioner must remain blind to Coach B's sealed sheet
      await pageComm.goto(otsMatchUrl, { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("ots-sealed-banner")).toBeVisible();
      await expect(pageComm.getByTestId("combined-speed-tier")).toHaveCount(0);

      await pageComm
        .getByTestId("ots-pokepaste-input")
        .fill(otsJson.matchFixture.commPokepaste);
      await pageComm.getByTestId("lock-ots-button").click();
      await expect(pageComm.getByTestId("ots-revealed-banner")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageComm.getByTestId("speed-tier-row")).toHaveCount(12);

      // Co-Commissioner executes audited inspect_disputed_sheet
      await pageCoComm.goto(
        `/en/leagues/${otsJson.leagueId}/matches/${otsJson.matchFixture.disputedMatchId}`,
        { waitUntil: "networkidle" }
      );
      await pageCoComm.getByTestId("open-dispute-inspect-btn").click();
      await pageCoComm
        .getByTestId("dispute-justification-input")
        .fill("Auditing Dress Rehearsal dispute for Mega Stone legality.");
      await pageCoComm.getByTestId("submit-dispute-inspect-btn").click();
      await expect(pageCoComm.getByTestId("dispute-inspect-result")).toContainText(
        "AUDIT LOG ID:",
        { timeout: 10_000 }
      );

      // ======================================================================
      // PHASE 4 & 5: Season Matches (Indirect KOs), Disputes/RMV/Anti-Skew,
      // Trade Blindness/Fairness, Blind FAB Waivers, CSV Export & Audit Log
      // ======================================================================
      const seasonSlug = `${baseSlug}-season`;
      const spawnSeasonRes = await request.post("/api/qa/spawn-coaches", {
        data: {
          count: 15,
          leagueSlug: seasonSlug,
          initSeasonFixture: true,
          includeDressRehearsalExtras: true,
        },
      });
      expect(spawnSeasonRes.ok()).toBe(true);
      const seasonJson = (await spawnSeasonRes.json()) as {
        leagueId: string;
        seasonFixture: {
          reportableMatchId: string;
          disputeId: string;
          antiSkewDisputeId: string;
        };
      };
      const leagueId = seasonJson.leagueId;
      const { reportableMatchId, disputeId, antiSkewDisputeId } =
        seasonJson.seasonFixture;

      // Match result report + confirm (Indirect KOs + Swiss Bye-excluded standings + clinch badges)
      const standingsUrl = `/en/leagues/${leagueId}/standings`;
      await pageComm.goto(standingsUrl, { waitUntil: "networkidle" });
      await pageComm.getByTestId(`toggle-report-btn-${reportableMatchId}`).click();
      await pageComm
        .getByTestId(`submit-match-report-btn-${reportableMatchId}`)
        .click();
      await expect(
        pageComm.getByTestId(`match-status-pill-${reportableMatchId}`)
      ).toContainText(/awaiting confirmation/i, { timeout: 10_000 });

      await pageCoachB.goto(standingsUrl, { waitUntil: "networkidle" });
      await pageCoachB.getByTestId(`confirm-match-btn-${reportableMatchId}`).click();
      await expect(
        pageCoachB.getByTestId(`match-status-pill-${reportableMatchId}`)
      ).toContainText(/completed/i, { timeout: 10_000 });
      expect(
        await pageCoachB.locator('[data-testid^="clinch-badge-"]').count()
      ).toBeGreaterThanOrEqual(1);

      // Governance: Playing Comm self-recusal + Co-Comm RMV & Anti-Skew Forfeit + CSV Export
      const govUrl = `/en/leagues/${leagueId}/governance`;
      await pageComm.goto(govUrl, { waitUntil: "networkidle" });
      await expect(
        pageComm.getByTestId(`self-recusal-banner-${disputeId}`)
      ).toBeVisible();

      await pageCoComm.goto(govUrl, { waitUntil: "networkidle" });
      await pageCoComm
        .getByTestId(`dispute-justification-${disputeId}`)
        .fill(
          "Verified disconnect mid-Game 2; preserving Game 1 and issuing RMV token."
        );
      await pageCoComm.getByTestId(`resolve-dispute-btn-${disputeId}`).click();
      await expect(pageCoComm.getByTestId(`rematch-token-${disputeId}`)).toContainText(
        /RMV-.*Preserved 1 completed game/i,
        { timeout: 10_000 }
      );

      await pageCoComm
        .getByTestId(`dispute-ruling-select-${antiSkewDisputeId}`)
        .selectOption("anti_skew_forfeit");
      await pageCoComm
        .getByTestId(`dispute-justification-${antiSkewDisputeId}`)
        .fill(
          "Applying Anti-Skew Forfeit cap so inactive drop does not skew KO tiebreakers."
        );
      await pageCoComm
        .getByTestId(`resolve-dispute-btn-${antiSkewDisputeId}`)
        .click();
      await expect(
        pageCoComm.getByTestId(`dispute-status-${antiSkewDisputeId}`)
      ).toContainText(/resolved/i, { timeout: 10_000 });

      await pageCoComm.getByTestId("export-standings-csv-btn").click();

      // Trades (Draft Blindness + Fairness Gauge + Execution) + Blind FAB Waivers
      const tradesUrl = `/en/leagues/${leagueId}/trades`;
      await pageCoachB.goto(tradesUrl, { waitUntil: "networkidle" });
      await pageCoachB
        .getByTestId("trade-partner-select")
        .selectOption({ label: "Crimson Vanguard" });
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
      await expect(pageCoachB.getByTestId("trades-list")).toContainText(/draft/i, {
        timeout: 10_000,
      });

      await pageComm.goto(tradesUrl, { waitUntil: "networkidle" });
      await expect(pageComm.getByTestId("trades-list")).toHaveCount(0);

      await pageCoachB.locator('[data-testid^="submit-draft-trade-btn-"]').click();
      await expect(pageCoachB.locator('[data-testid^="trade-status-"]')).toContainText(
        /proposed/i,
        { timeout: 10_000 }
      );

      await pageComm.reload({ waitUntil: "networkidle" });
      await pageComm.locator('[data-testid^="accept-trade-btn-"]').click();
      await expect(pageComm.locator('[data-testid^="trade-status-"]')).toContainText(
        /completed/i,
        { timeout: 10_000 }
      );

      // Blind FAB Waiver Submission + Processing
      await pageCoachB.reload({ waitUntil: "networkidle" });
      await pageCoachB.getByRole("button", { name: /Submit Blind Claim/i }).click();
      await expect(pageCoachB.getByTestId("waiver-wire-panel")).toContainText(
        /pending/i,
        { timeout: 10_000 }
      );

      await pageComm.reload({ waitUntil: "networkidle" });
      await pageComm.getByTestId("process-waivers-btn").click();
      await expect(pageComm.getByTestId("waiver-wire-panel")).toContainText(
        /approved/i,
        { timeout: 10_000 }
      );

      // Verify all governance & transaction events in append-only audit log
      await pageCoComm.reload({ waitUntil: "networkidle" });
      const auditText = await pageCoComm
        .getByTestId("governance-audit-list")
        .textContent();
      expect(auditText).toContain("emergency_rematch_minted");
      expect(auditText).toContain("dispute_resolved");
      expect(auditText).toContain("trade_completed");
      expect(auditText).toContain("waiver_processed");
    } finally {
      await ctxComm.close();
      await ctxCoachA.close();
      await ctxCoachB.close();
      await ctxCoComm.close();
    }
  });
});
