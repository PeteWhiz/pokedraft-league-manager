import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isQaHarnessEnabled } from "./guard";

/**
 * Admin Supabase client strictly scoped to Staging QA Harness endpoints (/api/qa/*).
 * Enforces the triple production kill-switch before reading SUPABASE_SECRET_KEY.
 */
export function createQaAdminClient(): SupabaseClient {
  if (!isQaHarnessEnabled()) {
    throw new Error("Staging QA Harness is disabled in this environment.");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY for QA harness."
    );
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
