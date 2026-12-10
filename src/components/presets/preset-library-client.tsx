"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  CheckCircle2,
  CopyPlus,
  GitFork,
  Layers,
  Lock,
  Plus,
  ShieldOff,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import {
  archivePresetBoardAction,
  createDraftPresetAction,
  forkPresetBoardAction,
  probePublishedPresetImmutabilityAction,
  publishPresetBoardAction,
} from "@/app/[locale]/(desktop)/presets/actions";

export interface PresetLibraryBoard {
  id: string;
  creatorId: string;
  slug: string;
  title: string;
  description: string | null;
  version: number;
  lifecycleState: "draft" | "published" | "archived";
  economyModel: "point_budget" | "tier_slot" | "open" | "auction";
  defaultBudget: number;
  regulationCode: string;
  contentHash: string | null;
  entryCount: number;
  sampleSpecies: Array<{ nameEn: string; pointCost: number; tierLabel: string }>;
}

export interface PresetSeedSpeciesOption {
  speciesId: string;
  nameEn: string;
  defaultCost: number;
  defaultTier: string;
}

interface PresetLibraryClientProps {
  currentUserId: string | null;
  boards: PresetLibraryBoard[];
  speciesOptions: PresetSeedSpeciesOption[];
}

export function PresetLibraryClient({
  currentUserId,
  boards,
  speciesOptions,
}: PresetLibraryClientProps) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [defaultBudget, setDefaultBudget] = React.useState(100);
  const [economyModel, setEconomyModel] = React.useState<
    "point_budget" | "tier_slot" | "open" | "auction"
  >("point_budget");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [lockProbeById, setLockProbeById] = React.useState<
    Record<string, { mutated: boolean; code: string | null; msg: string | null }>
  >({});

  const handleTitleChange = (val: string) => {
    setTitle(val);
    setSlug(
      val
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64)
    );
  };

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      setFeedback({
        ok: false,
        message: "Sign in to submit a Community Preset Board.",
      });
      return;
    }

    const entries = speciesOptions.slice(0, 12).map((s) => ({
      species_id: s.speciesId,
      point_cost: s.defaultCost,
      tier_label: s.defaultTier || "B",
      is_banned: false,
    }));

    setBusy(true);
    setFeedback(null);
    try {
      const res = await createDraftPresetAction({
        title,
        slug,
        description: "Regulation Set M-D balanced community preset.",
        regulation_code: "champions_reg_md",
        economy_model: economyModel,
        default_budget: defaultBudget,
        entries,
      });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Created draft preset "${title}" (v1). Publish to version-lock it.`,
        });
        setTitle("");
        setSlug("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async (boardId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await publishPresetBoardAction(boardId);
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: "Preset published & version-locked cleanly.",
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (boardId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await archivePresetBoardAction(boardId);
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: "Preset permanently archived.",
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFork = async (boardId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await forkPresetBoardAction(boardId);
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Forked v${res.board.version} draft copy cleanly.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleProbeLock = async (boardId: string) => {
    const res = await probePublishedPresetImmutabilityAction(boardId);
    setLockProbeById((prev) => ({
      ...prev,
      [boardId]: {
        mutated: res.mutated,
        code: res.errorCode,
        msg: res.errorMessage,
      },
    }));
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-5">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-gold" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              3-STAGE VERSION-LOCKED LIFECYCLE · DRAFT → PUBLISHED → ARCHIVED
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            Community Preset Board Library
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {boards.length} PRESETS
        </span>
      </section>

      {feedback && (
        <div
          data-testid="preset-feedback"
          className={
            feedback.ok
              ? "flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
              : "flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
          }
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Submit New Draft Community Preset */}
      <section className="rounded-md border border-border bg-card p-5">
        <h2 className="mb-3 font-broadcast-heading text-lg font-bold text-foreground">
          Create New Draft Preset Board
        </h2>
        <form
          onSubmit={handleCreateDraft}
          data-testid="create-preset-form"
          className="grid grid-cols-1 gap-3 md:grid-cols-4"
        >
          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Preset Title
            </label>
            <input
              type="text"
              data-testid="preset-title-input"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Champions M-D Community Tier"
              required
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-1.5 text-xs text-foreground"
            />
          </div>
          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Preset Slug
            </label>
            <input
              type="text"
              data-testid="preset-slug-input"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              required
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-1.5 font-telemetry text-xs text-foreground"
            />
          </div>
          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Economy &amp; Budget
            </label>
            <div className="mt-1 flex gap-2">
              <select
                value={economyModel}
                onChange={(e) =>
                  setEconomyModel(e.target.value as typeof economyModel)
                }
                className="w-full rounded-sm border border-border bg-background px-2 py-1.5 text-xs text-foreground"
              >
                <option value="point_budget">point_budget</option>
                <option value="tier_slot">tier_slot</option>
                <option value="open">open</option>
                <option value="auction">auction</option>
              </select>
              <input
                type="number"
                min={0}
                max={500}
                value={defaultBudget}
                onChange={(e) =>
                  setDefaultBudget(Number(e.target.value) || 100)
                }
                className="w-20 rounded-sm border border-border bg-background px-2 py-1.5 font-telemetry tabular-nums text-xs text-foreground"
              />
            </div>
          </div>
          <div className="flex items-end">
            <Button
              type="submit"
              size="sm"
              data-testid="create-preset-draft-btn"
              disabled={busy || !currentUserId || title.trim().length < 3}
              className="w-full bg-crimson text-white hover:bg-crimson/90"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Save Draft Preset
            </Button>
          </div>
        </form>
      </section>

      {/* Preset Library Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {boards.map((board) => {
          const isOwner = currentUserId === board.creatorId;
          const probe = lockProbeById[board.id];
          return (
            <section
              key={board.id}
              data-testid={`preset-card-${board.slug}-v${board.version}`}
              className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-5"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      data-testid={`preset-state-${board.id}`}
                      className={
                        board.lifecycleState === "published"
                          ? "inline-flex items-center gap-1 rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-emerald"
                          : board.lifecycleState === "archived"
                            ? "inline-flex items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-muted-foreground"
                            : "inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-gold"
                      }
                    >
                      {board.lifecycleState === "published" && (
                        <Lock className="size-2.5" aria-hidden="true" />
                      )}
                      {board.lifecycleState}
                    </span>
                    <span className="font-telemetry text-[11px] font-bold text-info">
                      v{board.version}
                    </span>
                    <span className="font-telemetry text-[11px] text-muted-foreground">
                      {board.economyModel} · {board.defaultBudget} PTS ·{" "}
                      {board.entryCount} entries
                    </span>
                  </div>
                </div>

                <h3 className="mt-2 font-broadcast-heading text-lg font-bold text-foreground">
                  {board.title}
                </h3>
                <p className="mt-0.5 font-telemetry text-[11px] text-muted-foreground">
                  /{board.slug} · {board.regulationCode}
                </p>

                {board.sampleSpecies.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {board.sampleSpecies.slice(0, 6).map((sp, idx) => (
                      <span
                        key={idx}
                        className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[10px] text-foreground"
                      >
                        {sp.nameEn} ({sp.pointCost}p)
                      </span>
                    ))}
                  </div>
                )}

                {probe && (
                  <div
                    data-testid={`preset-lock-probe-${board.id}`}
                    className="mt-2 rounded-sm border border-emerald/40 bg-emerald/15 px-2.5 py-1.5 font-telemetry text-[11px] text-emerald"
                  >
                    {!probe.mutated
                      ? `Version-Lock Verified (${probe.code}): ${probe.msg}`
                      : "UNEXPECTED: Published preset mutated!"}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                {board.lifecycleState === "draft" && isOwner && (
                  <Button
                    type="button"
                    size="sm"
                    data-testid={`publish-preset-btn-${board.id}`}
                    disabled={busy}
                    onClick={() => handlePublish(board.id)}
                    className="bg-emerald text-white hover:bg-emerald/90"
                  >
                    Publish &amp; Version-Lock
                  </Button>
                )}

                {board.lifecycleState === "published" && (
                  <>
                    <Link
                      href={`/leagues/new?presetId=${board.id}`}
                      data-testid={`clone-preset-wizard-link-${board.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-crimson px-3 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
                    >
                      <CopyPlus className="size-3.5" aria-hidden="true" />
                      Clone into Wizard (Step 3)
                    </Link>

                    {isOwner && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`probe-preset-lock-btn-${board.id}`}
                          onClick={() => handleProbeLock(board.id)}
                        >
                          <ShieldOff className="size-3.5" aria-hidden="true" />
                          Test Lock
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleArchive(board.id)}
                        >
                          <Archive className="size-3.5" aria-hidden="true" />
                          Archive
                        </Button>
                      </>
                    )}
                  </>
                )}

                {(board.lifecycleState === "published" ||
                  board.lifecycleState === "archived") &&
                  currentUserId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleFork(board.id)}
                    >
                      <GitFork className="size-3.5" aria-hidden="true" />
                      Fork v{board.version + 1}
                    </Button>
                  )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
