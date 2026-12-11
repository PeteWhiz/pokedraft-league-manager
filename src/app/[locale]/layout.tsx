import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { BroadcastThemeProvider } from "@/components/broadcast/theme-provider";
import {
  ArenaShell,
  type AuthenticatedCoachSummary,
  type NavLeagueSummary,
} from "@/components/broadcast/arena-shell";
import { StagingHarnessDrawer } from "@/components/qa/staging-harness-drawer";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();

  let coach: AuthenticatedCoachSummary | null = null;
  let isPlatformAdmin = false;
  let userLeagues: NavLeagueSummary[] = [];
  let pendingInvitesCount = 0;

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const displayName =
        (typeof user.user_metadata?.display_name === "string" &&
          user.user_metadata.display_name) ||
        (typeof user.user_metadata?.full_name === "string" &&
          user.user_metadata.full_name) ||
        user.email?.split("@")[0] ||
        "Coach";
      coach = {
        id: user.id,
        email: user.email ?? null,
        displayName,
      };

      const { data: profile } = await supabase
        .from("profiles")
        .select("is_platform_admin")
        .eq("id", user.id)
        .maybeSingle();

      isPlatformAdmin = Boolean(profile?.is_platform_admin);

      const { data: memberRows } = await supabase
        .from("league_members")
        .select(
          "league_id, role, team_name, leagues ( id, slug, name, status )"
        )
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("joined_at", { ascending: false });

      const leagueIds = (memberRows ?? []).map((m) => m.league_id);
      const draftStatusByLeague = new Map<string, string>();

      if (leagueIds.length > 0) {
        const { data: sessionRows } = await supabase
          .from("draft_sessions")
          .select("league_id, status, created_at")
          .in("league_id", leagueIds)
          .order("created_at", { ascending: false });

        for (const row of sessionRows ?? []) {
          if (!draftStatusByLeague.has(row.league_id)) {
            draftStatusByLeague.set(row.league_id, row.status);
          }
        }
      }

      userLeagues = (memberRows ?? [])
        .map((row) => {
          const leagueObj = Array.isArray(row.leagues)
            ? row.leagues[0]
            : row.leagues;
          if (!leagueObj) return null;
          return {
            id: leagueObj.id,
            slug: leagueObj.slug,
            name: leagueObj.name,
            status: leagueObj.status,
            role: row.role as NavLeagueSummary["role"],
            teamName: row.team_name,
            draftStatus: draftStatusByLeague.get(leagueObj.id) ?? null,
          };
        })
        .filter((item): item is NavLeagueSummary => item !== null);

      if (user.email) {
        const { count } = await supabase
          .from("league_invites")
          .select("id", { count: "exact", head: true })
          .eq("invite_type", "email")
          .eq("status", "active")
          .ilike("invited_email", user.email);
        pendingInvitesCount = count ?? 0;
      }
    }
  } catch {
    coach = null;
    isPlatformAdmin = false;
    userLeagues = [];
    pendingInvitesCount = 0;
  }

  const qaSlot = isQaHarnessEnabled() ? <StagingHarnessDrawer /> : null;

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <BroadcastThemeProvider>
        <ArenaShell
          coach={coach}
          isPlatformAdmin={isPlatformAdmin}
          userLeagues={userLeagues}
          pendingInvitesCount={pendingInvitesCount}
          qaSlot={qaSlot}
        >
          {children}
        </ArenaShell>
      </BroadcastThemeProvider>
    </NextIntlClientProvider>
  );
}
