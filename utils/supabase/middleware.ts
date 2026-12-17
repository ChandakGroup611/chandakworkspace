import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { resilientFetch } from "@/lib/supabase/resilient-fetch";

const DEFAULT_SUPABASE_URL = "https://tkovzymkubxtpcgynkgd.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRrb3Z6eW1rdWJ4dHBjZ3lua2dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5ODA2MjIsImV4cCI6MjA5NjU1NjYyMn0.CHw9iXsbW8Im7Ul4hnShVEOeZLWYHEJbvc3QG0VoK68";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const supabaseKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY);

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    supabaseUrl!,
    supabaseKey!,
    {
      global: {
        fetch: (url, options) => resilientFetch(url, options),
      },
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            const sessionOptions = { 
              ...options,
              sameSite: "lax" as const,
              secure: process.env.NODE_ENV === "production"
            };
            delete sessionOptions.maxAge; // Force session cookie
            delete sessionOptions.expires; // Also delete expires
            request.cookies.set({ name, value, ...sessionOptions });
          })
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) => {
            const sessionOptions = { 
              ...options,
              sameSite: "lax" as const,
              secure: process.env.NODE_ENV === "production"
            };
            delete sessionOptions.maxAge; // Force session cookie
            delete sessionOptions.expires; // Also delete expires
            supabaseResponse.cookies.set(name, value, sessionOptions)
          })
        },
      },
    },
  );
  
  const { data: { user } } = await supabase.auth.getUser();

  // Session assurance level (aal1 = password only, aal2 = two-step sign-in done). Read from the
  // session token, no network call.
  let aal: string | null = null;
  if (user) {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    aal = data?.currentLevel ?? null;
  }

  return { supabaseResponse, user, aal };
}
