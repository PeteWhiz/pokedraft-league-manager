# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integrations-presets-mobile.spec.ts >> QA-REG, QA-PRE, QA-UI-03: Discord, Community Presets, Admin Format Registry & Mobile Companion >> verifies Discord Ed25519 auth & embeds, Community Preset version-lock + Wizard clone, Admin Format Registry RBAC & upload, and Mobile 390x844 dock navigation
- Location: tests\e2e\integrations-presets-mobile.spec.ts:9:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 401
```

# Test source

```ts
  1   | import { expect, test } from "@playwright/test";
  2   | import {
  3   |   generateEd25519TestKeyPair,
  4   |   signDiscordPayload,
  5   | } from "@/lib/integrations/discord-bot";
  6   | import { SAMPLE_FUTURE_REGULATION_JSON } from "@/lib/governance/format-registry";
  7   | 
  8   | test.describe("QA-REG, QA-PRE, QA-UI-03: Discord, Community Presets, Admin Format Registry & Mobile Companion", () => {
  9   |   test("verifies Discord Ed25519 auth & embeds, Community Preset version-lock + Wizard clone, Admin Format Registry RBAC & upload, and Mobile 390x844 dock navigation", async ({
  10  |     browser,
  11  |     request,
  12  |   }) => {
  13  |     test.setTimeout(90_000);
  14  | 
  15  |     // 1. Serverless Discord Ed25519 Verification & Slash Command Responses
  16  |     const { publicKeyHex, privateKey } = await generateEd25519TestKeyPair();
  17  | 
  18  |     // Missing signature -> 401
  19  |     const unauthRes = await request.post("/api/discord/interactions", {
  20  |       data: { type: 1 },
  21  |     });
  22  |     expect(unauthRes.status()).toBe(401);
  23  | 
  24  |     // Invalid signature -> 401
  25  |     const badSigRes = await request.post("/api/discord/interactions", {
  26  |       headers: {
  27  |         "x-signature-ed25519": "00".repeat(64),
  28  |         "x-signature-timestamp": "1764720000",
  29  |         "x-qa-discord-public-key": publicKeyHex,
  30  |       },
  31  |       data: { type: 1 },
  32  |     });
  33  |     expect(badSigRes.status()).toBe(401);
  34  | 
  35  |     // Valid Ed25519 signed PING -> 200 { type: 1 }
  36  |     const pingBody = JSON.stringify({ type: 1 });
  37  |     const pingTs = "1764720001";
  38  |     const pingSig = await signDiscordPayload(pingBody, pingTs, privateKey);
  39  |     const pingRes = await request.post("/api/discord/interactions", {
  40  |       headers: {
  41  |         "Content-Type": "application/json",
  42  |         "x-signature-ed25519": pingSig,
  43  |         "x-signature-timestamp": pingTs,
  44  |         "x-qa-discord-public-key": publicKeyHex,
  45  |       },
  46  |       data: pingBody,
  47  |     });
> 48  |     expect(pingRes.status()).toBe(200);
      |                              ^ Error: expect(received).toBe(expected) // Object.is equality
  49  |     expect(await pingRes.json()).toEqual({ type: 1 });
  50  | 
  51  |     // Valid signed /standings slash command -> Arena Broadcast embed
  52  |     const cmdBody = JSON.stringify({
  53  |       type: 2,
  54  |       data: { name: "standings" },
  55  |     });
  56  |     const cmdTs = "1764720002";
  57  |     const cmdSig = await signDiscordPayload(cmdBody, cmdTs, privateKey);
  58  |     const cmdRes = await request.post("/api/discord/interactions", {
  59  |       headers: {
  60  |         "Content-Type": "application/json",
  61  |         "x-signature-ed25519": cmdSig,
  62  |         "x-signature-timestamp": cmdTs,
  63  |         "x-qa-discord-public-key": publicKeyHex,
  64  |       },
  65  |       data: cmdBody,
  66  |     });
  67  |     expect(cmdRes.status()).toBe(200);
  68  |     const cmdJson = (await cmdRes.json()) as {
  69  |       type: number;
  70  |       data: { embeds: Array<{ title: string }> };
  71  |     };
  72  |     expect(cmdJson.type).toBe(4);
  73  |     expect(cmdJson.data.embeds[0].title).toContain("Broadcast Standings");
  74  | 
  75  |     // 2. Spawn 8 QA Coaches + Season Fixture for Presets, Admin & Mobile Companion checks
  76  |     const leagueSlug = `qa-staging-b3-${Date.now()}`;
  77  |     const spawnRes = await request.post("/api/qa/spawn-coaches", {
  78  |       data: {
  79  |         count: 8,
  80  |         leagueSlug,
  81  |         initSeasonFixture: true,
  82  |       },
  83  |     });
  84  |     expect(spawnRes.ok()).toBe(true);
  85  |     const spawnJson = (await spawnRes.json()) as { leagueId: string };
  86  |     const leagueId = spawnJson.leagueId;
  87  | 
  88  |     // 3. Community Preset 3-Stage Lifecycle + Wizard Clone (QA-PRE-01)
  89  |     const desktopCtx = await browser.newContext({
  90  |       viewport: { width: 1440, height: 900 },
  91  |     });
  92  | 
  93  |     try {
  94  |       const page = await desktopCtx.newPage();
  95  | 
  96  |       expect(
  97  |         (
  98  |           await desktopCtx.request.post("/api/qa/auth-switch", {
  99  |             data: { role: "playing_commissioner" },
  100 |           })
  101 |         ).ok()
  102 |       ).toBe(true);
  103 | 
  104 |       const presetSlug = `qa-preset-${Date.now()}`;
  105 |       await page.goto("/en/presets", { waitUntil: "networkidle" });
  106 |       await page
  107 |         .getByTestId("preset-title-input")
  108 |         .fill(`Champions QA Board ${presetSlug}`);
  109 |       await page.getByTestId("preset-slug-input").fill(presetSlug);
  110 |       await page.getByTestId("create-preset-draft-btn").click();
  111 | 
  112 |       const card = page.getByTestId(`preset-card-${presetSlug}-v1`);
  113 |       await expect(card).toBeVisible({ timeout: 10_000 });
  114 |       await expect(card).toContainText(/draft/i);
  115 | 
  116 |       await card.locator('[data-testid^="publish-preset-btn-"]').click();
  117 |       await expect(card).toContainText(/published/i, { timeout: 10_000 });
  118 | 
  119 |       // Probe PostgreSQL version-lock trigger (55000)
  120 |       await card.locator('[data-testid^="probe-preset-lock-btn-"]').click();
  121 |       await expect(
  122 |         card.locator('[data-testid^="preset-lock-probe-"]')
  123 |       ).toContainText(/Version-Lock Verified \(55000\)/i, {
  124 |         timeout: 10_000,
  125 |       });
  126 | 
  127 |       // Clone published preset directly into the League Creation Wizard
  128 |       await card.locator('[data-testid^="clone-preset-wizard-link-"]').click();
  129 |       await expect(page.getByTestId("wizard-panel-1")).toBeVisible({
  130 |         timeout: 10_000,
  131 |       });
  132 |       await expect(page.getByTestId("cloned-preset-banner")).toContainText(
  133 |         `Champions QA Board ${presetSlug}`
  134 |       );
  135 | 
  136 |       // 4. Platform Admin Format Registry RBAC & JSON Upload (QA-REG-01..03)
  137 |       // Non-admin coach_a must receive 403 on API and see forbidden banner in UI
  138 |       expect(
  139 |         (
  140 |           await desktopCtx.request.post("/api/qa/auth-switch", {
  141 |             data: { role: "coach_a" },
  142 |           })
  143 |         ).ok()
  144 |       ).toBe(true);
  145 | 
  146 |       const deniedApi = await desktopCtx.request.get(
  147 |         "/api/admin/format-registry"
  148 |       );
```