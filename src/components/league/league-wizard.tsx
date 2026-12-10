"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  Palette,
  Scale,
  ShieldAlert,
  Sliders,
  Trophy,
  Users,
} from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DRAFT_ORDER_TYPES,
  ECONOMY_MODES,
  MATCH_FORMATS,
  ODD_COACH_BYE_MODES,
  SCHEDULE_FORMATS,
  SCORING_MODELS,
  TIMEOUT_FALLBACK_MODES,
  WAIVER_SYSTEMS,
  computeRulesetHash,
  createDefaultLeagueBranding,
  createDefaultLeagueConfig,
  createLeaguePayloadSchema,
  normalizeAndClampLeagueAccent,
  summarizeLeagueToggles,
  validatePoolMath,
  type LeagueBranding,
  type LeagueRulesetConfig,
} from "@/lib/governance/league-config";
import { createAndLockLeagueAction } from "@/app/[locale]/(desktop)/leagues/new/actions";

export interface WizardRegulationOption {
  id: string;
  code: string;
  name: string;
  battle_format: string;
  level_cap: number;
  starts_at: string;
  ends_at: string | null;
  legalSpeciesCount: number;
}

export interface WizardGimmickOption {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  max_per_roster: number;
}

export interface ClonedPresetPrefill {
  id: string;
  title: string;
  version: number;
  economyModel: "point_budget" | "tier_slot" | "open" | "auction";
  defaultBudget: number;
  regulationCode: string;
  entryCount: number;
}

interface LeagueWizardProps {
  regulations: WizardRegulationOption[];
  publicGimmicks: WizardGimmickOption[];
  isAuthenticated: boolean;
  userEmail: string | null;
  clonedPreset?: ClonedPresetPrefill | null;
}

const WIZARD_STEPS = [
  { num: 1, title: "Format & Mechanics", icon: Sliders },
  { num: 2, title: "Conferences & Divisions", icon: Layers },
  { num: 3, title: "Economy & Roster", icon: Trophy },
  { num: 4, title: "Draft Order & Clocks", icon: Clock },
  { num: 5, title: "Schedule Topology", icon: Users },
  { num: 6, title: "Scoring & Tiebreakers", icon: Scale },
  { num: 7, title: "Roster Governance", icon: ShieldAlert },
  { num: 8, title: "Branding & Lock", icon: Lock },
] as const;

const TIEBREAKER_LABELS: Record<string, string> = {
  game_diff: "Game Differential (GD)",
  h2h: "Head-to-Head (H2H)",
  swiss_owp: "Swiss Opponent Win % (OWP)",
  swiss_oowp: "Swiss Opp. Opp. Win % (OOWP)",
  ko_diff: "KO Differential",
  play_in: "Sudden-Death Play-In",
};

function slugifyLeagueName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function LeagueWizard({
  regulations,
  publicGimmicks,
  isAuthenticated,
  userEmail,
  clonedPreset = null,
}: LeagueWizardProps) {
  const router = useRouter();

  const defaultRegCode =
    clonedPreset?.regulationCode ??
    regulations.find((r) => r.code === "champions_reg_md")?.code ??
    regulations[0]?.code ??
    "champions_reg_md";

  const [step, setStep] = React.useState<number>(clonedPreset ? 3 : 1);
  const [config, setConfig] = React.useState<LeagueRulesetConfig>(() => {
    const base = createDefaultLeagueConfig();
    base.format.regulation_code = defaultRegCode;
    if (clonedPreset) {
      base.economy.economy_mode = clonedPreset.economyModel;
      base.economy.point_budget_cap = clonedPreset.defaultBudget;
    }
    return base;
  });
  const [branding, setBranding] = React.useState<LeagueBranding>(() =>
    createDefaultLeagueBranding()
  );
  const [slugEditedManually, setSlugEditedManually] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const activeRegulation =
    regulations.find((r) => r.code === config.format.regulation_code) ??
    regulations[0];

  const legalSpeciesCount = activeRegulation?.legalSpeciesCount ?? 200;

  const poolMath = React.useMemo(
    () =>
      validatePoolMath(
        config.draft.planned_coach_count,
        config.economy.max_roster_size,
        legalSpeciesCount
      ),
    [
      config.draft.planned_coach_count,
      config.economy.max_roster_size,
      legalSpeciesCount,
    ]
  );

  const clampedAccent = React.useMemo(
    () => normalizeAndClampLeagueAccent(branding.accent_color),
    [branding.accent_color]
  );

  const liveRulesetHash = React.useMemo(
    () => computeRulesetHash(config),
    [config]
  );

  const toggleSummary = React.useMemo(
    () => summarizeLeagueToggles(config),
    [config]
  );

  const payloadValidation = React.useMemo(
    () => createLeaguePayloadSchema.safeParse({ branding, config }),
    [branding, config]
  );

  const handleToggleGimmick = (slug: string) => {
    setConfig((prev) => {
      const exists = prev.format.enabled_gimmick_slugs.includes(slug);
      return {
        ...prev,
        format: {
          ...prev.format,
          enabled_gimmick_slugs: exists
            ? prev.format.enabled_gimmick_slugs.filter((s) => s !== slug)
            : [...prev.format.enabled_gimmick_slugs, slug],
        },
      };
    });
  };

  const moveTiebreaker = (index: number, direction: -1 | 1) => {
    setConfig((prev) => {
      const next = [...prev.scoring.tiebreaker_cascade];
      const target = index + direction;
      if (target < 0 || target >= next.length) {
        return prev;
      }
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return {
        ...prev,
        scoring: {
          ...prev.scoring,
          tiebreaker_cascade: next,
        },
      };
    });
  };

  const handleNameChange = (value: string) => {
    setBranding((prev) => ({
      ...prev,
      name: value,
      slug: slugEditedManually ? prev.slug : slugifyLeagueName(value),
    }));
  };

  const handleCreateAndLock = async () => {
    setSubmitError(null);
    if (!isAuthenticated) {
      setSubmitError("You must sign in before creating and locking a league.");
      return;
    }
    if (!poolMath.valid) {
      setSubmitError(poolMath.error ?? "Pool-size math check failed.");
      return;
    }
    if (!payloadValidation.success) {
      setSubmitError(
        payloadValidation.error.issues[0]?.message ??
          "Please fix validation errors before locking."
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await createAndLockLeagueAction({ branding, config });
      if (!result.ok) {
        setSubmitError(result.error);
        return;
      }
      router.push(`/leagues/${result.slug}`);
      router.refresh();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Unexpected error locking league."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isOddCoachCount = config.draft.planned_coach_count % 2 === 1;

  return (
    <div className="flex flex-col gap-5">
      {/* Page Header */}
      <section className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-5 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
              8-STEP GOVERNANCE WIZARD
            </span>
            <span className="rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-gold">
              SHA-256 IMMUTABLE LOCK
            </span>
          </div>
          <h1 className="mt-2 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            Create &amp; Lock Competitive League
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Configure all 28+ league parameters. Once locked,{" "}
            <code className="font-telemetry text-foreground">leagues.config</code>{" "}
            and the regulation pool snapshot cannot be mutated without a signed
            amendment.
          </p>
        </div>

        <div className="flex flex-col items-start gap-1 rounded-md border border-border bg-secondary px-3.5 py-2.5 md:items-end">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Authenticated Commissioner
          </span>
          {isAuthenticated ? (
            <span className="inline-flex items-center gap-1.5 font-telemetry text-xs font-semibold text-emerald">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {userEmail ?? "Signed In"}
            </span>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-sm bg-crimson px-2.5 py-1 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
            >
              Sign In Required
            </Link>
          )}
        </div>
      </section>

      {/* Horizontal 8-Step Broadcast Stepper */}
      <nav
        aria-label="League creation steps"
        data-testid="wizard-stepper"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
      >
        {WIZARD_STEPS.map((item) => {
          const Icon = item.icon;
          const isCurrent = step === item.num;
          const isCompleted = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              data-testid={`wizard-step-${item.num}`}
              onClick={() => setStep(item.num)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-sm border p-2.5 text-left transition-colors duration-150 ease-out",
                isCurrent
                  ? "border-crimson bg-secondary text-foreground"
                  : isCompleted
                    ? "border-emerald/40 bg-card text-foreground hover:bg-secondary"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary"
              )}
            >
              <div className="flex w-full items-center justify-between">
                <span className="font-telemetry text-[11px] font-bold">
                  0{item.num}
                </span>
                {isCompleted ? (
                  <Check className="size-3.5 text-emerald" aria-hidden="true" />
                ) : (
                  <Icon className="size-3.5" aria-hidden="true" />
                )}
              </div>
              <span className="line-clamp-1 text-xs font-medium">
                {item.title}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Active Step Form Panel */}
      <section className="rounded-md border border-border bg-card p-5 md:p-6">
        {/* STEP 1: Format & Mechanics */}
        {step === 1 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-1">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 1 · Format &amp; Battle Mechanics
              </h2>
              <p className="text-xs text-muted-foreground">
                Pokémon Champions Regulation Set M-D is the native v1 target.
                Legacy gimmicks are quarantined by database feature flag.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Official Regulation</span>
                <select
                  data-testid="input-regulation-code"
                  value={config.format.regulation_code}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      format: { ...prev.format, regulation_code: e.target.value },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {regulations.map((reg) => (
                    <option key={reg.id} value={reg.code}>
                      {reg.name} ({reg.legalSpeciesCount} legal)
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-col justify-center rounded-md border border-border bg-secondary px-3.5 py-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Active Regulation Window
                </span>
                <span className="mt-0.5 font-telemetry text-sm font-semibold text-foreground">
                  {activeRegulation
                    ? `${activeRegulation.starts_at.slice(0, 10)} — ${
                        activeRegulation.ends_at
                          ? activeRegulation.ends_at.slice(0, 10)
                          : "Ongoing"
                      }`
                    : "2026-12-02 — 2027-03-03"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                {
                  key: "enforce_active_date_window" as const,
                  label: "Enforce Active Date-Window Legality",
                  desc: "Warn or lock roster edits outside official regulation window.",
                },
                {
                  key: "level_50_auto_adjust" as const,
                  label: "Level 50 Auto-Adjust",
                  desc: "Normalize all team sheet validation checks to Level 50.",
                },
                {
                  key: "species_clause" as const,
                  label: "Species Clause",
                  desc: "Disallow duplicate Pokédex numbers on a single team sheet.",
                },
                {
                  key: "item_clause" as const,
                  label: "Item Clause",
                  desc: "Disallow duplicate held items across a coach's 6-Pokémon sheet.",
                },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-border bg-secondary p-3.5 transition-colors duration-150 ease-out hover:border-info/50"
                >
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      {toggle.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {toggle.desc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.format[toggle.key]}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        format: {
                          ...prev.format,
                          [toggle.key]: e.target.checked,
                        },
                      }))
                    }
                    className="mt-0.5 size-4 shrink-0 rounded-sm accent-crimson"
                  />
                </label>
              ))}
            </div>

            <div className="rounded-md border border-border bg-secondary p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Public v1 Gimmick Toggles (`is_public_v1 = TRUE`)
                </span>
                <span className="rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-gold">
                  LEGACY GIMMICKS QUARANTINED
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {publicGimmicks.map((gimmick) => {
                  const checked = config.format.enabled_gimmick_slugs.includes(
                    gimmick.slug
                  );
                  return (
                    <label
                      key={gimmick.id}
                      className="flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs font-medium text-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleGimmick(gimmick.slug)}
                        className="size-4 rounded-sm accent-crimson"
                      />
                      <span>{gimmick.name}</span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Terastallization, Dynamax, and Z-Moves remain hidden under
                gimmick_definitions.is_public_v1 = FALSE for Regulation Set M-D.
              </p>
            </div>
          </div>
        )}

        {/* STEP 2: Conferences & Divisions */}
        {step === 2 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-2">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 2 · Conferences &amp; Divisions
              </h2>
              <p className="text-xs text-muted-foreground">
                Define conference hierarchy, divisional alignment, and playoff
                seeding priority.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Conferences (1–4)
                </span>
                <input
                  type="number"
                  min={1}
                  max={4}
                  data-testid="input-conference-count"
                  value={config.structure.conference_count}
                  onChange={(e) => {
                    const nextConf = Math.max(
                      1,
                      Math.min(4, Number(e.target.value) || 1)
                    );
                    setConfig((prev) => ({
                      ...prev,
                      structure: {
                        ...prev.structure,
                        conference_count: nextConf,
                        division_count: Math.max(
                          prev.structure.division_count,
                          nextConf
                        ),
                      },
                    }));
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Divisions (1–16)</span>
                <input
                  type="number"
                  min={config.structure.conference_count}
                  max={16}
                  data-testid="input-division-count"
                  value={config.structure.division_count}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      structure: {
                        ...prev.structure,
                        division_count: Math.max(
                          prev.structure.conference_count,
                          Math.min(16, Number(e.target.value) || 1)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Inter-Conference Weight (0.00–1.00)
                </span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  data-testid="input-inter-conference-weight"
                  value={config.structure.inter_conference_weight}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      structure: {
                        ...prev.structure,
                        inter_conference_weight: Math.max(
                          0,
                          Math.min(1, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border bg-secondary p-4">
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Division Winner Seeding Priority
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  Guarantee top playoff seeds to division winners before wildcard
                  tiebreakers.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.structure.division_winner_seeding_priority}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    structure: {
                      ...prev.structure,
                      division_winner_seeding_priority: e.target.checked,
                    },
                  }))
                }
                className="size-4 rounded-sm accent-crimson"
              />
            </label>
          </div>
        )}

        {/* STEP 3: Draft Economy & Roster Size */}
        {step === 3 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-3">
            {clonedPreset && (
              <div
                data-testid="cloned-preset-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-gold/40 bg-gold/15 px-3 py-2 text-xs text-gold"
              >
                <span className="font-semibold">
                  Cloned Published Preset: {clonedPreset.title} (v
                  {clonedPreset.version})
                </span>
                <span className="font-telemetry">
                  {clonedPreset.economyModel} · {clonedPreset.defaultBudget} PTS ·{" "}
                  {clonedPreset.entryCount} entries
                </span>
              </div>
            )}
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 3 · Draft Economy &amp; Roster Bounds
              </h2>
              <p className="text-xs text-muted-foreground">
                Configure draft currency, roster capacity (6–12), game-day squad
                limits, and Mega captain caps.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Economy Mode</span>
                <select
                  data-testid="input-economy-mode"
                  value={config.economy.economy_mode}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        economy_mode: e.target
                          .value as LeagueRulesetConfig["economy"]["economy_mode"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {ECONOMY_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Point Budget Cap (Default 100)
                </span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  data-testid="input-point-budget-cap"
                  value={config.economy.point_budget_cap}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        point_budget_cap: Math.max(
                          0,
                          Math.min(500, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Mega / Captain Slot Cap
                </span>
                <input
                  type="number"
                  min={0}
                  max={4}
                  data-testid="input-captain-slot-cap"
                  value={config.economy.captain_slot_cap}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        captain_slot_cap: Math.max(
                          0,
                          Math.min(4, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Min Roster Size (6–12)
                </span>
                <input
                  type="number"
                  min={6}
                  max={12}
                  data-testid="input-min-roster-size"
                  value={config.economy.min_roster_size}
                  onChange={(e) => {
                    const nextMin = Math.max(
                      6,
                      Math.min(12, Number(e.target.value) || 6)
                    );
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        min_roster_size: nextMin,
                        max_roster_size: Math.max(
                          prev.economy.max_roster_size,
                          nextMin
                        ),
                      },
                    }));
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Max Roster Size (6–12)
                </span>
                <input
                  type="number"
                  min={config.economy.min_roster_size}
                  max={12}
                  data-testid="input-max-roster-size"
                  value={config.economy.max_roster_size}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        max_roster_size: Math.max(
                          prev.economy.min_roster_size,
                          Math.min(12, Number(e.target.value) || 6)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Active Game-Day Squad Size
                </span>
                <input
                  type="number"
                  min={4}
                  max={6}
                  data-testid="input-gameday-squad-size"
                  value={config.economy.active_gameday_squad_size}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      economy: {
                        ...prev.economy,
                        active_gameday_squad_size: Math.max(
                          4,
                          Math.min(6, Number(e.target.value) || 6)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>

            {/* Live Pool Math Indicator */}
            <div
              data-testid="pool-math-banner"
              className={cn(
                "flex items-center justify-between gap-3 rounded-md border p-3.5 text-xs",
                poolMath.valid
                  ? "border-emerald/40 bg-emerald/15 text-emerald"
                  : "border-crimson/40 bg-crimson/15 text-crimson"
              )}
            >
              <div className="flex items-center gap-2">
                {poolMath.valid ? (
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="font-medium">
                  Pool Capacity Check: {poolMath.coachCount} coaches ×{" "}
                  {poolMath.maxRosterSize} max slots ={" "}
                  <strong className="font-telemetry">
                    {poolMath.requiredSpecies}
                  </strong>{" "}
                  required /{" "}
                  <strong className="font-telemetry">
                    {poolMath.legalSpeciesCount}
                  </strong>{" "}
                  legal species
                </span>
              </div>
              <span className="font-telemetry font-bold">
                {poolMath.valid ? `+${poolMath.margin} MARGIN` : "UNDERFLOW"}
              </span>
            </div>
          </div>
        )}

        {/* STEP 4: Draft Order & Clocks */}
        {step === 4 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-4">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 4 · Draft Order, Clocks &amp; Odd-Coach Bye Handling
              </h2>
              <p className="text-xs text-muted-foreground">
                Configure pick cadence, live/async timers, chess bank, and Bye
                logic for odd coach counts (e.g., 15 coaches).
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Planned Coach Count (4–32)
                </span>
                <input
                  type="number"
                  min={4}
                  max={32}
                  data-testid="input-planned-coach-count"
                  value={config.draft.planned_coach_count}
                  onChange={(e) => {
                    const nextCoaches = Math.max(
                      4,
                      Math.min(32, Number(e.target.value) || 4)
                    );
                    setConfig((prev) => ({
                      ...prev,
                      draft: { ...prev.draft, planned_coach_count: nextCoaches },
                      schedule: {
                        ...prev.schedule,
                        playoff_qualifier_count: Math.min(
                          prev.schedule.playoff_qualifier_count,
                          nextCoaches
                        ),
                      },
                    }));
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Draft Order Type</span>
                <select
                  data-testid="input-draft-order-type"
                  value={config.draft.draft_order_type}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      draft: {
                        ...prev.draft,
                        draft_order_type: e.target
                          .value as LeagueRulesetConfig["draft"]["draft_order_type"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {DRAFT_ORDER_TYPES.map((order) => (
                    <option key={order} value={order}>
                      {order}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Live Pick Clock (seconds)
                </span>
                <input
                  type="number"
                  min={15}
                  max={600}
                  data-testid="input-live-pick-clock"
                  value={config.draft.live_pick_clock_seconds}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      draft: {
                        ...prev.draft,
                        live_pick_clock_seconds: Math.max(
                          15,
                          Math.min(600, Number(e.target.value) || 15)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Async Pick Window (hours)
                </span>
                <input
                  type="number"
                  min={1}
                  max={48}
                  data-testid="input-async-pick-window"
                  value={config.draft.async_pick_window_hours}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      draft: {
                        ...prev.draft,
                        async_pick_window_hours: Math.max(
                          1,
                          Math.min(48, Number(e.target.value) || 1)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Chess Bank Timer (seconds)
                </span>
                <input
                  type="number"
                  min={0}
                  max={3600}
                  data-testid="input-chess-bank-timer"
                  value={config.draft.chess_bank_timer_seconds}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      draft: {
                        ...prev.draft,
                        chess_bank_timer_seconds: Math.max(
                          0,
                          Math.min(3600, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Timeout Fallback Behavior
                </span>
                <select
                  data-testid="input-timeout-fallback"
                  value={config.draft.timeout_fallback_behavior}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      draft: {
                        ...prev.draft,
                        timeout_fallback_behavior: e.target
                          .value as LeagueRulesetConfig["draft"]["timeout_fallback_behavior"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {TIMEOUT_FALLBACK_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-3 rounded-md border border-border bg-secondary p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Odd-Coach Bye Handling
                </span>
                {isOddCoachCount && (
                  <span
                    data-testid="odd-coach-bye-badge"
                    className="rounded-sm border border-amber/40 bg-amber/15 px-2 py-0.5 font-telemetry text-[11px] font-bold text-amber"
                  >
                    {config.draft.planned_coach_count} COACHES · ODD BYE ACTIVE
                  </span>
                )}
              </div>

              <select
                data-testid="input-odd-coach-bye"
                value={config.draft.odd_coach_bye_handling}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    draft: {
                      ...prev.draft,
                      odd_coach_bye_handling: e.target
                        .value as LeagueRulesetConfig["draft"]["odd_coach_bye_handling"],
                    },
                  }))
                }
                className="h-9 max-w-sm rounded-sm border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-info"
              >
                {ODD_COACH_BYE_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* STEP 5: Season Schedule Topology */}
        {step === 5 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-5">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 5 · Season Schedule Topology
              </h2>
              <p className="text-xs text-muted-foreground">
                Set regular season format, round count, match length, and
                playoff cutline.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Schedule Format</span>
                <select
                  data-testid="input-schedule-format"
                  value={config.schedule.schedule_format}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      schedule: {
                        ...prev.schedule,
                        schedule_format: e.target
                          .value as LeagueRulesetConfig["schedule"]["schedule_format"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {SCHEDULE_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Regular Season Rounds
                </span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  data-testid="input-regular-rounds"
                  value={config.schedule.regular_season_rounds}
                  onChange={(e) => {
                    const nextRounds = Math.max(
                      1,
                      Math.min(31, Number(e.target.value) || 1)
                    );
                    setConfig((prev) => ({
                      ...prev,
                      schedule: {
                        ...prev.schedule,
                        regular_season_rounds: nextRounds,
                      },
                      governance: {
                        ...prev.governance,
                        trade_deadline_round: Math.min(
                          prev.governance.trade_deadline_round,
                          nextRounds
                        ),
                      },
                    }));
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Match Format</span>
                <select
                  data-testid="input-match-format"
                  value={config.schedule.match_format}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      schedule: {
                        ...prev.schedule,
                        match_format: e.target
                          .value as LeagueRulesetConfig["schedule"]["match_format"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {MATCH_FORMATS.map((mf) => (
                    <option key={mf} value={mf}>
                      {mf.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Playoff Qualifiers
                </span>
                <input
                  type="number"
                  min={2}
                  max={Math.min(16, config.draft.planned_coach_count)}
                  data-testid="input-playoff-qualifiers"
                  value={config.schedule.playoff_qualifier_count}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      schedule: {
                        ...prev.schedule,
                        playoff_qualifier_count: Math.max(
                          2,
                          Math.min(
                            Math.min(16, prev.draft.planned_coach_count),
                            Number(e.target.value) || 2
                          )
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border bg-secondary p-4">
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Play-In Bracket Enabled
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  Add a Play-In round for borderline seeds before the Top Cut
                  bracket.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.schedule.play_in_bracket_enabled}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    schedule: {
                      ...prev.schedule,
                      play_in_bracket_enabled: e.target.checked,
                    },
                  }))
                }
                className="size-4 rounded-sm accent-crimson"
              />
            </label>
          </div>
        )}

        {/* STEP 6: Scoring & Tiebreaker Cascade */}
        {step === 6 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-6">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 6 · Scoring Model &amp; Tiebreaker Cascade
              </h2>
              <p className="text-xs text-muted-foreground">
                Select standings point model and order the deterministic
                tiebreaker cascade.
              </p>
            </div>

            <label className="flex max-w-sm flex-col gap-1.5 text-xs font-medium">
              <span className="text-muted-foreground">Scoring Model</span>
              <select
                data-testid="input-scoring-model"
                value={config.scoring.scoring_model}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    scoring: {
                      ...prev.scoring,
                      scoring_model: e.target
                        .value as LeagueRulesetConfig["scoring"]["scoring_model"],
                    },
                  }))
                }
                className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
              >
                {SCORING_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-md border border-border bg-secondary p-4">
              <div className="text-xs font-semibold text-foreground">
                Ordered Tiebreaker Cascade
              </div>
              <ol className="mt-3 flex flex-col gap-2">
                {config.scoring.tiebreaker_cascade.map((tbKey, idx) => (
                  <li
                    key={tbKey}
                    className="flex items-center justify-between rounded-sm border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-telemetry font-bold text-gold">
                        #{idx + 1}
                      </span>
                      <span className="font-medium text-foreground">
                        {TIEBREAKER_LABELS[tbKey] ?? tbKey}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveTiebreaker(idx, -1)}
                        aria-label={`Move ${tbKey} up`}
                        className="inline-flex size-7 items-center justify-center rounded-sm border border-border bg-secondary text-foreground transition-colors duration-150 ease-out hover:bg-background disabled:opacity-40"
                      >
                        <ArrowUp className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          idx === config.scoring.tiebreaker_cascade.length - 1
                        }
                        onClick={() => moveTiebreaker(idx, 1)}
                        aria-label={`Move ${tbKey} down`}
                        className="inline-flex size-7 items-center justify-center rounded-sm border border-border bg-secondary text-foreground transition-colors duration-150 ease-out hover:bg-background disabled:opacity-40"
                      >
                        <ArrowDown className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  key: "three_way_h2h_mini_league" as const,
                  label: "3-Way H2H Mini-League",
                  desc: "Evaluate multi-coach ties within a closed mini-league.",
                },
                {
                  key: "swiss_owp_exclude_byes" as const,
                  label: "Swiss OWP/OOWP Exclude Byes",
                  desc: "Strictly exclude Bye rounds from opponent win percentages.",
                },
                {
                  key: "indirect_ko_attribution" as const,
                  label: "Indirect KO Attribution",
                  desc: "Count weather/status/recoil faints toward KO differential.",
                },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex cursor-pointer items-start justify-between gap-2 rounded-md border border-border bg-secondary p-3.5"
                >
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      {toggle.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {toggle.desc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.scoring[toggle.key]}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        scoring: {
                          ...prev.scoring,
                          [toggle.key]: e.target.checked,
                        },
                      }))
                    }
                    className="mt-0.5 size-4 shrink-0 rounded-sm accent-crimson"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {/* STEP 7: Roster Governance & Waivers */}
        {step === 7 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-7">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 7 · Roster Governance, Waivers &amp; Commissioner Role
              </h2>
              <p className="text-xs text-muted-foreground">
                Configure mid-season waiver economy, trade deadline, and declare
                whether the commissioner also competes as a coach.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Waiver System</span>
                <select
                  data-testid="input-waiver-system"
                  value={config.governance.waiver_system}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      governance: {
                        ...prev.governance,
                        waiver_system: e.target
                          .value as LeagueRulesetConfig["governance"]["waiver_system"],
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {WAIVER_SYSTEMS.map((ws) => (
                    <option key={ws} value={ws}>
                      {ws}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">FAB Budget</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  data-testid="input-fab-budget"
                  value={config.governance.fab_budget}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      governance: {
                        ...prev.governance,
                        fab_budget: Math.max(
                          0,
                          Math.min(500, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Trade Deadline Round
                </span>
                <input
                  type="number"
                  min={0}
                  max={config.schedule.regular_season_rounds}
                  data-testid="input-trade-deadline"
                  value={config.governance.trade_deadline_round}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      governance: {
                        ...prev.governance,
                        trade_deadline_round: Math.max(
                          0,
                          Math.min(
                            prev.schedule.regular_season_rounds,
                            Number(e.target.value) || 0
                          )
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Mid-Season Drop/Add Limit
                </span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  data-testid="input-drop-add-limit"
                  value={config.governance.mid_season_drop_add_limit}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      governance: {
                        ...prev.governance,
                        mid_season_drop_add_limit: Math.max(
                          0,
                          Math.min(20, Number(e.target.value) || 0)
                        ),
                      },
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-border bg-secondary p-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <span>Playing Commissioner Declaration</span>
                  <span className="rounded-sm border border-info/40 bg-info/15 px-1.5 py-0.5 font-telemetry text-[10px] text-info">
                    RLS BLINDNESS ENFORCED
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  When enabled, you participate as an active coach (`is_playing
                  = TRUE`). PostgreSQL RLS automatically blinds you from
                  opponents&apos; draft queues, unrevealed OTS sheets, draft
                  trades, and your own match disputes.
                </p>
              </div>
              <input
                type="checkbox"
                data-testid="input-is-playing-commissioner"
                checked={config.governance.is_playing_commissioner}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    governance: {
                      ...prev.governance,
                      is_playing_commissioner: e.target.checked,
                    },
                  }))
                }
                className="mt-0.5 size-4 shrink-0 rounded-sm accent-crimson"
              />
            </label>
          </div>
        )}

        {/* STEP 8: White-Label Branding, Review & Cryptographic Lock */}
        {step === 8 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-8">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                Step 8 · White-Label Branding, Audit Review &amp; Cryptographic
                Lock
              </h2>
              <p className="text-xs text-muted-foreground">
                Confirm your WCAG AA clamped league accent, verify the SHA-256
                ruleset digest, and lock the league permanently.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">League Name</span>
                <input
                  type="text"
                  data-testid="input-league-name"
                  placeholder="Champions Reg M-D Premier"
                  value={branding.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">League Slug</span>
                <input
                  type="text"
                  data-testid="input-league-slug"
                  placeholder="champions-reg-md-premier"
                  value={branding.slug}
                  onChange={(e) => {
                    setSlugEditedManually(true);
                    setBranding((prev) => ({
                      ...prev,
                      slug: e.target.value.toLowerCase(),
                    }));
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Commissioner Team Name
                </span>
                <input
                  type="text"
                  data-testid="input-commissioner-team-name"
                  value={branding.commissioner_team_name}
                  onChange={(e) =>
                    setBranding((prev) => ({
                      ...prev,
                      commissioner_team_name: e.target.value,
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">Visibility</span>
                <select
                  data-testid="input-league-visibility"
                  value={branding.visibility}
                  onChange={(e) =>
                    setBranding((prev) => ({
                      ...prev,
                      visibility: e.target
                        .value as LeagueBranding["visibility"],
                    }))
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  <option value="private">Private (Invite Only)</option>
                  <option value="unlisted">Unlisted (Direct Link)</option>
                  <option value="public">Public (Directory Listed)</option>
                </select>
              </label>
            </div>

            {/* WCAG AA Clamped --league-accent Picker + 3-Slot Preview */}
            <div className="rounded-md border border-border bg-secondary p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Palette
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-foreground">
                    White-Label `--league-accent` (WCAG AA 4.5:1 Clamped)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick league accent color"
                    value={clampedAccent.dark}
                    onChange={(e) =>
                      setBranding((prev) => ({
                        ...prev,
                        accent_color: e.target.value.toUpperCase(),
                      }))
                    }
                    className="h-8 w-10 cursor-pointer rounded-sm border border-border bg-card p-0.5"
                  />
                  <input
                    type="text"
                    data-testid="input-accent-color"
                    value={branding.accent_color}
                    onChange={(e) =>
                      setBranding((prev) => ({
                        ...prev,
                        accent_color: e.target.value,
                      }))
                    }
                    className="h-8 w-28 rounded-sm border border-border bg-card px-2.5 font-telemetry text-xs text-foreground outline-none focus:border-info"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-sm border border-border bg-[#0B0D12] px-3 py-2 text-xs text-white">
                  <span className="flex items-center gap-2">
                    <span
                      className="inline-block size-3 rounded-sm"
                      style={{ backgroundColor: clampedAccent.dark }}
                    />
                    Dark Canvas Clamped
                  </span>
                  <span
                    data-testid="accent-dark-ratio"
                    className="font-telemetry text-[11px]"
                  >
                    {clampedAccent.dark} · {clampedAccent.darkContrast.toFixed(2)}:1
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-sm border border-border bg-white px-3 py-2 text-xs text-[#0B0D12]">
                  <span className="flex items-center gap-2">
                    <span
                      className="inline-block size-3 rounded-sm"
                      style={{ backgroundColor: clampedAccent.light }}
                    />
                    Light Surface Clamped
                  </span>
                  <span
                    data-testid="accent-light-ratio"
                    className="font-telemetry text-[11px]"
                  >
                    {clampedAccent.light} ·{" "}
                    {clampedAccent.lightContrast.toFixed(2)}:1
                  </span>
                </div>
              </div>

              {/* Preview restricted strictly to the 3 approved slots */}
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-sm border border-border bg-card p-2.5">
                  <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                    Slot 1 · 3px Header Stripe
                  </div>
                  <div
                    className="mt-2 h-6 rounded-sm border border-border bg-secondary"
                    style={{
                      borderBottomWidth: "3px",
                      borderBottomColor: clampedAccent.dark,
                    }}
                  />
                </div>
                <div className="rounded-sm border border-border bg-card p-2.5">
                  <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                    Slot 2 · Left-Rail Active Bar
                  </div>
                  <div className="relative mt-2 flex h-6 items-center rounded-sm bg-secondary pl-3 text-[11px] font-medium text-foreground">
                    <span
                      className="absolute left-0 top-0.5 bottom-0.5 w-[3px] rounded-sm"
                      style={{ backgroundColor: clampedAccent.dark }}
                    />
                    Active Item
                  </div>
                </div>
                <div className="rounded-sm border border-border bg-card p-2.5">
                  <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                    Slot 3 · Bracket Connector
                  </div>
                  <div className="mt-2 flex h-6 items-center">
                    <div
                      className="h-5 w-1/2 border-y-2 border-r-2"
                      style={{ borderColor: clampedAccent.dark }}
                    />
                    <div
                      className="h-0.5 w-1/2"
                      style={{ backgroundColor: clampedAccent.dark }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Canonical SHA-256 Digest & Full Toggle Audit Table */}
            <div className="rounded-md border border-border bg-secondary p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Canonical SHA-256 Ruleset Digest
                </span>
                <span className="font-telemetry text-[11px] text-gold">
                  {toggleSummary.length} PARAMETERS VERIFIED
                </span>
              </div>
              <code
                data-testid="preview-ruleset-hash"
                className="mt-2 block break-all rounded-sm border border-border bg-card px-3 py-2 font-telemetry text-xs text-foreground"
              >
                {liveRulesetHash}
              </code>

              <div className="mt-3 max-h-60 overflow-y-auto rounded-sm border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-secondary text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Step</th>
                      <th className="px-3 py-2">Parameter</th>
                      <th className="px-3 py-2">Locked Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {toggleSummary.map((item) => (
                      <tr key={item.key}>
                        <td className="px-3 py-1.5 font-telemetry text-muted-foreground">
                          {item.index}
                        </td>
                        <td className="px-3 py-1.5 font-telemetry text-muted-foreground">
                          S{item.step}
                        </td>
                        <td className="px-3 py-1.5 font-medium text-foreground">
                          {item.label}
                        </td>
                        <td className="px-3 py-1.5 font-telemetry text-foreground">
                          {item.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Error Display */}
        {submitError && (
          <div
            role="alert"
            data-testid="wizard-error-banner"
            className="mt-4 flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2.5 text-xs font-medium text-crimson"
          >
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Wizard Step Navigation Footer */}
        <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            data-testid="wizard-prev-button"
            disabled={step === 1 || submitting}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Previous
          </Button>

          <div className="font-telemetry text-xs text-muted-foreground">
            STEP {step} / 8
          </div>

          {step < 8 ? (
            <Button
              type="button"
              data-testid="wizard-next-button"
              onClick={() => setStep((s) => Math.min(8, s + 1))}
            >
              Next Step
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="button"
              data-testid="create-and-lock-button"
              disabled={submitting || !poolMath.valid}
              onClick={handleCreateAndLock}
              className="bg-crimson text-white hover:bg-crimson/90"
            >
              <Lock className="size-4" aria-hidden="true" />
              {submitting ? "Locking Ruleset..." : "Create & Lock Ruleset"}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
