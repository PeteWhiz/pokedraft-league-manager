import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  CoachOnboardingCard,
  type InvitePreviewPayload,
} from "@/components/league/coach-onboarding-card";

export default async function JoinTokenPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { token } = await params;
  const decodedToken = decodeURIComponent(token);
  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: previewData } = await supabase.rpc("get_invite_preview", {
    p_token: decodedToken,
  });

  const preview = (previewData ?? {
    valid: false,
    reason: "Unable to verify invite token.",
  }) as InvitePreviewPayload;

  return (
    <CoachOnboardingCard
      token={decodedToken}
      preview={preview}
      isAuthenticated={Boolean(user)}
      userEmail={user?.email ?? null}
    />
  );
}
