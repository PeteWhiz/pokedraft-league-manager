import {
  CheckCircle2,
  Crown,
  Layers,
  Lock,
  ShieldAlert,
  Swords,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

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

export default async function ArenaOverviewPage() {
  const tCommon = await getTranslations("common");
  const tDash = await getTranslations("dashboard");
  const tEntities = await getTranslations("entities");

  return (
    <div className="flex flex-col gap-6">
      {/* Arena Command Header Banner */}
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 md:flex-row md:items-center">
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
            href="/leagues/new"
            data-testid="create-league-cta"
            className="inline-flex h-10 items-center gap-2 rounded-sm bg-crimson px-4 text-sm font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
          >
            <Crown className="size-4" aria-hidden="true" />
            Create League
          </Link>
          <Link
            href="/draft"
            className="inline-flex h-10 items-center gap-2 rounded-sm border border-border bg-secondary px-4 text-sm font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background"
          >
            <Layers className="size-4" aria-hidden="true" />
            {tDash("liveDraftCta")}
          </Link>
          <Link
            href="/matches"
            className="inline-flex h-10 items-center gap-2 rounded-sm border border-border bg-secondary px-4 text-sm font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background"
          >
            <Swords className="size-4" aria-hidden="true" />
            {tDash("openMatchesCta")}
          </Link>
        </div>
      </section>

      {/* Featured Regulation Set M-D Pool */}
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

                {/* Pokémon Sprite strictly from NEXT_PUBLIC_SPRITE_CDN_BASE_URL with object-contain */}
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

      {/* Playoff Bracket Preview (Slot #3 for --league-accent connector lines) & Governance */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-5 lg:col-span-7">
          <div>
            <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
              {tDash("bracketHeading")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tDash("bracketSubheading")}
            </p>
          </div>

          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-11">
            {/* Semifinals */}
            <div className="flex flex-col gap-3 sm:col-span-5">
              <div className="rounded-md border border-border bg-secondary p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    <span className="mr-1.5 font-telemetry text-gold">1z</span>
                    Crimson Vanguard
                  </span>
                  <span className="font-telemetry font-bold text-emerald">2</span>
                </div>
                <div className="my-1.5 h-px bg-border" />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    <span className="mr-1.5 font-telemetry text-muted-foreground">
                      4x
                    </span>
                    Delta Tailwind
                  </span>
                  <span className="font-telemetry text-muted-foreground">1</span>
                </div>
              </div>

              <div className="rounded-md border border-border bg-secondary p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    <span className="mr-1.5 font-telemetry text-gold">2x</span>
                    Alpha Sunroom
                  </span>
                  <span className="font-telemetry font-bold text-amber">1</span>
                </div>
                <div className="my-1.5 h-px bg-border" />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    <span className="mr-1.5 font-telemetry text-muted-foreground">
                      3x
                    </span>
                    Beta Rainroom
                  </span>
                  <span className="font-telemetry text-amber">1</span>
                </div>
              </div>
            </div>

            {/* Playoff Bracket Connector Lines (Approved --league-accent slot #3) */}
            <div
              aria-hidden="true"
              className="hidden h-28 items-center sm:col-span-1 sm:flex"
            >
              <div
                className="h-full w-1/2 border-y-2 border-r-2"
                style={{ borderColor: "var(--league-accent)" }}
              />
              <div
                className="h-0.5 w-1/2"
                style={{ backgroundColor: "var(--league-accent)" }}
              />
            </div>

            {/* Grand Finals */}
            <div className="rounded-md border border-border bg-secondary p-3 sm:col-span-5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-gold">
                <span>GRAND FINALS · BO3</span>
                <span className="rounded-sm border border-amber/40 bg-amber/15 px-1.5 py-0.5 font-telemetry text-amber">
                  {tCommon("statusPending")}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  Crimson Vanguard
                </span>
                <span className="font-telemetry text-muted-foreground">—</span>
              </div>
              <div className="my-1.5 h-px bg-border" />
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">TBD (SF2 Winner)</span>
                <span className="font-telemetry text-muted-foreground">—</span>
              </div>
            </div>
          </div>
        </section>

        {/* Governance & Integrity Telemetry */}
        <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-5 lg:col-span-5">
          <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            {tDash("governanceHeading")}
          </h2>

          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-border bg-secondary p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <ShieldAlert
                    className="size-4 text-emerald"
                    aria-hidden="true"
                  />
                  {tDash("rlsStatusTitle")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-sm border border-emerald/40 bg-emerald/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-emerald">
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                  {tCommon("statusConfirmed")}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {tDash("rlsStatusBody")}
              </p>
            </div>

            <div className="rounded-md border border-border bg-secondary p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Lock className="size-4 text-gold" aria-hidden="true" />
                  {tDash("lockStatusTitle")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-gold">
                  LOCKED
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {tDash("lockStatusBody")}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
