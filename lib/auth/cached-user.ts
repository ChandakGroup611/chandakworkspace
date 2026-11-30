import { cache } from 'react';
import { createClient } from '@/utils/supabase/server';
import { cookies } from 'next/headers';

export const getCachedUser = cache(async () => {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user }, error } = await supabase.auth.getUser();
    return { user, error };
  } catch (err) {
    return { user: null, error: err };
  }
});

// Assurance level of the current session: "aal2" once a two-step sign-in was completed.
export const getCachedAal = cache(async (): Promise<string | null> => {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return data?.currentLevel ?? null;
  } catch {
    return null;
  }
});
