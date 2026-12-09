"use client";

import * as React from "react";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Link2,
  Mail,
  MessageSquare,
  Shield,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

interface LoginPanelProps {
  currentUserEmail: string | null;
  linkedProviders: string[];
  initialError?: string | null;
}

export function LoginPanel({
  currentUserEmail,
  linkedProviders,
  initialError = null,
}: LoginPanelProps) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const router = useRouter();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [pendingProvider, setPendingProvider] = React.useState<string | null>(
    null
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(
    initialError ? t("authError") : null
  );

  const isSignedIn = Boolean(currentUserEmail);
  const hasGoogle = linkedProviders.includes("google");
  const hasDiscord = linkedProviders.includes("discord");

  const handleOAuth = async (provider: "google" | "discord") => {
    setErrorMessage(null);
    setPendingProvider(provider);

    try {
      const supabase = createBrowserSupabaseClient();
      const redirectTo = `${window.location.origin}/auth/callback?locale=${encodeURIComponent(
        locale
      )}&next=${encodeURIComponent(`/${locale}`)}`;

      if (isSignedIn) {
        const { error } = await supabase.auth.linkIdentity({
          provider,
          options: { redirectTo },
        });
        if (error) {
          setErrorMessage(error.message);
        }
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo },
        });
        if (error) {
          setErrorMessage(error.message);
        }
      }
    } catch {
      setErrorMessage(t("authError"));
    } finally {
      setPendingProvider(null);
    }
  };

  const handleEmailSignIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setPendingProvider("email");

    try {
      const supabase = createBrowserSupabaseClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setErrorMessage(t("authError"));
    } finally {
      setPendingProvider(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 py-6">
      <div className="rounded-md border border-border bg-card p-6">
        <div className="flex items-center gap-2.5">
          <Shield className="size-5 text-crimson" aria-hidden="true" />
          <h1 className="font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {t("title")}
          </h1>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("subtitle")}
        </p>

        {currentUserEmail && (
          <div className="mt-4 flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate font-telemetry">{currentUserEmail}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
          >
            {errorMessage}
          </div>
        )}

        {/* Dual-Provider OAuth Actions (Google & Discord) */}
        <div className="mt-5 flex flex-col gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="lg"
            data-testid="oauth-google-button"
            disabled={pendingProvider !== null || (isSignedIn && hasGoogle)}
            onClick={() => handleOAuth("google")}
            className="w-full justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <Link2 className="size-4 text-info" aria-hidden="true" />
              <span>{isSignedIn ? t("linkGoogleCta") : t("googleCta")}</span>
            </span>
            {hasGoogle && (
              <span className="rounded-sm bg-emerald/15 px-1.5 py-0.5 font-telemetry text-[11px] text-emerald">
                {t("linkedStatus")}
              </span>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="lg"
            data-testid="oauth-discord-button"
            disabled={pendingProvider !== null || (isSignedIn && hasDiscord)}
            onClick={() => handleOAuth("discord")}
            className="w-full justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <MessageSquare className="size-4 text-info" aria-hidden="true" />
              <span>{isSignedIn ? t("linkDiscordCta") : t("discordCta")}</span>
            </span>
            {hasDiscord && (
              <span className="rounded-sm bg-emerald/15 px-1.5 py-0.5 font-telemetry text-[11px] text-emerald">
                {t("linkedStatus")}
              </span>
            )}
          </Button>
        </div>

        {/* Email / Password Sign-In Fallback (Local Dev & Staging Accounts) */}
        {!isSignedIn && (
          <>
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {t("oauthDivider")}
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <form onSubmit={handleEmailSignIn} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Mail className="size-3.5" aria-hidden="true" />
                  {t("emailLabel")}
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="coach@pdlm.local"
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none transition-colors duration-150 ease-out focus:border-info"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {t("passwordLabel")}
                </span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="h-9 rounded-sm border border-border bg-secondary px-3 text-sm text-foreground outline-none transition-colors duration-150 ease-out focus:border-info"
                />
              </label>

              <Button
                type="submit"
                size="lg"
                disabled={pendingProvider !== null}
                className="mt-1 w-full bg-crimson text-white hover:bg-crimson/90"
              >
                {t("emailCta")}
              </Button>
            </form>
          </>
        )}

        <div className="mt-5 border-t border-border pt-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            {t("backToArena")}
          </Link>
        </div>
      </div>
    </div>
  );
}
