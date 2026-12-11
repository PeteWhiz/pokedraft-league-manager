"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  Bell,
  Crown,
  Database,
  Globe,
  Home,
  Layers,
  LogIn,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Radio,
  Settings,
  Sun,
  Swords,
  Ticket,
  Trophy,
  Users,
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
import { humanizeLabel } from "@/lib/i18n/humanize-labels";

export interface AuthenticatedCoachSummary {
  id: string;
  email: string | null;
  displayName: string;
}

export interface NavLeagueSummary {
  id: string;
  slug: string;
  name: string;
  status: string;
  role: "commissioner" | "co_commissioner" | "coach" | "spectator";
  teamName: string;
  draftStatus: string | null;
}

interface ArenaShellProps {
  children: React.ReactNode;
  coach: AuthenticatedCoachSummary | null;
  isPlatformAdmin?: boolean;
  userLeagues?: NavLeagueSummary[];
  pendingInvitesCount?: number;
  qaSlot?: React.ReactNode;
}

export function ArenaShell({
  children,
  coach,
  isPlatformAdmin = false,
  userLeagues = [],
  pendingInvitesCount = 0,
  qaSlot,
}: ArenaShellProps) {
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

  // Detect active league from URL (`/leagues/[id]/...` or `/m/leagues/[id]/...`) or default to first league
  const routeLeagueMatch =
    pathname?.match(/^\/leagues\/([^/]+)/) ??
    pathname?.match(/^\/m\/leagues\/([^/]+)/);
  const routeLeagueIdOrSlug =
    routeLeagueMatch?.[1] &&
    routeLeagueMatch[1] !== "new" &&
    routeLeagueMatch[1] !== "create"
      ? routeLeagueMatch[1]
      : null;

  const activeLeague =
    userLeagues.find(
      (l) => l.id === routeLeagueIdOrSlug || l.slug === routeLeagueIdOrSlug
    ) ??
    userLeagues[0] ??
    null;

  const isActiveCommissioner =
    activeLeague !== null &&
    (activeLeague.role === "commissioner" ||
      activeLeague.role === "co_commissioner");

  const showDraftTab =
    activeLeague !== null &&
    (activeLeague.status === "setup" ||
      activeLeague.status === "drafting" ||
      activeLeague.draftStatus === "scheduled" ||
      activeLeague.draftStatus === "live" ||
      activeLeague.draftStatus === "paused");

  const draftHref =
    activeLeague !== null
      ? activeLeague.draftStatus === "live" ||
        activeLeague.draftStatus === "paused" ||
        activeLeague.status === "drafting"
        ? `/leagues/${activeLeague.id}/draft`
        : `/leagues/${activeLeague.id}/draft/lobby`
      : "/leagues/create";

  const draftTabLabel =
    activeLeague?.draftStatus === "live" ||
    activeLeague?.draftStatus === "paused" ||
    activeLeague?.status === "drafting"
      ? tNav("draftRoom")
      : tNav("draftLobby");

  // Strict Role & Participation-Aware Navigation Items
  type NavItem = {
    id: string;
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  };

  const navItems: NavItem[] = [];

  if (!coach) {
    // Logged Out: NO league tabs rendered
    navItems.push({
      id: "home",
      href: "/",
      label: tNav("overview"),
      icon: Home,
    });
    navItems.push({
      id: "sign-in",
      href: "/login",
      label: tCommon("signIn"),
      icon: LogIn,
    });
  } else if (userLeagues.length === 0 || !activeLeague) {
    // Logged In, 0 Active Leagues: Onboarding actions only; zero league-scoped tabs
    navItems.push({
      id: "home",
      href: "/",
      label: tNav("overview"),
      icon: Home,
    });
    navItems.push({
      id: "create-league",
      href: "/leagues/create",
      label: tNav("createLeague"),
      icon: PlusCircle,
    });
    navItems.push({
      id: "join-league",
      href: "/join",
      label:
        pendingInvitesCount > 0
          ? `${tNav("joinLeague")} (${pendingInvitesCount})`
          : tNav("joinLeague"),
      icon: Ticket,
    });
  } else {
    // Logged In, >= 1 League: Full league-scoped tabs for the selected league
    navItems.push({
      id: "hub",
      href: `/leagues/${activeLeague.id}`,
      label: tNav("leagueHub"),
      icon: Crown,
    });
    if (showDraftTab) {
      navItems.push({
        id: "draft",
        href: draftHref,
        label: draftTabLabel,
        icon: Layers,
      });
    }
    navItems.push({
      id: "matches",
      href: `/leagues/${activeLeague.id}/matches`,
      label: tNav("match"),
      icon: Swords,
    });
    navItems.push({
      id: "standings",
      href: `/leagues/${activeLeague.id}/standings`,
      label: tNav("standings"),
      icon: Trophy,
    });
    navItems.push({
      id: "transactions",
      href: `/leagues/${activeLeague.id}/trades`,
      label: tNav("transactions"),
      icon: ArrowLeftRight,
    });
    if (isActiveCommissioner) {
      navItems.push({
        id: "settings",
        href: `/leagues/${activeLeague.id}/governance`,
        label: tNav("leagueSettings"),
        icon: Settings,
      });
    }
    navItems.push({
      id: "create-league",
      href: "/leagues/create",
      label: tNav("createLeague"),
      icon: PlusCircle,
    });
    navItems.push({
      id: "join-league",
      href: "/join",
      label: tNav("joinLeague"),
      icon: Ticket,
    });
  }

  // Admin Format Registry strictly rendered ONLY when profiles.is_platform_admin === true
  if (coach && isPlatformAdmin) {
    navItems.push({
      id: "admin",
      href: "/admin/format-registry",
      label: tNav("admin"),
      icon: Database,
    });
  }

  // Mobile Dock (only rendered when coach participates in >= 1 league)
  const isMobileCompanionRoute = pathname?.startsWith("/m/") ?? false;
  const mobileDockItems =
    coach && activeLeague
      ? isMobileCompanionRoute
        ? [
            {
              id: "draft",
              href: `/m/leagues/${activeLeague.id}/draft`,
              label: tNav("draft"),
              icon: Layers,
            },
            {
              id: "match",
              href: `/m/leagues/${activeLeague.id}/match`,
              label: tNav("match"),
              icon: Swords,
            },
            {
              id: "roster",
              href: `/m/leagues/${activeLeague.id}/roster`,
              label: tNav("roster"),
              icon: Users,
            },
            {
              id: "alerts",
              href: `/m/leagues/${activeLeague.id}/alerts`,
              label: tNav("alerts"),
              icon: Bell,
            },
          ]
        : [
            {
              id: "hub",
              href: `/leagues/${activeLeague.id}`,
              label: tNav("leagueHub"),
              icon: Crown,
            },
            {
              id: "draft",
              href: draftHref,
              label: tNav("draft"),
              icon: Layers,
            },
            {
              id: "match",
              href: `/leagues/${activeLeague.id}/matches`,
              label: tNav("match"),
              icon: Swords,
            },
            {
              id: "standings",
              href: `/leagues/${activeLeague.id}/standings`,
              label: tNav("standings"),
              icon: Trophy,
            },
          ]
      : [];

  const handleLocaleChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLocale = event.target.value as AppLocale;
    router.replace(pathname || "/", { locale: nextLocale });
  };

  const handleLeagueSwitch = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextId = event.target.value;
    if (nextId) {
      router.push(`/leagues/${nextId}`);
    }
  };

  const handleSignOut = async () => {
    const supabase = createBrowserSupabaseClient();
    await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  };

  const isActivePath = (href: string) => {
    if (href === "/") {
      return pathname === "/" || pathname === "";
    }
    if (activeLeague && href === `/leagues/${activeLeague.id}`) {
      return pathname === `/leagues/${activeLeague.id}` || pathname === `/leagues/${activeLeague.slug}`;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-background text-foreground">
      {/* Top 48px Arena Broadcast Ticker */}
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

          {/* League Switcher (only shown when participating in >= 1 league) */}
          {coach && activeLeague && (
            <div
              data-testid="league-switcher"
              className="hidden items-center gap-2 md:flex"
            >
              <select
                aria-label={tNav("switchLeague")}
                data-testid="league-switcher-select"
                value={activeLeague.id}
                onChange={handleLeagueSwitch}
                className="h-7 max-w-[200px] rounded-sm border border-border bg-secondary px-2 text-xs font-semibold text-foreground outline-none focus:border-info"
              >
                {userLeagues.map((lg) => (
                  <option key={lg.id} value={lg.id}>
                    {lg.name}
                  </option>
                ))}
              </select>
              <span className="hidden rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-telemetry text-[10px] font-semibold text-gold xl:inline">
                {humanizeLabel(activeLeague.status, locale)}
              </span>
            </div>
          )}

          {/* Regulation Ticker Telemetry when not showing league switcher */}
          {(!coach || !activeLeague) && (
            <div className="hidden items-center gap-3 text-xs lg:flex">
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry font-medium text-info">
                {tCommon("regulationBadge")}
              </span>
              <span className="font-telemetry text-muted-foreground">
                {tTicker("formatLabel")}
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Theme Toggle, Locale Switcher, QA Slot, Auth */}
        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <button
            type="button"
            data-testid="theme-toggle"
            onClick={toggleTheme}
            aria-label={tTheme("toggleLabel")}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:border-info"
          >
            {theme === "dark" ? (
              <Sun className="size-3.5 text-gold" aria-hidden="true" />
            ) : (
              <Moon className="size-3.5 text-info" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {theme === "dark"
                ? tTheme("switchToLight")
                : tTheme("switchToDark")}
            </span>
          </button>

          <label className="relative inline-flex items-center">
            <Globe
              className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="sr-only">{tLocale("selectorLabel")}</span>
            <select
              data-testid="locale-switcher"
              value={locale}
              onChange={handleLocaleChange}
              aria-label={tLocale("selectorLabel")}
              className="h-8 appearance-none rounded-sm border border-border bg-secondary pr-2.5 pl-7 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:border-info focus:border-info focus:outline-none"
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc} value={loc}>
                  {LOCALE_LABELS[loc]}
                </option>
              ))}
            </select>
          </label>

          {qaSlot}

          {coach ? (
            <div className="flex items-center gap-1.5">
              <span
                data-testid="auth-coach-badge"
                data-avatar="true"
                title={coach.email ?? coach.displayName}
                className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-secondary font-telemetry text-xs font-bold text-foreground"
              >
                {coach.displayName.slice(0, 2).toUpperCase()}
              </span>
              <button
                type="button"
                data-testid="sign-out-button"
                onClick={handleSignOut}
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:border-crimson hover:text-crimson"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">{tCommon("signOut")}</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              data-testid="nav-sign-in"
              className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-crimson px-3 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              <span>{tCommon("signIn")}</span>
            </Link>
          )}
        </div>
      </header>

      {/* Body Layout: Collapsible Desktop Left Rail + Main Stage */}
      <div className="flex flex-1">
        <aside
          data-testid="left-nav-rail"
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
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActivePath(item.href);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  data-testid={`nav-item-${item.id}`}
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
                  <Icon className="size-4 shrink-0" aria-hidden={true} />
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
                  <span>{tCommon("regulationBadge")}</span>
                </div>
                <p className="mt-1 font-telemetry text-xs font-semibold text-foreground">
                  {tTicker("formatLabel")}
                </p>
              </div>
            </div>
          )}
        </aside>

        {/* Main Stage + Persistent Legal Footer */}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            mobileDockItems.length > 0 ? "pb-16 md:pb-0" : "pb-0"
          )}
        >
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 md:px-6 md:py-6">
            {children}
          </main>
          <LegalDisclaimerFooter />
        </div>
      </div>

      {/* Mobile Companion Dock: only visible when participating in >= 1 league */}
      {mobileDockItems.length > 0 && (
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
                <Icon className="size-5 shrink-0" aria-hidden={true} />
                <span className="truncate">{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
