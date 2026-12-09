import { createServerSupabaseClient } from "@/lib/supabase/server";
import { LoginPanel } from "@/components/auth/login-panel";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  let currentUserEmail: string | null = null;
  let linkedProviders: string[] = [];

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      currentUserEmail = user.email ?? null;
      linkedProviders = (user.identities ?? []).map((id) => id.provider);
    }
  } catch {
    // Allow login page to render gracefully when unauthenticated
  }

  return (
    <LoginPanel
      currentUserEmail={currentUserEmail}
      linkedProviders={linkedProviders}
      initialError={params.error ?? null}
    />
  );
}
