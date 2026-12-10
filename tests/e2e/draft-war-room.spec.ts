import { expect, test } from "@playwright/test";

test.describe("QA-DFT-01..04: 15-Coach Draft War Room, RLS Blindness, Snipe Alerts & Timeout Auto-Pick", () => {
  test("executes live picks, triggers Realtime snipe alert, enforces RLS queue blindness, and auto-picks on timeout", async ({
    browser,
    request,
  }) => {
    const leagueSlug = `qa-staging-dft-${Date.now()}`;

    // 1. Spawn 15 real Supabase Auth coaches + live 15-coach odd-bye draft session
    const spawnRes = await request.post("/api/qa/spawn-coaches", {
      data: {
        count: 15,
        leagueSlug,
        initDraftSession: true,
      },
    });
    expect(spawnRes.ok()).toBe(true);
    const spawnJson = (await spawnRes.json()) as {
      leagueId: string;
      draftSessionId: string;
      spawnedCount: number;
      draftOrder: string[];
    };
    expect(spawnJson.spawnedCount).toBe(15);
    expect(spawnJson.draftOrder).toHaveLength(15);

    const draftPath = `/en/leagues/${spawnJson.leagueId}/draft`;

    // Two isolated browser contexts: Context A (Playing Comm / Coach A) & Context B (Coach B)
    const ctxA = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxB = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });

    try {
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      // 2. Context B signs in as Coach B (Pick #2), queues Incineroar (#1) & Rillaboom (#2)
      const switchB = await ctxB.request.post("/api/qa/auth-switch", {
        data: { role: "coach_b" },
      });
      expect(switchB.ok()).toBe(true);

      await pageB.goto(draftPath, { waitUntil: "networkidle" });
      await expect(pageB.getByTestId("draft-broadcast-ticker")).toBeVisible();
      await expect(pageB.getByTestId("draft-broadcast-ticker")).toContainText(
        "15 COACHES"
      );

      await pageB.getByTestId("queue-species-incineroar").click();
      await expect(pageB.getByTestId("queue-item-incineroar")).toBeVisible();
      await pageB.getByTestId("queue-species-rillaboom").click();
      await expect(pageB.getByTestId("queue-item-rillaboom")).toBeVisible();

      // 3. Context A signs in as Playing Commissioner -> verify RLS Queue Blindness (0 visible rows)
      const switchComm = await ctxA.request.post("/api/qa/auth-switch", {
        data: { role: "playing_commissioner" },
      });
      expect(switchComm.ok()).toBe(true);

      await pageA.goto(draftPath, { waitUntil: "networkidle" });
      await expect(pageA.getByTestId("empty-queue-message")).toBeVisible();
      await expect(pageA.getByTestId("queue-item-incineroar")).toHaveCount(0);

      // 4. Context A switches to Coach A (Pick #1 on the clock) and drafts Incineroar
      const switchA = await ctxA.request.post("/api/qa/auth-switch", {
        data: { role: "coach_a" },
      });
      expect(switchA.ok()).toBe(true);

      await pageA.reload({ waitUntil: "networkidle" });
      await expect(pageA.getByTestId("on-clock-badge")).toContainText(
        "YOUR TURN"
      );

      await pageA.getByTestId("draft-species-incineroar").click();

      // Verify Pick #1 committed, budget 100 -> 80, Synergy updated, turn moved to #2
      await expect(pageA.getByTestId("coach-remaining-budget")).toContainText(
        "80 PTS",
        { timeout: 10_000 }
      );
      await expect(pageA.getByTestId("war-room-error")).toHaveCount(0);
      await expect(pageA.getByTestId("synergy-roster-count")).toContainText(
        "1 DRAFTED"
      );
      await expect(pageA.getByTestId("ticker-pick-counter")).toContainText(
        "R1 · #2/150"
      );

      // 5. Verify Context B receives real-time Snipe Alert for Incineroar & queue compacts
      await expect(pageB.getByTestId("snipe-alert-banner")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageB.getByTestId("snipe-alert-banner")).toContainText(
        "Incineroar"
      );
      await expect(pageB.getByTestId("queue-item-incineroar")).toHaveCount(0);
      await expect(pageB.getByTestId("on-clock-badge")).toContainText(
        "YOUR TURN"
      );

      // 6. Coach B drafts Rillaboom (Pick #2) -> advances to Pick #3 (Playing Commissioner)
      await pageB.getByTestId("draft-species-rillaboom").click();
      await expect(pageB.getByTestId("coach-remaining-budget")).toContainText(
        "81 PTS"
      );
      await expect(pageB.getByTestId("ticker-pick-counter")).toContainText(
        "R1 · #3/150"
      );

      // 7. Playing Commissioner (Pick #3) queues Charizard-Mega-Y, time-travels -15m, and triggers timeout auto-pick
      const switchCommBack = await ctxA.request.post("/api/qa/auth-switch", {
        data: { role: "playing_commissioner" },
      });
      expect(switchCommBack.ok()).toBe(true);

      await pageA.reload({ waitUntil: "networkidle" });
      await expect(pageA.getByTestId("on-clock-badge")).toContainText(
        "YOUR TURN"
      );

      await pageA.getByTestId("queue-species-charizard-mega-y").click();
      await expect(
        pageA.getByTestId("queue-item-charizard-mega-y")
      ).toBeVisible();

      const ttRes = await request.post("/api/qa/time-travel", {
        data: {
          shiftMinutes: -15,
          leagueSlug,
          target: "draft_sessions",
        },
      });
      expect(ttRes.ok()).toBe(true);

      const timeoutRes = await request.post("/api/qa/process-draft-timeouts", {
        data: { draftSessionId: spawnJson.draftSessionId },
      });
      expect(timeoutRes.ok()).toBe(true);
      const timeoutJson = (await timeoutRes.json()) as {
        processedCount: number;
        processed: Array<{ speciesName: string; source: string; pickNumber: number }>;
      };
      expect(timeoutJson.processedCount).toBe(1);
      expect(timeoutJson.processed[0].pickNumber).toBe(3);
      expect(timeoutJson.processed[0].source).toBe("queue");
      expect(timeoutJson.processed[0].speciesName).toBe("Charizard-Mega-Y");

      // Reload & verify Pick #3 AUTO badge and turn advanced to Pick #4
      await pageA.reload({ waitUntil: "networkidle" });
      await expect(pageA.getByTestId("ticker-pick-counter")).toContainText(
        "R1 · #4/150"
      );
      await expect(pageA.getByTestId("recent-picks-feed")).toContainText(
        "Charizard-Mega-Y"
      );
      await expect(pageA.getByTestId("recent-picks-feed")).toContainText(
        "AUTO"
      );
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
