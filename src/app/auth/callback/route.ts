import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupportedLocale } from "@/i18n/routing";

/**
 * Dual-provider OAuth (Google & Discord) PKCE callback route.
 * Exchanges the authorization code using the publishable SSR client (zero RLS bypass),
 * ensures the authenticated user's profile row exists under their own JWT, and redirects safely.
 */
export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const requestedLocale = requestUrl.searchParams.get("locale") ?? "en";
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : "en";
  const nextParam = requestUrl.searchParams.get("next");

  // Prevent open redirects: only allow same-origin relative paths
  const safeNextPath =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : `/${locale}`;

  if (!code) {
    return NextResponse.redirect(
      new URL(`/${locale}/login?error=missing_code`, requestUrl.origin)
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(
      new URL(`/${locale}/login?error=oauth_exchange_failed`, requestUrl.origin)
    );
  }

  const user = data.user;
  const displayName =
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
    user.email?.split("@")[0] ||
    "Coach";

  const avatarUrl =
    typeof user.user_metadata?.avatar_url === "string"
      ? user.user_metadata.avatar_url
      : null;

  // Ensure profile exists under the coach's own JWT (RLS profiles_insert_self)
  await supabase.from("profiles").upsert(
    {
      id: user.id,
      display_name: displayName,
      avatar_url: avatarUrl,
      preferred_locale: locale,
    },
    { onConflict: "id", ignoreDuplicates: true }
  );

  return NextResponse.redirect(new URL(safeNextPath, requestUrl.origin));
}
