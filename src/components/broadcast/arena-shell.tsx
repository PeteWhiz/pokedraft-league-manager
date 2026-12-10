"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  Bell,
  BookMarked,
  Database,
  Globe,
  Layers,
  LayoutGrid,
  LogIn,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Scale,
  Shield,
  Sun,
  Swords,
  Trophy,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  type AppLocale,
} from "@/i18n/routing";
import { cn } from "@/lib/utils";
import { useBroadcastTheme } from "./theme-provider";
import { LegalDisclaimerFooter } from "./legal-disclaimer-footer";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export interface AuthenticatedCoachSummary {
  id: string;
  email: string | null;
  displayName: string;
}

interface ArenaShellProps {
  children: React.ReactNode;
  coach: AuthenticatedCoachSummary | null;
  qaSlot?: React.ReactNode;
}

export function ArenaShell({ children, coach, qaSlot }: ArenaShellProps) {
  const tCommon = useTranslations("common");
  const tNav = useTranslations("nav");
  const tTicker = useTranslations("ticker");
  const tTheme = useTranslations("theme");
  const tLocale = useTranslations("locale");

  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useBroadcastTheme();

  const [railCollapsed, setRailCollapsed] = React.useState(false);

  const desktopNavItems = [
    { id: "overview", href: "/", label: tNav("overview"), icon: LayoutGrid },
    { id: "draft", href: "/draft", label: tNav("draft"), icon: Layers },
    { id: "match", href: "/matches", label: tNav("match"), icon: Swords },
    { id: "roster", href: "/rosters", label: tNav("roster"), icon: Shield },
    { id: "alerts", href: "/alerts", label: tNav("alerts"), icon: Bell },
    {
      id: "standings",
      href: "/standings",
      label: tNav("standings"),
      icon: Trophy,
    },
    {
      id: "trades",
      href: "/trades",
      label: tNav("trades"),
      icon: ArrowLeftRight,
    },
    {
      id: "governance",
      href: "/governance",
      label: tNav("governance"),
      icon: Scale,
    },
    {
      id: "presets",
      href: "/presets",
      label: tNav("presets"),
      icon: BookMarked,
    },
    {
      id: "admin",
      href: "/admin/format-registry",
      label: tNav("admin"),
      icon: Database,
    },
  ] as const;

  const mobileLeagueMatch = pathname?.match(/^\/m\/leagues\/([^/]+)/);
  const mobileLeagueId = mobileLeagueMatch?.[1] ?? null;

  const mobileDockItems = mobileLeagueId
    ? [
        {
          id: "draft",
          href: `/m/leagues/${mobileLeagueId}/draft`,
          label: tNav("draft"),
          icon: Layers,
        },
        {
          id: "match",
          href: `/m/leagues/${mobileLeagueId}/match`,
          label: tNav("match"),
          icon: Swords,
        },
        {
          id: "roster",
          href: `/m/leagues/${mobileLeagueId}/roster`,
          label: tNav("roster"),
          icon: Shield,
        },
        {
          id: "alerts",
          href: `/m/leagues/${mobileLeagueId}/alerts`,
          label: tNav("alerts"),
          icon: Bell,
        },
      ]
    : [
        { id: "draft", href: "/draft", label: tNav("draft"), icon: Layers },
        { id: "match", href: "/matches", label: tNav("match"), icon: Swords },
        { id: "roster", href: "/rosters", label: tNav("roster"), icon: Shield },
        { id: "alerts", href: "/alerts", label: tNav("alerts"), icon: Bell },
      ];

  const handleLocaleChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLocale = event.target.value as AppLocale;
    router.replace(pathname || "/", { locale: nextLocale });
  };

  const handleSignOut = async () => {
    const supabase = createBrowserSupabaseClient();
    await supabase.auth.signOut();
    router.refresh();
  };

  const isActivePath = (href: string) => {
    if (href === "/") {
      return pathname === "/" || pathname === "";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-background text-foreground">
      {/* Top 48px Arena Broadcast Ticker (Desktop & Mobile Compact Header) */}
      <header
        data-testid="broadcast-ticker"
        className="sticky top-0 z-30 flex h-12 w-full shrink-0 items-center justify-between border-b border-border bg-card px-3 md:px-4"
        style={{
          borderBottomWidth: "3px",
          borderBottomColor: "var(--league-accent)",
        }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-sm px-1.5 py-1 text-foreground transition-colors duration-150 ease-out hover:bg-secondary"
          >
            <Radio
              className="size-4 shrink-0 text-crimson"
              aria-hidden="true"
            />
            <span className="font-broadcast-heading text-base font-bold tracking-wider">
              {tCommon("brandShort")}
            </span>
            <span className="hidden font-broadcast-heading text-xs font-semibold text-muted-foreground lg:inline">
              {tCommon("broadcastTag")}
            </span>
          </Link>

          <span className="hidden h-4 w-px bg-border md:inline-block" />

          {/* Live Broadcast Ticker Telemetry (Desktop >= 1024px) */}
          <div className="hidden items-center gap-3 text-xs lg:flex">
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry font-medium text-info">
              {tCommon("regulationBadge")}
            </span>
            <span className="font-telemetry text-muted-foreground">
              {tTicker("formatLabel")}
            </span>
            <span className="hidden font-telemetry text-muted-foreground xl:inline">
              {tTicker("windowLabel")}:{" "}
              <strong className="font-semibold text-foreground">
                {tTicker("windowDates")}
              </strong>
            </span>
          </div>
        </div>

        {/* Right Controls: Theme Toggle, 11-Locale Switcher, QA Trigger, Auth */}
        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <button
            type="button"
            data-testid="theme-toggle"
            onClick={toggleTheme}
            aria-label={tTheme("toggleLabel")}
            title={
              theme === "dark"
                ? tTheme("switchToLight")
                : tTheme("switchToDark")
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-border bg-secondary px-2 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-card md:min-h-[32px] md:min-w-[32px]"
          >
            {theme === "dark" ? (
              <Sun className="size-4 text-gold" aria-hidden="true" />
            ) : (
              <Moon className="size-4 text-info" aria-hidden="true" />
            )}
            <span className="hidden xl:inline">
              {theme === "dark"
                ? tTheme("switchToLight")
                : tTheme("switchToDark")}
            </span>
          </button>

          <label className="relative inline-flex min-h-[44px] items-center rounded-sm border border-border bg-secondary px-2 text-xs text-foreground transition-colors duration-150 ease-out hover:bg-card md:min-h-[32px]">
            <Globe
              className="mr-1.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="sr-only">{tLocale("selectorLabel")}</span>
            <select
              data-testid="locale-switcher"
              aria-label={tLocale("selectorLabel")}
              value={locale}
              onChange={handleLocaleChange}
              className="max-w-[84px] cursor-pointer rounded-sm bg-transparent py-1 pr-1 text-xs font-medium text-foreground outline-none md:max-w-[130px]"
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option
                  key={loc}
                  value={loc}
                  className="bg-card text-foreground"
                >
                  {LOCALE_LABELS[loc]}
                </option>
              ))}
            </select>
          </label>

          {qaSlot}

          {coach ? (
            <div className="flex items-center gap-1.5">
              <div
                data-avatar="true"
                className="flex size-7 items-center justify-center rounded-full border border-border bg-secondary font-telemetry text-xs font-semibold text-foreground"
                title={coach.email ?? coach.displayName}
              >
                {coach.displayName.slice(0, 2).toUpperCase()}
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                aria-label={tCommon("signOut")}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-sm border border-border bg-secondary px-2 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-card md:min-h-[32px] md:min-w-0"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{tCommon("signOut")}</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              data-testid="header-signin-link"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm bg-crimson px-2.5 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90 md:min-h-[32px] md:min-w-0"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{tCommon("signIn")}</span>
            </Link>
          )}
        </div>
      </header>

      {/* Main Workspace Container: Desktop Left Rail + Fluid Main Stage */}
      <div className="flex min-w-0 flex-1">
        {/* Desktop Collapsible Left Navigation Rail (220px expanded / 64px collapsed) */}
        <aside
          data-testid="left-nav-rail"
          data-collapsed={railCollapsed ? "true" : "false"}
          className={cn(
            "hidden shrink-0 flex-col border-r border-border bg-card transition-colors duration-150 ease-out md:flex",
            railCollapsed ? "w-16" : "w-[220px]"
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            {!railCollapsed && (
              <span className="font-broadcast-heading text-xs font-bold tracking-wider text-muted-foreground">
                {tCommon("brandFull")}
              </span>
            )}
            <button
              type="button"
              data-testid="rail-collapse-toggle"
              onClick={() => setRailCollapsed((prev) => !prev)}
              aria-label={
                railCollapsed
                  ? tCommon("expandRail")
                  : tCommon("collapseRail")
              }
              className="inline-flex size-8 items-center justify-center rounded-sm border border-border bg-secondary text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
            >
              {railCollapsed ? (
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav
            aria-label="Primary navigation"
            className="flex flex-1 flex-col gap-1 p-2"
          >
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActivePath(item.href);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  title={railCollapsed ? item.label : undefined}
                  className={cn(
                    "relative flex h-10 items-center gap-3 rounded-sm px-3 text-sm font-medium transition-colors duration-150 ease-out",
                    active
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
                    railCollapsed && "justify-center px-0"
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1 bottom-1 w-[3px] rounded-sm"
                      style={{ backgroundColor: "var(--league-accent)" }}
                    />
                  )}
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {!railCollapsed && (
                    <span className="truncate">{item.label}</span>
                  )}
                </Link>
              );
            })}
          </nav>

          {!railCollapsed && (
            <div className="border-t border-border p-3">
              <div className="rounded-md border border-border bg-secondary p-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{tTicker("nextOtsLock")}</span>
                  <span className="rounded-sm bg-emerald/15 px-1.5 py-0.5 font-telemetry text-emerald">
                    {tCommon("statusOtsReady")}
                  </span>
                </div>
                <p className="mt-1 font-telemetry text-sm font-semibold text-foreground">
                  00:42:18
                </p>
              </div>
            </div>
          )}
        </aside>

        {/* Main Stage + Persistent Legal Footer */}
        <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 md:px-6 md:py-6">
            {children}
          </main>
          <LegalDisclaimerFooter />
        </div>
      </div>

      {/* Mobile Companion Shell (< 768px): Fixed 4-Tab Bottom Dock (44x44px min targets) */}
      <nav
        data-testid="mobile-bottom-dock"
        aria-label="Mobile companion navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-4 border-t border-border bg-card md:hidden"
      >
        {mobileDockItems.map((tab) => {
          const Icon = tab.icon;
          const active = isActivePath(tab.href);
          return (
            <Link
              key={tab.id}
              href={tab.href}
              data-testid={`mobile-dock-tab-${tab.id}`}
              className={cn(
                "relative flex min-h-[48px] min-w-[44px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors duration-150 ease-out",
                active
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 top-0 h-[2px] bg-crimson"
                />
              )}
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
