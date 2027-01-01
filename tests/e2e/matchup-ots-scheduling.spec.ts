import { expect, test } from "@playwright/test";

test.describe("QA-TS-01..05 & QA-SCH-01..06: Matchup Hub, Sealed OTS Gate, When2Meet & Dispute Audit", () => {
  test("enforces OTS blindness until dual lock, renders Combined Speed Tier, locks mutual When2Meet overlap, and audits dispute inspection", async ({
    browser,
    request,
  }) => {
    const leagueSlug = `qa-staging-ots-${Date.now()}`;

    // 1. Spawn 8 coaches + Match 1 (Playing Comm vs Coach B) + Match 2 (Disputed match)
    const spawnRes = await request.post("/api/qa/spawn-coaches", {
      data: {
        count: 8,
        leagueSlug,
        initMatchFixture: true,
      },
    });
    expect(spawnRes.ok()).toBe(true);

    const spawnJson = (await spawnRes.json()) as {
      leagueId: string;
      matchFixture: {
        matchId: string;
        disputedMatchId: string;
        disputeId: string;
        commPokepaste: string;
        coachBPokepaste: string;
      };
    };
    expect(spawnJson.matchFixture).toBeTruthy();

    const { matchId, disputedMatchId, commPokepaste, coachBPokepaste } =
      spawnJson.matchFixture;
    const matchPath = `/en/leagues/${spawnJson.leagueId}/matches/${matchId}`;
    const disputedMatchPath = `/en/leagues/${spawnJson.leagueId}/matches/${disputedMatchId}`;

    const ctxA = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxB = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });

    try {
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      // 2. Coach B opens Match 1, submits & locks valid 6-Pokémon Pokepaste -> SEALED
      const switchB = await ctxB.request.post("/api/qa/auth-switch", {
        data: { role: "coach_b" },
      });
      expect(switchB.ok()).toBe(true);

      await pageB.goto(matchPath, { waitUntil: "networkidle" });
      await expect(pageB.getByTestId("ots-sealed-banner")).toBeVisible();

      await pageB.getByTestId("ots-pokepaste-input").fill(
        coachBPokepaste.replace("Rillaboom @", "Incineroar @")
      );
      await expect(pageB.getByTestId("ots-validation-errors")).toContainText("not on your active drafted roster");
      await expect(pageB.getByTestId("lock-ots-button")).toBeDisabled();
      await pageB.getByTestId("ots-pokepaste-input").fill(coachBPokepaste);
      await expect(pageB.getByTestId("ots-validation-pass")).toBeVisible();
      await pageB.getByText("Your stat-free OTS preview", { exact: true }).click();
      const preview = pageB.getByTestId("ots-stat-free-preview");
      await expect(preview).toContainText("Rillaboom @ Assault Vest");
      await expect(preview).not.toContainText("EVs:");
      await expect(preview).not.toContainText("Nature");
      const downloadPromise = pageB.waitForEvent("download");
      await pageB.getByRole("button", { name: "Download OTS" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("open-team-sheet.txt");
      await pageB.getByTestId("lock-ots-button").click();

      await expect(pageB.getByTestId("caller-ots-locked-badge")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageB.getByTestId("ots-opponent-sealed")).toBeVisible();

      // 3. Playing Commissioner (Coach A) opens Match 1 -> MUST BE BLIND to Coach B's locked OTS!
      const switchComm = await ctxA.request.post("/api/qa/auth-switch", {
        data: { role: "playing_commissioner" },
      });
      expect(switchComm.ok()).toBe(true);

      await pageA.goto(matchPath, { waitUntil: "networkidle" });
      await expect(pageA.getByTestId("ots-sealed-banner")).toBeVisible();
      await expect(pageA.getByTestId("ots-opponent-sealed")).toBeVisible();
      await expect(pageA.getByText("Opponent stat-free OTS", { exact: true })).toHaveCount(0);
      await expect(pageA.getByTestId("combined-speed-tier")).toHaveCount(0);

      // 4. Playing Commissioner submits & locks own 6-Pokémon Pokepaste -> Simultaneous Reveal triggers!
      await pageA.getByTestId("ots-pokepaste-input").fill(commPokepaste);
      await expect(pageA.getByTestId("ots-validation-pass")).toBeVisible();
      await pageA.getByTestId("lock-ots-button").click();

      await expect(pageA.getByTestId("ots-revealed-banner")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageA.getByTestId("ots-opponent-revealed")).toContainText(
        "Metagross-Mega"
      );

      // The opponent export is available only after the simultaneous reveal.
      await pageA.getByText("Opponent stat-free OTS", { exact: true }).click();
      await expect(pageA.getByTestId("ots-stat-free-preview").last()).toContainText("Metagross-Mega");
      await expect(pageA.getByTestId("ots-stat-free-preview").last()).not.toContainText("EVs:");

      // Combined Head-to-Head Speed Tier ladder renders 12 Pokémon rows
      await expect(pageA.getByTestId("combined-speed-tier")).toBeVisible();
      await expect(pageA.getByTestId("speed-tier-row")).toHaveCount(12);

      // Reload Coach B and verify Coach B also sees revealed OTS + 12-Pokémon Speed Tier
      await pageB.reload({ waitUntil: "networkidle" });
      await expect(pageB.getByTestId("ots-revealed-banner")).toBeVisible();
      await expect(pageB.getByTestId("ots-opponent-revealed")).toContainText(
        "Charizard-Mega-Y"
      );

      // 5. When2Meet Mutual Overlap + Lock Match Time + .ics Download (QA-SCH-01..06)
      await pageB.getByTestId("toggle-slot-2").click();
      await pageB.getByTestId("save-availability-btn").click();
      await expect(pageB.getByTestId("match-activity-log-list")).toContainText(
        "availability_submitted"
      );

      await pageA.reload({ waitUntil: "networkidle" });
      await pageA.getByTestId("toggle-slot-2").click();
      await pageA.getByTestId("save-availability-btn").click();

      await expect(pageA.getByTestId("mutual-overlap-count")).toContainText("1");
      await expect(pageA.getByTestId("mutual-overlap-slot")).toBeVisible();

      await pageA.getByTestId("lock-match-time-btn").click();
      await expect(pageA.getByTestId("locked-schedule-badge")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageA.getByTestId("download-ics-btn")).toBeVisible();

      // Verify /api/matches/[matchId]/ics returns valid RFC 5545 calendar text
      const icsRes = await ctxA.request.get(`/api/matches/${matchId}/ics`);
      expect(icsRes.ok()).toBe(true);
      const icsText = await icsRes.text();
      expect(icsText).toContain("BEGIN:VCALENDAR");
      expect(icsText).toContain("BEGIN:VEVENT");

      // 6. Disputed Sheet Inspection Audit (QA-RLS / inspect_disputed_sheet)
      const switchCoComm = await ctxA.request.post("/api/qa/auth-switch", {
        data: { role: "co_commissioner" },
      });
      expect(switchCoComm.ok()).toBe(true);

      await pageA.goto(disputedMatchPath, { waitUntil: "networkidle" });
      await pageA.getByTestId("open-dispute-inspect-btn").click();
      await expect(pageA.getByTestId("dispute-inspection-modal")).toBeVisible();

      // Reject justification < 15 chars
      await pageA.getByTestId("dispute-justification-input").fill("short");
      await pageA.getByTestId("submit-dispute-inspect-btn").click();
      await expect(pageA.getByTestId("dispute-inspect-error")).toBeVisible();

      // Valid 15+ char justification returns unrevealed sheet + audit_log_id
      await pageA
        .getByTestId("dispute-justification-input")
        .fill("Reviewing Week 1 dispute evidence for illegal item report.");
      await pageA.getByTestId("submit-dispute-inspect-btn").click();

      await expect(pageA.getByTestId("dispute-inspect-result")).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageA.getByTestId("dispute-inspect-result")).toContainText(
        "AUDIT LOG ID:"
      );
      await expect(pageA.getByTestId("dispute-inspect-result")).toContainText(
        "Metagross-Mega"
      );
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
