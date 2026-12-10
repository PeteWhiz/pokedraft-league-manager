"use client";

import * as React from "react";
import { Crown, ListPlus, Search, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  validateDraftPickEconomy,
  type DraftBoardSpecies,
  type DraftEconomyConfig,
  type DraftEconomyState,
} from "@/lib/engine/draft-economy";
import { deriveVgcUtilityTags } from "@/lib/engine/roster-synergy";

const SPRITE_BASE_URL =
  process.env.NEXT_PUBLIC_SPRITE_CDN_BASE_URL ??
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";

interface DraftBoardProps {
  speciesPool: readonly DraftBoardSpecies[];
  takenSpeciesIds: ReadonlySet<string>;
  queuedSpeciesIds: ReadonlySet<string>;
  economyState: DraftEconomyState;
  economyConfig: DraftEconomyConfig;
  isCallerTurn: boolean;
  isSubmitting: boolean;
  onDraftPick: (speciesId: string) => void;
  onAddToQueue: (speciesId: string) => void;
}

export function DraftBoard({
  speciesPool,
  takenSpeciesIds,
  queuedSpeciesIds,
  economyState,
  economyConfig,
  isCallerTurn,
  isSubmitting,
  onDraftPick,
  onAddToQueue,
}: DraftBoardProps) {
  const [search, setSearch] = React.useState("");
  const [tierFilter, setTierFilter] = React.useState<string>("ALL");
  const [megaOnly, setMegaOnly] = React.useState(false);
  const [availableOnly, setAvailableOnly] = React.useState(true);

  const filteredSpecies = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return speciesPool.filter((sp) => {
      if (availableOnly && takenSpeciesIds.has(sp.speciesId)) return false;
      if (megaOnly && !sp.isMega) return false;
      if (tierFilter !== "ALL" && sp.tierLabel !== tierFilter) return false;
      if (q.length > 0) {
        const matchesName =
          sp.nameEn.toLowerCase().includes(q) ||
          sp.slug.toLowerCase().includes(q) ||
          sp.typePrimary.toLowerCase().includes(q) ||
          (sp.typeSecondary?.toLowerCase().includes(q) ?? false);
        if (!matchesName) return false;
      }
      return true;
    });
  }, [speciesPool, availableOnly, megaOnly, tierFilter, search, takenSpeciesIds]);

  return (
    <section
      data-testid="draft-board-panel"
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-4"
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            Frozen Board Snapshot ({speciesPool.length} Legal Species)
          </h2>
          <p className="text-xs text-muted-foreground">
            Remaining Budget:{" "}
            <strong
              data-testid="coach-remaining-budget"
              className="font-telemetry text-gold"
            >
              {economyState.remainingBudget} PTS
            </strong>{" "}
            · Roster:{" "}
            <strong className="font-telemetry text-foreground">
              {economyState.draftedCount}/{economyConfig.maxRosterSize}
            </strong>
          </p>
        </div>

        <label className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="draft-board-search"
            placeholder="Search species or type..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full rounded-sm border border-border bg-secondary pl-8 pr-3 text-xs text-foreground outline-none focus:border-info sm:w-64"
          />
        </label>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(["ALL", "S", "A", "B", "C", "D"] as const).map((tier) => (
          <button
            key={tier}
            type="button"
            onClick={() => setTierFilter(tier)}
            className={cn(
              "h-7 rounded-sm border px-2.5 font-telemetry text-xs font-semibold transition-colors duration-150 ease-out",
              tierFilter === tier
                ? "border-crimson bg-crimson text-white"
                : "border-border bg-secondary text-muted-foreground hover:text-foreground"
            )}
          >
            {tier === "ALL" ? "ALL TIERS" : `TIER ${tier}`}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setMegaOnly((v) => !v)}
          className={cn(
            "inline-flex h-7 items-center gap-1 rounded-sm border px-2.5 text-xs font-semibold transition-colors duration-150 ease-out",
            megaOnly
              ? "border-gold bg-gold/20 text-gold"
              : "border-border bg-secondary text-muted-foreground hover:text-foreground"
          )}
        >
          <Crown className="size-3" aria-hidden="true" />
          Mega
        </button>

        <button
          type="button"
          onClick={() => setAvailableOnly((v) => !v)}
          className={cn(
            "h-7 rounded-sm border px-2.5 text-xs font-semibold transition-colors duration-150 ease-out",
            availableOnly
              ? "border-emerald/50 bg-emerald/15 text-emerald"
              : "border-border bg-secondary text-muted-foreground hover:text-foreground"
          )}
        >
          {availableOnly ? "Available Only" : "Show Drafted"}
        </button>
      </div>

      {/* Species Rows */}
      <div className="max-h-[540px] overflow-y-auto rounded-sm border border-border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-border bg-secondary text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Species</th>
              <th className="px-2 py-2">Type</th>
              <th className="px-2 py-2">SPE</th>
              <th className="px-2 py-2">Utility</th>
              <th className="px-2 py-2">Cost</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {filteredSpecies.slice(0, 80).map((sp) => {
              const isTaken = takenSpeciesIds.has(sp.speciesId);
              const isQueued = queuedSpeciesIds.has(sp.speciesId);
              const validation = validateDraftPickEconomy({
                species: sp,
                economyState,
                config: economyConfig,
                takenSpeciesIds,
              });
              const canDraft = isCallerTurn && validation.valid && !isSubmitting;
              const tags = deriveVgcUtilityTags(sp);

              return (
                <tr
                  key={sp.speciesId}
                  data-testid={`board-row-${sp.slug}`}
                  className={cn(
                    "transition-colors duration-150 ease-out",
                    isTaken ? "opacity-45" : "hover:bg-secondary/60"
                  )}
                >
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-border bg-secondary p-0.5">
                        {sp.spritePath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`${SPRITE_BASE_URL}/${sp.spritePath}`}
                            alt={sp.nameEn}
                            width={32}
                            height={32}
                            loading="lazy"
                            className="size-8 object-contain"
                          />
                        ) : (
                          <span className="font-telemetry text-[10px] text-muted-foreground">
                            #{sp.dexNumber}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <span className="truncate">{sp.nameEn}</span>
                          {sp.isMega && (
                            <span className="inline-flex items-center gap-0.5 rounded-sm border border-gold/40 bg-gold/15 px-1 py-0.5 font-telemetry text-[9px] font-bold text-gold">
                              <Crown className="size-2.5" aria-hidden="true" />
                              MEGA
                            </span>
                          )}
                        </div>
                        <div className="font-telemetry text-[10px] text-muted-foreground">
                          #{sp.dexNumber} · Tier {sp.tierLabel}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="px-2 py-2 text-[11px] text-muted-foreground">
                    {sp.typePrimary}
                    {sp.typeSecondary ? ` / ${sp.typeSecondary}` : ""}
                  </td>

                  <td className="px-2 py-2 font-telemetry font-semibold text-foreground">
                    {sp.baseStats.spe}
                  </td>

                  <td className="px-2 py-2">
                    <div className="flex flex-wrap gap-1">
                      {tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>

                  <td className="px-2 py-2 font-telemetry font-bold text-gold">
                    {sp.pointCost}
                  </td>

                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`queue-species-${sp.slug}`}
                        disabled={isTaken || isQueued}
                        onClick={() => onAddToQueue(sp.speciesId)}
                        className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-secondary px-2 text-[11px] font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background disabled:opacity-40"
                      >
                        <ListPlus className="size-3" aria-hidden="true" />
                        {isQueued ? "Queued" : "Queue"}
                      </button>

                      <button
                        type="button"
                        data-testid={`draft-species-${sp.slug}`}
                        disabled={!canDraft}
                        title={validation.reason}
                        onClick={() => onDraftPick(sp.speciesId)}
                        className={cn(
                          "inline-flex h-7 items-center gap-1 rounded-sm px-2.5 text-[11px] font-semibold transition-colors duration-150 ease-out disabled:opacity-40",
                          canDraft
                            ? "bg-crimson text-white hover:bg-crimson/90"
                            : "border border-border bg-secondary text-muted-foreground"
                        )}
                      >
                        <Zap className="size-3" aria-hidden="true" />
                        Draft
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
