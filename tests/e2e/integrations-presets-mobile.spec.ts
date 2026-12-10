import { expect, test } from "@playwright/test";
import {
  generateEd25519TestKeyPair,
  signDiscordPayload,
} from "@/lib/integrations/discord-bot";
import { SAMPLE_FUTURE_REGULATION_JSON } from "@/lib/governance/format-registry";

test.describe("QA-REG, QA-PRE, QA-UI-03: Discord, Community Presets, Admin Format Registry & Mobile Companion", () => {
  test("verifies Discord Ed25519 auth & embeds, Community Preset version-lock + Wizard clone, Admin Format Registry RBAC & upload, and Mobile 390x844 dock navigation", async ({
    browser,
    request,
  }) => {
    test.setTimeout(90_000);

    // 1. Serverless Discord Ed25519 Verification & Slash Command Responses
    const { publicKeyHex, privateKey } = await generateEd25519TestKeyPair();

    // Missing signature -> 401
    const unauthRes = await request.post("/api/discord/interactions", {
      data: { type: 1 },
    });
    expect(unauthRes.status()).toBe(401);

    // Invalid signature -> 401
    const badSigRes = await request.post("/api/discord/interactions", {
      headers: {
        "x-signature-ed25519": "00".repeat(64),
        "x-signature-timestamp": "1764720000",
        "x-qa-discord-public-key": publicKeyHex,
      },
      data: { type: 1 },
    });
    expect(badSigRes.status()).toBe(401);

    // Valid Ed25519 signed PING -> 200 { type: 1 }
    const pingBody = JSON.stringify({ type: 1 });
    const pingTs = "1764720001";
    const pingSig = await signDiscordPayload(pingBody, pingTs, privateKey);
    const pingRes = await request.post("/api/discord/interactions", {
      headers: {
        "Content-Type": "application/json",
        "x-signature-ed25519": pingSig,
        "x-signature-timestamp": pingTs,
        "x-qa-discord-public-key": publicKeyHex,
      },
      data: pingBody,
    });
    expect(pingRes.status()).toBe(200);
    expect(await pingRes.json()).toEqual({ type: 1 });

    // Valid signed /standings slash command -> Arena Broadcast embed
    const cmdBody = JSON.stringify({
      type: 2,
      data: { name: "standings" },
    });
    const cmdTs = "1764720002";
    const cmdSig = await signDiscordPayload(cmdBody, cmdTs, privateKey);
    const cmdRes = await request.post("/api/discord/interactions", {
      headers: {
        "Content-Type": "application/json",
        "x-signature-ed25519": cmdSig,
        "x-signature-timestamp": cmdTs,
        "x-qa-discord-public-key": publicKeyHex,
      },
      data: cmdBody,
    });
    expect(cmdRes.status()).toBe(200);
    const cmdJson = (await cmdRes.json()) as {
      type: number;
      data: { embeds: Array<{ title: string }> };
    };
    expect(cmdJson.type).toBe(4);
    expect(cmdJson.data.embeds[0].title).toContain("Broadcast Standings");

    // 2. Spawn 8 QA Coaches + Season Fixture for Presets, Admin & Mobile Companion checks
    const leagueSlug = `qa-staging-b3-${Date.now()}`;
    const spawnRes = await request.post("/api/qa/spawn-coaches", {
      data: {
        count: 8,
        leagueSlug,
        initSeasonFixture: true,
      },
    });
    expect(spawnRes.ok()).toBe(true);
    const spawnJson = (await spawnRes.json()) as { leagueId: string };
    const leagueId = spawnJson.leagueId;

    // 3. Community Preset 3-Stage Lifecycle + Wizard Clone (QA-PRE-01)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });

    try {
      const page = await desktopCtx.newPage();

      expect(
        (
          await desktopCtx.request.post("/api/qa/auth-switch", {
            data: { role: "playing_commissioner" },
          })
        ).ok()
      ).toBe(true);

      const presetSlug = `qa-preset-${Date.now()}`;
      await page.goto("/en/presets", { waitUntil: "networkidle" });
      await page
        .getByTestId("preset-title-input")
        .fill(`Champions QA Board ${presetSlug}`);
      await page.getByTestId("preset-slug-input").fill(presetSlug);
      await page.getByTestId("create-preset-draft-btn").click();

      const card = page.getByTestId(`preset-card-${presetSlug}-v1`);
      await expect(card).toBeVisible({ timeout: 10_000 });
      await expect(card).toContainText(/draft/i);

      await card.locator('[data-testid^="publish-preset-btn-"]').click();
      await expect(card).toContainText(/published/i, { timeout: 10_000 });

      // Probe PostgreSQL version-lock trigger (55000)
      await card.locator('[data-testid^="probe-preset-lock-btn-"]').click();
      await expect(
        card.locator('[data-testid^="preset-lock-probe-"]')
      ).toContainText(/Version-Lock Verified \(55000\)/i, {
        timeout: 10_000,
      });

      // Clone published preset directly into Step 3 of the League Creation Wizard
      await card.locator('[data-testid^="clone-preset-wizard-link-"]').click();
      await expect(page.getByTestId("wizard-panel-3")).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByTestId("cloned-preset-banner")).toContainText(
        `Champions QA Board ${presetSlug}`
      );

      // 4. Platform Admin Format Registry RBAC & JSON Upload (QA-REG-01..03)
      // Non-admin coach_a must receive 403 on API and see forbidden banner in UI
      expect(
        (
          await desktopCtx.request.post("/api/qa/auth-switch", {
            data: { role: "coach_a" },
          })
        ).ok()
      ).toBe(true);

      const deniedApi = await desktopCtx.request.get(
        "/api/admin/format-registry"
      );
      expect(deniedApi.status()).toBe(403);

      await page.goto("/en/admin/format-registry", {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("admin-forbidden-banner")).toBeVisible();

      // Switch to Platform Admin -> upload future regulation JSON + verify gimmick quarantine restore
      expect(
        (
          await desktopCtx.request.post("/api/qa/auth-switch", {
            data: { role: "platform_admin" },
          })
        ).ok()
      ).toBe(true);

      await page.goto("/en/admin/format-registry", {
        waitUntil: "networkidle",
      });
      const futureCode = `qa_reg_${Date.now()}`.slice(0, 30);
      await page.getByTestId("admin-regulation-json-input").fill(
        JSON.stringify(
          {
            ...SAMPLE_FUTURE_REGULATION_JSON,
            code: futureCode,
            name: `QA Uploaded ${futureCode}`,
          },
          null,
          2
        )
      );
      await page.getByTestId("upload-regulation-json-btn").click();
      await expect(page.getByTestId(`admin-reg-row-${futureCode}`)).toBeVisible({
        timeout: 10_000,
      });

      // Toggle gimmick quarantine flag and restore back to false to keep Law 6 clean
      await page.getByTestId("toggle-gimmick-terastallization").click();
      await expect(
        page.getByTestId("gimmick-flag-terastallization")
      ).toContainText("true", { timeout: 10_000 });
      await page.getByTestId("toggle-gimmick-terastallization").click();
      await expect(
        page.getByTestId("gimmick-flag-terastallization")
      ).toContainText("false", { timeout: 10_000 });
    } finally {
      await desktopCtx.close();
    }

    // 5. Mobile Companion 4-Tab Bottom Dock & Zero Horizontal Overflow at 390x844 (QA-UI-03)
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    try {
      expect(
        (
          await mobileCtx.request.post("/api/qa/auth-switch", {
            data: { role: "playing_commissioner" },
          })
        ).ok()
      ).toBe(true);

      const mPage = await mobileCtx.newPage();
      await mPage.goto(`/en/m/leagues/${leagueId}/draft`, {
        waitUntil: "networkidle",
      });
      await expect(mPage.getByTestId("mobile-draft-view")).toBeVisible();

      const tabIds = ["draft", "match", "roster", "alerts"] as const;
      for (const tabId of tabIds) {
        const tab = mPage.getByTestId(`mobile-dock-tab-${tabId}`);
        await expect(tab).toBeVisible();
        const box = await tab.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }

      const assertNoHorizontalOverflow = async () => {
        const overflow = await mPage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
      };

      await assertNoHorizontalOverflow();

      await mPage.getByTestId("mobile-dock-tab-match").click();
      await expect(mPage.getByTestId("mobile-match-view")).toBeVisible({
        timeout: 10_000,
      });
      await assertNoHorizontalOverflow();

      await mPage.getByTestId("mobile-dock-tab-roster").click();
      await expect(mPage.getByTestId("mobile-roster-view")).toBeVisible({
        timeout: 10_000,
      });
      await assertNoHorizontalOverflow();

      await mPage.getByTestId("mobile-dock-tab-alerts").click();
      await expect(mPage.getByTestId("mobile-alerts-view")).toBeVisible({
        timeout: 10_000,
      });
      await assertNoHorizontalOverflow();
    } finally {
      await mobileCtx.close();
    }
  });
});
