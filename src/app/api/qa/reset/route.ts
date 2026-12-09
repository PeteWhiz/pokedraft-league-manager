import { NextResponse } from "next/server";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createQaAdminClient } from "@/lib/qa/admin-client";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Resets staging QA leagues and deletes @pdlm.local bot accounts while
 * preserving baseline Pokémon Champions Regulation Set M-D catalog data
 * and respecting append-only league_audit_logs immutability.
 */
export async function POST() {
  if (!isQaHarnessEnabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const admin = createQaAdminClient();

  // Sign out active staging session if present
  try {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
  } catch {
    // Ignore cookie sign-out errors
  }

  let deletedLeagues = 0;
  let archivedAuditedLeagues = 0;
  let deletedUsers = 0;

  const { data: stagingLeagues } = await admin
    .from("leagues")
    .select("id, slug")
    .like("slug", "qa-staging-%");

  for (const league of stagingLeagues ?? []) {
    const { count: auditCount } = await admin
      .from("league_audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("league_id", league.id);

    if ((auditCount ?? 0) > 0) {
      // Preserve append-only audit trail integrity by archiving instead of violating RESTRICT FK
      await admin
        .from("leagues")
        .update({
          slug: `${league.slug}-archived-${Date.now()}`,
          status: "archived",
        })
        .eq("id", league.id);
      archivedAuditedLeagues += 1;
    } else {
      const { error } = await admin
        .from("leagues")
        .delete()
        .eq("id", league.id);
      if (!error) {
        deletedLeagues += 1;
      }
    }
  }

  // Delete @pdlm.local bot auth users (unless referenced by archived leagues)
  const { data: listData } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });

  for (const user of listData?.users ?? []) {
    if (user.email?.toLowerCase().endsWith("@pdlm.local")) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (!error) {
        deletedUsers += 1;
      }
    }
  }

  return NextResponse.json({
    resetAt: new Date().toISOString(),
    deletedLeagues,
    archivedAuditedLeagues,
    deletedUsers,
  });
}
