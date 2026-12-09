import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase Auth session cookies on incoming requests while
 * preserving any response headers/rewrites already attached (e.g. next-intl).
 */
export async function updateSupabaseSession(
  request: NextRequest,
  baseResponse?: NextResponse
): Promise<NextResponse> {
  const response =
    baseResponse ??
    NextResponse.next({
      request,
    });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    return response;
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Trigger session refresh when a session cookie exists; ignore offline local errors cleanly
  try {
    await supabase.auth.getUser();
  } catch {
    // Allow unauthenticated public/localized shells to render even if auth endpoint is temporarily unreachable
  }

  return response;
}
