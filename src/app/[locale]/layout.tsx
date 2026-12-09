import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { BroadcastThemeProvider } from "@/components/broadcast/theme-provider";
import {
  ArenaShell,
  type AuthenticatedCoachSummary,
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
    }
  } catch {
    coach = null;
  }

  const qaSlot = isQaHarnessEnabled() ? <StagingHarnessDrawer /> : null;

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <BroadcastThemeProvider>
        <ArenaShell coach={coach} qaSlot={qaSlot}>
          {children}
        </ArenaShell>
      </BroadcastThemeProvider>
    </NextIntlClientProvider>
  );
}
