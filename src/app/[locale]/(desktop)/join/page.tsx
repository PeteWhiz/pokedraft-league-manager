import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OnboardingHome } from "@/components/home/onboarding-home";

export default async function JoinLeagueDirectoryPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let pendingInvites: Array<{
    id: string;
    token: string;
    leagueId: string;
    leagueName: string;
    invitedEmail: string;
  }> = [];

  if (user?.email) {
    const { data: inviteRows } = await supabase
      .from("league_invites")
      .select("id, token, league_id, invited_email, leagues ( name )")
      .eq("invite_type", "email")
      .eq("status", "active")
      .ilike("invited_email", user.email);

    pendingInvites = (inviteRows ?? []).map((inv) => {
      const lg = Array.isArray(inv.leagues) ? inv.leagues[0] : inv.leagues;
      return {
        id: inv.id,
        token: inv.token,
        leagueId: inv.league_id,
        leagueName: lg?.name ?? "Private League",
        invitedEmail: inv.invited_email ?? user.email ?? "",
      };
    });
  }

  return (
    <OnboardingHome
      coachDisplayName={user?.email?.split("@")[0] ?? "Coach"}
      leagues={[]}
      pendingInvites={pendingInvites}
    />
  );
}
