import { Crown, Lock, LogIn, ShieldAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  OnboardingHome,
  type OnboardingLeagueCard,
  type PendingInviteCard,
} from "@/components/home/onboarding-home";

const SPRITE_BASE_URL =
  process.env.NEXT_PUBLIC_SPRITE_CDN_BASE_URL ??
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";

const FEATURED_POOL = [
  {
    slug: "incineroar",
    spriteFile: "727.png",
    speciesKey: "speciesIncineroar",
    abilityKey: "abilityIntimidate",
    itemKey: "itemSafetyGoggles",
    moveKey: "moveFakeOut",
    cost: 20,
    tier: "S",
    isMega: false,
  },
  {
    slug: "charizard-mega-y",
    spriteFile: "10035.png",
    speciesKey: "speciesCharizardMegaY",
    abilityKey: "abilityDrought",
    itemKey: "itemCharizarditeY",
    moveKey: "moveHeatWave",
    cost: 19,
    tier: "S",
    isMega: true,
  },
  {
    slug: "rillaboom",
    spriteFile: "812.png",
    speciesKey: "speciesRillaboom",
    abilityKey: "abilityGrassySurge",
    itemKey: "itemAssaultVest",
    moveKey: "moveGrassyGlide",
    cost: 19,
    tier: "S",
    isMega: false,
  },
  {
    slug: "metagross-mega",
    spriteFile: "10076.png",
    speciesKey: "speciesMetagrossMega",
    abilityKey: "abilityToughClaws",
    itemKey: "itemMetagrossite",
    moveKey: "moveProtect",
    cost: 19,
    tier: "S",
    isMega: true,
  },
] as const;

export default async function HomePage() {
  const tCommon = await getTranslations("common");
  const tDash = await getTranslations("dashboard");
  const tEntities = await getTranslations("entities");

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

    const { data: memberRows } = await supabase
      .from("league_members")
      .select(
        "league_id, role, team_name, leagues ( id, slug, name, description, status, icon_url, banner_url )"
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

      for (const s of sessionRows ?? []) {
        if (!draftStatusByLeague.has(s.league_id)) {
          draftStatusByLeague.set(s.league_id, s.status);
        }
      }
    }

    const leagues: OnboardingLeagueCard[] = (memberRows ?? [])
      .map((row) => {
        const lg = Array.isArray(row.leagues) ? row.leagues[0] : row.leagues;
        if (!lg) return null;
        return {
          id: lg.id,
          slug: lg.slug,
          name: lg.name,
          description: lg.description,
          status: lg.status,
          role: row.role,
          teamName: row.team_name,
          iconUrl: lg.icon_url,
          bannerUrl: lg.banner_url,
          draftStatus: draftStatusByLeague.get(lg.id) ?? null,
        };
      })
      .filter((x): x is OnboardingLeagueCard => x !== null);

    let pendingInvites: PendingInviteCard[] = [];
    if (user.email) {
      const { data: inviteRows } = await supabase
        .from("league_invites")
        .select("id, token, league_id, invited_email, leagues ( name )")
        .eq("invite_type", "email")
        .eq("status", "active")
        .ilike("invited_email", user.email);

      pendingInvites = (inviteRows ?? []).map((inv) => {
        const lg = Array.isArray(inv.leagues) ? inv.leagues[0] : inv.leagues;
        return {
          id: inv.id,
          token: inv.token,
          leagueId: inv.league_id,
          leagueName: lg?.name ?? "Invited Private League",
          invitedEmail: inv.invited_email ?? user.email ?? "",
        };
      });
    }

    return (
      <OnboardingHome
        coachDisplayName={displayName}
        leagues={leagues}
        pendingInvites={pendingInvites}
      />
    );
  }

  // Logged Out: Public Arena Broadcast Landing Page (strictly hides all league tabs/flows)
  return (
    <div className="flex flex-col gap-6" data-testid="public-landing-page">
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-6 md:flex-row md:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-sm bg-crimson px-2 py-0.5 font-telemetry text-[11px] font-bold text-white">
              {tCommon("liveStatus")}
            </span>
            <span className="inline-flex items-center rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
              {tCommon("regulationBadge")}
            </span>
          </div>
          <h1 className="mt-2 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            {tDash("title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tDash("subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/login"
            data-testid="landing-sign-in-cta"
            className="inline-flex h-10 items-center gap-2 rounded-sm bg-crimson px-4 text-sm font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
          >
            <LogIn className="size-4" aria-hidden="true" />
            {tCommon("signIn")} (Google / Discord)
          </Link>
        </div>
      </section>

      {/* Featured Regulation Set M-D Competitive Pool */}
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            {tDash("poolHeading")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tDash("poolSubheading")}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {FEATURED_POOL.map((mon) => (
            <article
              key={mon.slug}
              className="flex flex-col justify-between rounded-md border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-telemetry text-[11px] font-bold text-foreground">
                      {mon.tier}
                    </span>
                    {mon.isMega && (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-gold">
                        <Crown className="size-3" aria-hidden="true" />
                        MEGA
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 truncate font-broadcast-heading text-lg font-bold text-foreground">
                    {tEntities(mon.speciesKey)}
                  </h3>
                </div>

                <div className="flex size-16 shrink-0 items-center justify-center rounded-sm border border-border bg-secondary p-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${SPRITE_BASE_URL}/${mon.spriteFile}`}
                    alt={tEntities(mon.speciesKey)}
                    width={56}
                    height={56}
                    loading="lazy"
                    className="size-14 object-contain"
                  />
                </div>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1.5 border-t border-border pt-3 text-xs">
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {tDash("abilityLabel")}
                  </dt>
                  <dd className="truncate font-medium text-foreground">
                    {tEntities(mon.abilityKey)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {tDash("itemLabel")}
                  </dt>
                  <dd className="truncate font-medium text-foreground">
                    {tEntities(mon.itemKey)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {tDash("moveLabel")}
                  </dt>
                  <dd className="truncate font-medium text-foreground">
                    {tEntities(mon.moveKey)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-[11px] text-muted-foreground">
                    {tDash("costLabel")}
                  </dt>
                  <dd className="font-telemetry text-sm font-bold text-gold">
                    {mon.cost} {tCommon("pts")}
                  </dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>

      {/* Integrity Pillars */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-md border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ShieldAlert className="size-4 text-emerald" aria-hidden="true" />
            {tDash("rlsStatusTitle")}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {tDash("rlsStatusBody")}
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Lock className="size-4 text-gold" aria-hidden="true" />
            {tDash("lockStatusTitle")}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {tDash("lockStatusBody")}
          </p>
        </div>
      </section>
    </div>
  );
}
