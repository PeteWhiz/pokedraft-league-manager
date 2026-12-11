"use client";

import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  ImagePlus,
  Lock,
  Pencil,
  ShieldAlert,
  Shuffle,
  Sliders,
  Trophy,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  computeCoachCountBounds,
  computeDynamicRosterBounds,
  computeValidPlayoffCuts,
} from "@/lib/governance/league-config";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { createLeagueV2Action } from "@/app/[locale]/(desktop)/leagues/create/actions";

export interface WizardRegulationOptionV2 {
  id: string;
  code: string;
  name: string;
  battle_format: string;
  level_cap: number;
  is_active: boolean;
  legalSpeciesCount: number;
}

export interface InitialPresetClone {
  id: string;
  title: string;
  economyModel: string;
  defaultBudget: number;
}

interface FiveStepWizardProps {
  regulations: WizardRegulationOptionV2[];
  isAuthenticated: boolean;
  userEmail: string | null;
  initialPreset?: InitialPresetClone | null;
}

const STEP_META = [
  { num: 1, key: "step1", icon: Sliders },
  { num: 2, key: "step2", icon: Users },
  { num: 3, key: "step3", icon: Trophy },
  { num: 4, key: "step4", icon: Calendar },
  { num: 5, key: "step5", icon: Lock },
] as const;

export function FiveStepWizard({
  regulations,
  isAuthenticated,
  userEmail,
  initialPreset = null,
}: FiveStepWizardProps) {
  const tWiz = useTranslations("wizardV2");
  const locale = useLocale();
  const router = useRouter();

  const activeReg =
    regulations.find((r) => r.is_active) ??
    regulations.find((r) => r.code === "champions_reg_md") ??
    regulations[0];

  const [step, setStep] = React.useState<number>(1);

  // Step 1: League Identity & Format
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [regulationId, setRegulationId] = React.useState(activeReg?.id ?? "");
  const [iconUrl, setIconUrl] = React.useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = React.useState<string | null>(null);
  const [uploadingAsset, setUploadingAsset] = React.useState<
    "icon" | "banner" | null
  >(null);

  const selectedRegulation =
    regulations.find((r) => r.id === regulationId) ?? activeReg;
  const legalPoolCount = Math.max(12, selectedRegulation?.legalSpeciesCount ?? 24);

  // Step 2: League Size & Dynamic Roster Bounds
  const coachBounds = React.useMemo(
    () => computeCoachCountBounds(legalPoolCount),
    [legalPoolCount]
  );
  const [coachCount, setCoachCount] = React.useState<number>(() =>
    Math.min(8, coachBounds.maxCoaches)
  );
  const rosterBounds = React.useMemo(
    () => computeDynamicRosterBounds(legalPoolCount, coachCount),
    [legalPoolCount, coachCount]
  );
  const [minRosterSize, setMinRosterSize] = React.useState<number>(6);
  const [maxRosterSize, setMaxRosterSize] = React.useState<number>(
    rosterBounds.defaultRoster
  );
  const [rosterEditedManually, setRosterEditedManually] = React.useState(false);
  const [isPlayingCommissioner, setIsPlayingCommissioner] =
    React.useState(true);
  const [commissionerTeamName, setCommissionerTeamName] =
    React.useState("Crimson Vanguard");

  // Keep dynamic defaults synced when pool or coach count changes (unless overridden within bounds)
  const effectiveMaxRoster = rosterEditedManually
    ? Math.max(
        rosterBounds.minRoster,
        Math.min(rosterBounds.maxRoster, maxRosterSize)
      )
    : rosterBounds.defaultRoster;
  const effectiveMinRoster = Math.max(
    rosterBounds.minRoster,
    Math.min(effectiveMaxRoster, minRosterSize)
  );

  // Step 3: Draft Mode Selection
  const [draftMode, setDraftMode] = React.useState<
    "point_budget" | "tier_slot" | "auction"
  >(() =>
    initialPreset?.economyModel === "tier_slot" ||
    initialPreset?.economyModel === "auction"
      ? initialPreset.economyModel
      : "point_budget"
  );
  const [pointBudgetCap, setPointBudgetCap] = React.useState<number>(
    () => initialPreset?.defaultBudget ?? 100
  );
  const [tieredUseFlatPool, setTieredUseFlatPool] = React.useState(false);
  const [pacingMode, setPacingMode] = React.useState<"live" | "async">("live");
  const [livePickSeconds, setLivePickSeconds] = React.useState<number>(90);
  const [asyncReminderHours, setAsyncReminderHours] = React.useState<number>(8);

  // Step 4: Season Format & Playoffs
  const canUseDivisions = coachCount >= 6 && coachCount % 2 === 0;
  const [seasonFormat, setSeasonFormat] = React.useState<
    | "single_round_robin"
    | "double_round_robin"
    | "custom_weeks"
    | "divisions_conferences"
  >("single_round_robin");
  const effectiveSeasonFormat =
    seasonFormat === "divisions_conferences" && !canUseDivisions
      ? "single_round_robin"
      : seasonFormat;
  const [customWeeks, setCustomWeeks] = React.useState<number>(7);
  const [playoffsEnabled, setPlayoffsEnabled] = React.useState<boolean>(true);
  const validPlayoffCuts = React.useMemo(
    () => computeValidPlayoffCuts(coachCount),
    [coachCount]
  );
  const [playoffCut, setPlayoffCut] = React.useState<number>(4);
  const effectivePlayoffCut =
    validPlayoffCuts.find((c) => c.cut === playoffCut)?.cut ??
    validPlayoffCuts[validPlayoffCuts.length - 1]?.cut ??
    2;

  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const handleCoachCountChange = (nextVal: number) => {
    const clamped = Math.max(
      coachBounds.minCoaches,
      Math.min(coachBounds.maxCoaches, nextVal)
    );
    setCoachCount(clamped);
    if (!rosterEditedManually) {
      const nextBounds = computeDynamicRosterBounds(legalPoolCount, clamped);
      setMaxRosterSize(nextBounds.defaultRoster);
    }
  };

  const handleAssetUpload = async (
    kind: "icon" | "banner",
    file: File | undefined
  ) => {
    if (!file) return;
    setUploadingAsset(kind);
    try {
      const supabase = createBrowserSupabaseClient();
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const filePath = `${kind}s/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabase.storage
        .from("league-assets")
        .upload(filePath, file, { upsert: true });

      if (!error) {
        const { data } = supabase.storage
          .from("league-assets")
          .getPublicUrl(filePath);
        if (kind === "icon") setIconUrl(data.publicUrl);
        else setBannerUrl(data.publicUrl);
      }
    } finally {
      setUploadingAsset(null);
    }
  };

  // Strict per-step validation gating Next button
  const isStep1Valid = name.trim().length >= 3 && Boolean(selectedRegulation);
  const isStep2Valid =
    coachCount >= coachBounds.minCoaches &&
    coachCount <= coachBounds.maxCoaches &&
    effectiveMinRoster >= rosterBounds.minRoster &&
    effectiveMaxRoster <= rosterBounds.maxRoster &&
    effectiveMinRoster <= effectiveMaxRoster &&
    coachCount * effectiveMaxRoster <= legalPoolCount &&
    commissionerTeamName.trim().length >= 2;
  const isStep3Valid =
    (draftMode === "tier_slot" || pointBudgetCap >= 20) &&
    (pacingMode === "live"
      ? livePickSeconds >= 30 && livePickSeconds <= 180
      : asyncReminderHours >= 4 && asyncReminderHours <= 24);
  const isStep4Valid =
    (effectiveSeasonFormat !== "custom_weeks" ||
      (customWeeks >= 1 && customWeeks <= 31)) &&
    (!playoffsEnabled || validPlayoffCuts.some((c) => c.cut === effectivePlayoffCut));

  const canAdvance =
    step === 1
      ? isStep1Valid
      : step === 2
        ? isStep2Valid
        : step === 3
          ? isStep3Valid
          : step === 4
            ? isStep4Valid
            : false;

  const handleCreateLeague = async () => {
    setSubmitError(null);
    if (!isAuthenticated) {
      setSubmitError(tWiz("signInRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await createLeagueV2Action({
        name: name.trim(),
        description: description.trim(),
        regulationId: selectedRegulation?.id,
        regulationCode: selectedRegulation?.code ?? "champions_reg_md",
        iconUrl,
        bannerUrl,
        coachCount,
        minRosterSize: effectiveMinRoster,
        maxRosterSize: effectiveMaxRoster,
        isPlayingCommissioner,
        commissionerTeamName: commissionerTeamName.trim(),
        draftMode,
        pointBudgetCap,
        tieredUseFlatPool,
        pacingMode,
        livePickSeconds,
        asyncReminderHours,
        seasonFormat: effectiveSeasonFormat,
        customWeeks,
        playoffsEnabled,
        playoffCut: effectivePlayoffCut,
      });

      if (!res.ok) {
        setSubmitError(res.error);
        return;
      }

      router.push(`/leagues/${res.leagueId}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Crown className="size-4 text-gold" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
              {tWiz("eyebrow")}
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            {tWiz("pageTitle")}
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {tWiz("pageSubtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <span className="rounded-sm border border-emerald/40 bg-emerald/15 px-2.5 py-1 font-telemetry text-xs text-emerald">
              {userEmail}
            </span>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center rounded-sm bg-crimson px-3 text-xs font-semibold text-white"
            >
              {tWiz("signInButton")}
            </Link>
          )}
        </div>
      </section>

      {/* Non-Clickable 5-Step Progress Indicator (Strict Button-Gated Progression) */}
      {initialPreset && (
        <div
          data-testid="cloned-preset-banner"
          className="rounded-sm border border-gold/40 bg-gold/15 px-3 py-2 text-xs text-gold"
        >
          Cloned Community Board Preset:{" "}
          <span className="font-semibold text-foreground">
            {initialPreset.title}
          </span>{" "}
          ({humanizeLabel(initialPreset.economyModel, locale)} ·{" "}
          {initialPreset.defaultBudget} pts)
        </div>
      )}

      <ol
        data-testid="wizard-step-indicator"
        className="grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {STEP_META.map((item) => {
          const Icon = item.icon;
          const isActive = step === item.num;
          const isCompleted = step > item.num;
          return (
            <li
              key={item.num}
              data-testid={`wizard-step-${item.num}`}
              aria-current={isActive ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-sm border px-3 py-2.5 text-left text-xs font-medium select-none",
                isActive
                  ? "border-crimson bg-crimson/15 text-foreground"
                  : isCompleted
                    ? "border-emerald/40 bg-emerald/10 text-emerald"
                    : "border-border bg-card text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "inline-flex size-5 shrink-0 items-center justify-center rounded-sm font-telemetry text-[11px] font-bold",
                  isActive
                    ? "bg-crimson text-white"
                    : isCompleted
                      ? "bg-emerald text-white"
                      : "bg-secondary text-muted-foreground"
                )}
              >
                {isCompleted ? (
                  <Check className="size-3" aria-hidden="true" />
                ) : (
                  item.num
                )}
              </span>
              <Icon className="hidden size-3.5 shrink-0 lg:inline" aria-hidden="true" />
              <span className="truncate">{tWiz(item.key)}</span>
            </li>
          );
        })}
      </ol>

      {/* Main Step Card */}
      <section className="rounded-md border border-border bg-card p-6">
        {/* STEP 1: League Identity & Format */}
        {step === 1 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-1">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tWiz("step1Heading")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {tWiz("step1Subheading")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("leagueNameLabel")} *
                </span>
                <input
                  type="text"
                  data-testid="input-league-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Champions Premier Series"
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("regulationLabel")} *
                </span>
                <select
                  data-testid="input-regulation-select"
                  value={selectedRegulation?.id ?? ""}
                  onChange={(e) => setRegulationId(e.target.value)}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  {regulations.map((reg) => (
                    <option key={reg.id} value={reg.id}>
                      {reg.name} ({reg.legalSpeciesCount}{" "}
                      {tWiz("legalPokemonUnit")})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-medium">
              <span className="text-muted-foreground">
                {tWiz("descriptionLabel")}
              </span>
              <textarea
                rows={2}
                data-testid="input-league-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Invite-only competitive VGC Doubles draft circuit."
                className="rounded-sm border border-border bg-secondary px-3 py-2 text-sm text-foreground outline-none focus:border-info"
              />
            </label>

            {/* Optional Imagery + Locked Private Privacy Badge */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-sm border border-border bg-secondary p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                  <span>{tWiz("iconUploadLabel")}</span>
                  <ImagePlus className="size-3.5 text-info" aria-hidden="true" />
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handleAssetUpload("icon", e.target.files?.[0])
                  }
                  className="mt-2 block w-full text-[11px] text-muted-foreground"
                />
                {uploadingAsset === "icon" && (
                  <p className="mt-1 font-telemetry text-[10px] text-info">
                    Uploading...
                  </p>
                )}
                {iconUrl && (
                  <p className="mt-1 font-telemetry text-[10px] text-emerald">
                    Icon Uploaded
                  </p>
                )}
              </div>

              <div className="rounded-sm border border-border bg-secondary p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                  <span>{tWiz("bannerUploadLabel")}</span>
                  <ImagePlus className="size-3.5 text-info" aria-hidden="true" />
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handleAssetUpload("banner", e.target.files?.[0])
                  }
                  className="mt-2 block w-full text-[11px] text-muted-foreground"
                />
                {uploadingAsset === "banner" && (
                  <p className="mt-1 font-telemetry text-[10px] text-info">
                    Uploading...
                  </p>
                )}
                {bannerUrl && (
                  <p className="mt-1 font-telemetry text-[10px] text-emerald">
                    Banner Uploaded
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between rounded-sm border border-border bg-secondary p-3.5">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                  {tWiz("privacyLabel")}
                </div>
                <div
                  data-testid="privacy-invite-only-badge"
                  className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-foreground"
                >
                  <Lock className="size-3.5 text-gold" aria-hidden="true" />
                  {humanizeLabel("private", locale)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tWiz("privacyNote")}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: League Size & Dynamic Roster Bounds (Zero Special Slot Caps) */}
        {step === 2 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-2">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tWiz("step2Heading")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {tWiz("step2Subheading")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("coachCountLabel")} ({coachBounds.minCoaches}–
                  {coachBounds.maxCoaches})
                </span>
                <input
                  type="number"
                  min={coachBounds.minCoaches}
                  max={coachBounds.maxCoaches}
                  data-testid="input-coach-count"
                  value={coachCount}
                  onChange={(e) =>
                    handleCoachCountChange(Number(e.target.value) || 2)
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("minRosterLabel")} (6+)
                </span>
                <input
                  type="number"
                  min={rosterBounds.minRoster}
                  max={effectiveMaxRoster}
                  data-testid="input-min-roster-size"
                  value={effectiveMinRoster}
                  onChange={(e) => {
                    setRosterEditedManually(true);
                    setMinRosterSize(Number(e.target.value) || 6);
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("maxRosterLabel")} (6–{rosterBounds.maxRoster})
                </span>
                <input
                  type="number"
                  min={rosterBounds.minRoster}
                  max={rosterBounds.maxRoster}
                  data-testid="input-max-roster-size"
                  value={effectiveMaxRoster}
                  onChange={(e) => {
                    setRosterEditedManually(true);
                    setMaxRosterSize(Number(e.target.value) || 6);
                  }}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>

            <div
              data-testid="dynamic-roster-bounds-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3.5 py-2.5 text-xs text-emerald"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                Pool Distribution: {coachCount} coaches × {effectiveMaxRoster}{" "}
                max roster = {coachCount * effectiveMaxRoster} /{" "}
                {legalPoolCount} legal Pokémon
              </span>
              <span className="font-telemetry">
                Valid Roster Range: {rosterBounds.minRoster}–
                {rosterBounds.maxRoster} Pokémon
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-between rounded-sm border border-border bg-secondary p-3.5">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    {tWiz("playingCommLabel")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {tWiz("playingCommHelp")}
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="input-is-playing-commissioner"
                  checked={isPlayingCommissioner}
                  onChange={(e) => setIsPlayingCommissioner(e.target.checked)}
                  className="size-4 rounded-sm accent-crimson"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("commissionerTeamLabel")}
                </span>
                <input
                  type="text"
                  data-testid="input-commissioner-team-name"
                  value={commissionerTeamName}
                  onChange={(e) => setCommissionerTeamName(e.target.value)}
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                />
              </label>
            </div>
          </div>
        )}

        {/* STEP 3: Draft Mode Selection (Cards + Conditional Settings + Automated Order Notice + Pacing) */}
        {step === 3 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-3">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tWiz("step3Heading")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {tWiz("step3Subheading")}
              </p>
            </div>

            {/* 3 Draft Mode Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {(
                [
                  {
                    id: "point_budget",
                    title: tWiz("modePointBuyTitle"),
                    desc: tWiz("modePointBuyDesc"),
                  },
                  {
                    id: "tier_slot",
                    title: tWiz("modeTieredTitle"),
                    desc: tWiz("modeTieredDesc"),
                  },
                  {
                    id: "auction",
                    title: tWiz("modeAuctionTitle"),
                    desc: tWiz("modeAuctionDesc"),
                  },
                ] as const
              ).map((card) => {
                const selected = draftMode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-testid={`draft-mode-card-${card.id}`}
                    onClick={() => setDraftMode(card.id)}
                    className={cn(
                      "flex flex-col justify-between rounded-sm border p-4 text-left transition-colors duration-150 ease-out",
                      selected
                        ? "border-crimson bg-crimson/15"
                        : "border-border bg-secondary hover:border-info"
                    )}
                  >
                    <div>
                      <div className="font-broadcast-heading text-base font-bold text-foreground">
                        {card.title}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {card.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Mode-Specific Settings Only */}
            {draftMode === "point_budget" && (
              <div
                data-testid="mode-settings-point_budget"
                className="rounded-sm border border-border bg-secondary p-4"
              >
                <label className="flex max-w-xs flex-col gap-1.5 text-xs font-medium">
                  <span className="text-muted-foreground">
                    {tWiz("pointBudgetLabel")}
                  </span>
                  <input
                    type="number"
                    min={20}
                    max={500}
                    data-testid="input-point-budget-cap"
                    value={pointBudgetCap}
                    onChange={(e) =>
                      setPointBudgetCap(Number(e.target.value) || 100)
                    }
                    className="h-9 rounded-sm border border-border bg-card px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                  />
                </label>
              </div>
            )}

            {draftMode === "tier_slot" && (
              <div
                data-testid="mode-settings-tier_slot"
                className="rounded-sm border border-border bg-secondary p-4"
              >
                <label className="flex cursor-pointer items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      {tWiz("tieredFlatPoolLabel")}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {tWiz("tieredFlatPoolHelp")}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={tieredUseFlatPool}
                    onChange={(e) => setTieredUseFlatPool(e.target.checked)}
                    className="size-4 rounded-sm accent-crimson"
                  />
                </label>
              </div>
            )}

            {draftMode === "auction" && (
              <div
                data-testid="mode-settings-auction"
                className="rounded-sm border border-border bg-secondary p-4"
              >
                <label className="flex max-w-xs flex-col gap-1.5 text-xs font-medium">
                  <span className="text-muted-foreground">
                    {tWiz("auctionBudgetLabel")}
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={1000}
                    value={pointBudgetCap}
                    onChange={(e) =>
                      setPointBudgetCap(Number(e.target.value) || 100)
                    }
                    className="h-9 rounded-sm border border-border bg-card px-3 font-telemetry text-sm text-foreground outline-none focus:border-info"
                  />
                </label>
              </div>
            )}

            {/* Embedded Automated Draft Order Governance Rule */}
            <div
              data-testid="automated-draft-order-notice"
              className="flex items-start gap-2.5 rounded-sm border border-gold/40 bg-gold/10 p-3.5 text-xs text-foreground"
            >
              <Shuffle className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden="true" />
              <div>
                <div className="font-semibold text-gold">
                  {tWiz("autoOrderHeading")}
                </div>
                <p className="mt-0.5 text-muted-foreground">
                  {tWiz("autoOrderBody")}
                </p>
              </div>
            </div>

            {/* Draft Pacing & Clocks */}
            <div className="flex flex-col gap-3 rounded-sm border border-border bg-secondary p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Clock className="size-4 text-info" aria-hidden="true" />
                <span>{tWiz("pacingHeading")}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="pacing-mode-live"
                  onClick={() => setPacingMode("live")}
                  className={cn(
                    "rounded-sm border px-3 py-2 text-left text-xs font-semibold transition-colors duration-150 ease-out",
                    pacingMode === "live"
                      ? "border-crimson bg-crimson/15 text-foreground"
                      : "border-border bg-card text-muted-foreground"
                  )}
                >
                  {humanizeLabel("live", locale)}
                </button>
                <button
                  type="button"
                  data-testid="pacing-mode-async"
                  onClick={() => setPacingMode("async")}
                  className={cn(
                    "rounded-sm border px-3 py-2 text-left text-xs font-semibold transition-colors duration-150 ease-out",
                    pacingMode === "async"
                      ? "border-crimson bg-crimson/15 text-foreground"
                      : "border-border bg-card text-muted-foreground"
                  )}
                >
                  {humanizeLabel("async", locale)}
                </button>
              </div>

              {pacingMode === "live" ? (
                <label className="flex max-w-xs flex-col gap-1 text-xs">
                  <span className="text-muted-foreground">
                    {tWiz("liveSecondsLabel")} (30–180s)
                  </span>
                  <input
                    type="number"
                    min={30}
                    max={180}
                    data-testid="input-live-pick-seconds"
                    value={livePickSeconds}
                    onChange={(e) =>
                      setLivePickSeconds(Number(e.target.value) || 90)
                    }
                    className="h-9 rounded-sm border border-border bg-card px-3 font-telemetry text-sm text-foreground"
                  />
                </label>
              ) : (
                <div className="flex flex-col gap-2">
                  <label className="flex max-w-xs flex-col gap-1 text-xs">
                    <span className="text-muted-foreground">
                      {tWiz("asyncReminderLabel")} (4–24h)
                    </span>
                    <input
                      type="number"
                      min={4}
                      max={24}
                      data-testid="input-async-reminder-hours"
                      value={asyncReminderHours}
                      onChange={(e) =>
                        setAsyncReminderHours(Number(e.target.value) || 8)
                      }
                      className="h-9 rounded-sm border border-border bg-card px-3 font-telemetry text-sm text-foreground"
                    />
                  </label>
                  <p className="font-telemetry text-[11px] text-amber">
                    {tWiz("asyncHardCapNote")}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 4: Season Format & Playoffs */}
        {step === 4 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-4">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tWiz("step4Heading")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {tWiz("step4Subheading")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("seasonStructureLabel")}
                </span>
                <select
                  data-testid="input-season-format"
                  value={effectiveSeasonFormat}
                  onChange={(e) =>
                    setSeasonFormat(e.target.value as typeof seasonFormat)
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
                >
                  <option value="single_round_robin">
                    {humanizeLabel("single_round_robin", locale)}
                  </option>
                  <option value="double_round_robin">
                    {humanizeLabel("double_round_robin", locale)}
                  </option>
                  <option value="custom_weeks">
                    {humanizeLabel("custom_weeks", locale)}
                  </option>
                  {canUseDivisions && (
                    <option value="divisions_conferences">
                      {humanizeLabel("divisions_conferences", locale)}
                    </option>
                  )}
                </select>
              </label>

              <div className="flex flex-col justify-between rounded-sm border border-border bg-secondary px-3.5 py-2.5">
                <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                  {tWiz("matchFormatLabel")}
                </span>
                <span
                  data-testid="locked-bo3-badge"
                  className="font-broadcast-heading text-base font-bold text-gold"
                >
                  {humanizeLabel("bo3", locale)}
                </span>
              </div>
            </div>

            {effectiveSeasonFormat === "custom_weeks" && (
              <label className="flex max-w-xs flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  {tWiz("customWeeksLabel")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  data-testid="input-custom-weeks"
                  value={customWeeks}
                  onChange={(e) =>
                    setCustomWeeks(Number(e.target.value) || 7)
                  }
                  className="h-9 rounded-sm border border-border bg-secondary px-3 font-telemetry text-sm text-foreground"
                />
              </label>
            )}

            <div className="flex flex-col gap-3 rounded-sm border border-border bg-secondary p-4">
              <label className="flex cursor-pointer items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    {tWiz("playoffsEnabledLabel")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {tWiz("playoffsEnabledHelp")}
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="input-playoffs-enabled"
                  checked={playoffsEnabled}
                  onChange={(e) => setPlayoffsEnabled(e.target.checked)}
                  className="size-4 rounded-sm accent-crimson"
                />
              </label>

              {playoffsEnabled && (
                <label className="flex max-w-sm flex-col gap-1.5 text-xs font-medium">
                  <span className="text-muted-foreground">
                    {tWiz("playoffCutLabel")}
                  </span>
                  <select
                    data-testid="input-playoff-cut"
                    value={effectivePlayoffCut}
                    onChange={(e) => setPlayoffCut(Number(e.target.value))}
                    className="h-9 rounded-sm border border-border bg-card px-3 text-sm text-foreground"
                  >
                    {validPlayoffCuts.map((opt) => (
                      <option key={opt.cut} value={opt.cut}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        )}

        {/* STEP 5: Review & Create */}
        {step === 5 && (
          <div className="flex flex-col gap-5" data-testid="wizard-panel-5">
            <div>
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tWiz("step5Heading")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {tWiz("step5Subheading")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-sm border border-border bg-secondary p-4">
                <div className="flex items-center justify-between">
                  <span className="font-broadcast-heading text-sm font-bold text-foreground">
                    {tWiz("step1")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-info hover:underline"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    {tWiz("editButton")}
                  </button>
                </div>
                <dl className="mt-2 flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("leagueNameLabel")}</dt>
                    <dd className="font-semibold text-foreground">{name}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("regulationLabel")}</dt>
                    <dd className="font-semibold text-foreground">
                      {selectedRegulation?.name}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("privacyLabel")}</dt>
                    <dd className="font-semibold text-gold">
                      {humanizeLabel("private", locale)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-sm border border-border bg-secondary p-4">
                <div className="flex items-center justify-between">
                  <span className="font-broadcast-heading text-sm font-bold text-foreground">
                    {tWiz("step2")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-info hover:underline"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    {tWiz("editButton")}
                  </button>
                </div>
                <dl className="mt-2 flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("coachCountLabel")}</dt>
                    <dd className="font-telemetry font-semibold text-foreground">
                      {coachCount}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Roster Size Range</dt>
                    <dd className="font-telemetry font-semibold text-foreground">
                      {effectiveMinRoster}–{effectiveMaxRoster} Pokémon
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Commissioner Role</dt>
                    <dd className="font-semibold text-foreground">
                      {isPlayingCommissioner
                        ? `Playing (${commissionerTeamName})`
                        : "Non-Playing"}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-sm border border-border bg-secondary p-4">
                <div className="flex items-center justify-between">
                  <span className="font-broadcast-heading text-sm font-bold text-foreground">
                    {tWiz("step3")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-info hover:underline"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    {tWiz("editButton")}
                  </button>
                </div>
                <dl className="mt-2 flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Draft Mode</dt>
                    <dd className="font-semibold text-foreground">
                      {humanizeLabel(draftMode, locale)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Draft Pacing</dt>
                    <dd className="font-semibold text-foreground">
                      {humanizeLabel(pacingMode, locale)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Draft Order</dt>
                    <dd className="font-semibold text-gold">
                      Season 1 Randomized
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-sm border border-border bg-secondary p-4">
                <div className="flex items-center justify-between">
                  <span className="font-broadcast-heading text-sm font-bold text-foreground">
                    {tWiz("step4")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-info hover:underline"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    {tWiz("editButton")}
                  </button>
                </div>
                <dl className="mt-2 flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("seasonStructureLabel")}</dt>
                    <dd className="font-semibold text-foreground">
                      {humanizeLabel(effectiveSeasonFormat, locale)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("matchFormatLabel")}</dt>
                    <dd className="font-semibold text-foreground">
                      {humanizeLabel("bo3", locale)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{tWiz("playoffCutLabel")}</dt>
                    <dd className="font-semibold text-foreground">
                      {playoffsEnabled ? `Top ${effectivePlayoffCut}` : "Disabled"}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {submitError && (
              <div
                data-testid="wizard-submit-error"
                className="flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2.5 text-xs text-crimson"
              >
                <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}
          </div>
        )}

        {/* Strict Button-Only Footer Navigation */}
        <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            data-testid="wizard-back-button"
            disabled={step === 1 || submitting}
            onClick={() => setStep((prev) => Math.max(1, prev - 1))}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {tWiz("backButton")}
          </Button>

          {step < 5 ? (
            <Button
              type="button"
              data-testid="wizard-next-button"
              disabled={!canAdvance}
              onClick={() => setStep((prev) => Math.min(5, prev + 1))}
            >
              {tWiz("nextButton")}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="button"
              data-testid="create-league-submit-button"
              disabled={submitting || !isAuthenticated}
              onClick={handleCreateLeague}
              className="bg-crimson text-white hover:bg-crimson/90"
            >
              <Lock className="size-4" aria-hidden="true" />
              {submitting ? tWiz("creatingButton") : tWiz("createLeagueButton")}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
