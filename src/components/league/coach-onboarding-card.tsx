"use client";

import * as React from "react";
import {
  CheckCircle2,
  ImagePlus,
  LogIn,
  Palette,
  ShieldAlert,
  Ticket,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { acceptLeagueInviteAction } from "@/app/[locale]/(desktop)/join/actions";

export interface InvitePreviewPayload {
  valid: boolean;
  reason?: string;
  status?: string;
  invite_type?: "link" | "email";
  invited_email?: string | null;
  max_uses?: number;
  uses_count?: number;
  remaining_uses?: number;
  league_id?: string;
  league_slug?: string;
  league_name?: string;
  league_description?: string | null;
  icon_url?: string | null;
  banner_url?: string | null;
  regulation_name?: string;
  planned_coaches?: number;
  joined_coaches?: number;
}

interface CoachOnboardingCardProps {
  token: string;
  preview: InvitePreviewPayload;
  isAuthenticated: boolean;
  userEmail: string | null;
}

export function CoachOnboardingCard({
  token,
  preview,
  isAuthenticated,
  userEmail,
}: CoachOnboardingCardProps) {
  const tJoin = useTranslations("join");
  const router = useRouter();

  const [teamName, setTeamName] = React.useState("");
  const [teamLogoUrl, setTeamLogoUrl] = React.useState<string | null>(null);
  const [primaryColor, setPrimaryColor] = React.useState("#D92D3A");
  const [secondaryColor, setSecondaryColor] = React.useState("#1A202C");
  const [uploadingLogo, setUploadingLogo] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingLogo(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const filePath = `team-logos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("league-assets")
        .upload(filePath, file, { upsert: true });
      if (!uploadErr) {
        const { data } = supabase.storage
          .from("league-assets")
          .getPublicUrl(filePath);
        setTeamLogoUrl(data.publicUrl);
      }
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await acceptLeagueInviteAction({
        token,
        teamName: teamName.trim(),
        teamLogoUrl,
        primaryColor,
        secondaryColor,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      router.push(`/leagues/${res.leagueId}/draft/lobby`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <section className="rounded-md border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Ticket className="size-4 text-gold" aria-hidden="true" />
          <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
            {tJoin("inviteEyebrow")}
          </span>
        </div>
        <h1 className="mt-1 font-broadcast-heading text-3xl font-bold text-foreground">
          {preview.league_name ?? tJoin("invalidTitle")}
        </h1>
        {preview.league_description && (
          <p className="mt-1 text-xs text-muted-foreground">
            {preview.league_description}
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-2 font-telemetry text-xs">
          {preview.regulation_name && (
            <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 text-info">
              {preview.regulation_name}
            </span>
          )}
          {typeof preview.joined_coaches === "number" && (
            <span
              data-testid="invite-seat-occupancy"
              className="rounded-sm border border-border bg-secondary px-2 py-0.5 text-foreground"
            >
              {preview.joined_coaches} / {preview.planned_coaches} Coaches Joined
            </span>
          )}
        </div>
      </section>

      {!preview.valid ? (
        <section
          data-testid="invite-invalid-banner"
          className="flex items-start gap-2 rounded-md border border-crimson/40 bg-crimson/15 p-5 text-xs text-crimson"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <div className="font-semibold">{tJoin("inviteUnavailable")}</div>
            <p className="mt-1">
              {preview.reason ??
                `Invite capacity reached or invite expired (${preview.uses_count ?? 0} / ${preview.max_uses ?? 0} used).`}
            </p>
          </div>
        </section>
      ) : !isAuthenticated ? (
        <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-6">
          <p className="text-xs text-muted-foreground">
            {tJoin("signInPrompt")}
          </p>
          <Link
            href="/login"
            className="inline-flex h-10 w-fit items-center gap-2 rounded-sm bg-crimson px-4 text-xs font-semibold text-white"
          >
            <LogIn className="size-4" aria-hidden="true" />
            {tJoin("signInCta")}
          </Link>
        </section>
      ) : (
        <form
          onSubmit={handleAccept}
          data-testid="coach-onboarding-form"
          className="flex flex-col gap-4 rounded-md border border-border bg-card p-6"
        >
          <div>
            <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
              {tJoin("onboardingTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tJoin("onboardingSubtitle")} ({userEmail})
            </p>
          </div>

          <label className="flex flex-col gap-1.5 text-xs font-medium">
            <span className="text-muted-foreground">
              {tJoin("teamNameLabel")} *
            </span>
            <input
              type="text"
              required
              data-testid="input-onboarding-team-name"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Azure Dragonite"
              className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none focus:border-info"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium">
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Palette className="size-3.5" aria-hidden="true" />
                {tJoin("primaryColorLabel")}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-sm border border-border bg-secondary p-1"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-full rounded-sm border border-border bg-secondary px-2 font-telemetry text-xs text-foreground"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium">
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Palette className="size-3.5" aria-hidden="true" />
                {tJoin("secondaryColorLabel")}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-sm border border-border bg-secondary p-1"
                />
                <input
                  type="text"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="h-9 w-full rounded-sm border border-border bg-secondary px-2 font-telemetry text-xs text-foreground"
                />
              </div>
            </label>

            <div className="rounded-sm border border-border bg-secondary p-2.5">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>{tJoin("teamLogoLabel")}</span>
                <ImagePlus className="size-3.5 text-info" aria-hidden="true" />
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleLogoUpload(e.target.files?.[0])}
                className="mt-1.5 block w-full text-[11px] text-muted-foreground"
              />
              {uploadingLogo && (
                <p className="mt-1 font-telemetry text-[10px] text-info">
                  Uploading...
                </p>
              )}
              {teamLogoUrl && (
                <p className="mt-1 font-telemetry text-[10px] text-emerald">
                  Logo Ready
                </p>
              )}
            </div>
          </div>

          {error && (
            <div
              data-testid="onboarding-error-banner"
              className="flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
            >
              <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end border-t border-border pt-3">
            <Button
              type="submit"
              data-testid="submit-join-onboarding-btn"
              disabled={submitting || teamName.trim().length < 2}
              className="bg-crimson text-white hover:bg-crimson/90"
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              {submitting ? tJoin("joiningButton") : tJoin("joinConfirmButton")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
