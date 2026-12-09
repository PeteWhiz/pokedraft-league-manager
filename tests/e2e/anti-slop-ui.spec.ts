import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "Desktop 1440x900", width: 1440, height: 900, isMobile: false },
  { name: "Mobile 390x844", width: 390, height: 844, isMobile: true },
] as const;

const THEMES = [
  { mode: "dark", expectedBg: "rgb(11, 13, 18)" }, // #0B0D12
  { mode: "light", expectedBg: "rgb(245, 247, 250)" }, // #F5F7FA
] as const;

async function applyTheme(page: Page, mode: "dark" | "light") {
  const isCurrentlyDark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark")
  );
  if ((mode === "dark" && !isCurrentlyDark) || (mode === "light" && isCurrentlyDark)) {
    await page.getByTestId("theme-toggle").click();
  }
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains("dark"))
    )
    .toBe(mode === "dark");
}

async function runAntiSlopAudit(
  page: Page,
  expectedBg: string,
  routeLabel: string
) {
  const audit = await page.evaluate(() => {
    const bodyStyle = window.getComputedStyle(document.body);
    const rootBg = bodyStyle.backgroundColor;

    const gradientViolations: string[] = [];
    const backdropBlurViolations: string[] = [];
    const heavyShadowViolations: string[] = [];
    const radiusViolations: string[] = [];
    const emojiViolations: string[] = [];

    const emojiRegex = /\p{Extended_Pictographic}/u;

    const elements = Array.from(document.querySelectorAll<HTMLElement>("*"));
    for (const el of elements) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") {
        continue;
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }

      const tag = el.tagName.toLowerCase();
      const descriptor = `${tag}${el.dataset.testid ? `[${el.dataset.testid}]` : ""}`;

      // 1. No mesh/linear/radial gradients
      if (style.backgroundImage && style.backgroundImage.includes("gradient(")) {
        gradientViolations.push(`${descriptor}: ${style.backgroundImage}`);
      }

      // 2. No backdrop-blur glassmorphism
      const backdrop =
        style.backdropFilter ||
        (style as unknown as { webkitBackdropFilter?: string })
          .webkitBackdropFilter ||
        "none";
      if (backdrop !== "none" && backdrop.includes("blur")) {
        backdropBlurViolations.push(`${descriptor}: ${backdrop}`);
      }

      // 3. No heavy drop shadows (shadow-xl / shadow-2xl)
      if (style.boxShadow && style.boxShadow !== "none") {
        const pxMatches = Array.from(style.boxShadow.matchAll(/(\d+(?:\.\d+)?)px/g)).map(
          (m) => Number.parseFloat(m[1])
        );
        const maxPx = pxMatches.length > 0 ? Math.max(...pxMatches) : 0;
        if (maxPx >= 20) {
          heavyShadowViolations.push(`${descriptor}: ${style.boxShadow}`);
        }
      }

      // 4. Strict border-radius: <=4px controls, <=6px panels, circular ONLY on avatars
      const radii = [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomLeftRadius,
        style.borderBottomRightRadius,
      ].map((r) => Number.parseFloat(r) || 0);
      const maxRadius = Math.max(...radii);
      const isAvatar = el.dataset.avatar === "true";

      if (!isAvatar) {
        const isControl =
          tag === "button" || tag === "input" || tag === "select";
        const limit = isControl ? 4.5 : 6.5;
        if (maxRadius > limit) {
          radiusViolations.push(`${descriptor}: ${maxRadius}px (limit ${limit}px)`);
        }
      }

      // 5. No consumer emojis in headings, buttons, or nav links
      if (
        tag === "h1" ||
        tag === "h2" ||
        tag === "h3" ||
        tag === "button" ||
        tag === "a"
      ) {
        const text = el.textContent ?? "";
        if (emojiRegex.test(text)) {
          emojiViolations.push(`${descriptor}: "${text.trim()}"`);
        }
      }
    }

    const overflowX =
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth;

    return {
      rootBg,
      gradientViolations,
      backdropBlurViolations,
      heavyShadowViolations,
      radiusViolations,
      emojiViolations,
      overflowX,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });

  expect(audit.rootBg, `${routeLabel}: semantic canvas color`).toBe(expectedBg);
  expect(audit.gradientViolations, `${routeLabel}: no gradients`).toEqual([]);
  expect(audit.backdropBlurViolations, `${routeLabel}: no backdrop-blur`).toEqual([]);
  expect(audit.heavyShadowViolations, `${routeLabel}: no heavy shadows`).toEqual([]);
  expect(audit.radiusViolations, `${routeLabel}: strict 4px/6px radii`).toEqual([]);
  expect(audit.emojiViolations, `${routeLabel}: no consumer emojis`).toEqual([]);
  expect(
    audit.overflowX,
    `${routeLabel}: zero horizontal overflow (scrollWidth=${audit.scrollWidth}, clientWidth=${audit.clientWidth})`
  ).toBe(false);

  await expect(page.getByTestId("legal-disclaimer-footer")).toBeVisible();
}

test.describe("QA-UI-01 & QA-UI-03: Arena Broadcast Anti-Slop & Responsive Shell Audit", () => {
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`QA-UI-01 & QA-UI-03 [${vp.name} · ${theme.mode.toUpperCase()}] /en`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/en", { waitUntil: "networkidle" });
        await applyTheme(page, theme.mode);

        // QA-UI-01: Visual Anti-Slop Audit
        await runAntiSlopAudit(
          page,
          theme.expectedBg,
          `/en (${vp.name} · ${theme.mode})`
        );

        // QA-UI-03: Responsive Layout & Touch Targets
        const tickerBox = await page
          .getByTestId("broadcast-ticker")
          .boundingBox();
        expect(tickerBox).not.toBeNull();
        expect(Math.round(tickerBox!.height)).toBe(48);

        if (vp.isMobile) {
          // Desktop rail hidden on mobile
          await expect(page.getByTestId("left-nav-rail")).toBeHidden();

          // Fixed 4-tab mobile bottom dock visible with >= 44x44px tap targets
          const dock = page.getByTestId("mobile-bottom-dock");
          await expect(dock).toBeVisible();

          for (const tabId of ["draft", "match", "roster", "alerts"]) {
            const tab = page.getByTestId(`mobile-dock-tab-${tabId}`);
            await expect(tab).toBeVisible();
            const box = await tab.boundingBox();
            expect(box, `mobile tab ${tabId} bounding box`).not.toBeNull();
            expect(box!.width).toBeGreaterThanOrEqual(44);
            expect(box!.height).toBeGreaterThanOrEqual(44);
          }
        } else {
          // Mobile bottom dock hidden on desktop
          await expect(page.getByTestId("mobile-bottom-dock")).toBeHidden();

          // Collapsible 220px Left Navigation Rail
          const rail = page.getByTestId("left-nav-rail");
          await expect(rail).toBeVisible();
          const expandedBox = await rail.boundingBox();
          expect(expandedBox).not.toBeNull();
          expect(Math.round(expandedBox!.width)).toBe(220);

          await page.getByTestId("rail-collapse-toggle").click();
          const collapsedBox = await rail.boundingBox();
          expect(collapsedBox).not.toBeNull();
          expect(Math.round(collapsedBox!.width)).toBe(64);
        }
      });
    }
  }

  test("QA-UI-01 [Desktop 1440x900 · DARK] /en/login & /pt-BR entity rule", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en/login", { waitUntil: "networkidle" });
    await applyTheme(page, "dark");

    await runAntiSlopAudit(page, "rgb(11, 13, 18)", "/en/login (Desktop · dark)");
    await expect(page.getByTestId("oauth-google-button")).toBeVisible();
    await expect(page.getByTestId("oauth-discord-button")).toBeVisible();

    // Verify pt-BR renders Portuguese UI chrome + English VGC entity names
    await page.goto("/pt-BR", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Central de Comando da Arena"
    );
    await expect(page.locator("body")).toContainText("Incineroar");
    await expect(page.locator("body")).toContainText("Charizard-Mega-Y");
    await expect(page.locator("body")).toContainText("Fake Out");
  });
});
