import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { cookies } from 'next/headers';
import { syncMicrosoftUserToMaster } from '@/lib/auth/microsoft-graph';
import { supabaseAdmin } from '@/lib/supabase/service_role';
import { moduleOfPath } from '@/lib/module-gate';
import { isAllowedCorporateEmail } from '@/lib/auth/domain-validation';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const rawNext = searchParams.get('next');

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = request.headers.get('host')?.split(',')[0]?.trim();
  const envSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/+$/, '');
  const isLocalEnv = process.env.NODE_ENV === 'development';
  const isLocalHostValue = (val?: string | null) =>
    !val || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(val);
  const redirectOrigin = isLocalEnv
    ? origin
    : !isLocalHostValue(forwardedHost)
      ? `https://${forwardedHost}`
      : !isLocalHostValue(hostHeader)
        ? `https://${hostHeader}`
        : envSiteUrl && !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(envSiteUrl)
          ? envSiteUrl
          : 'https://chandakgroup.tech';

  const errorParam = searchParams.get('error');
  const errorDescription = searchParams.get('error_description');
  const errorCode = searchParams.get('error_code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as any;

  if (errorParam || errorCode) {
    const isExpired = (errorCode && errorCode.includes('expired')) || (errorDescription && errorDescription.toLowerCase().includes('expired'));
    const errCode = isExpired ? 'invitation-expired' : 'invitation-error';
    const errDesc = encodeURIComponent(errorDescription || errorParam || 'Authentication failed');
    return NextResponse.redirect(`${redirectOrigin}/login?error=${errCode}&error_description=${errDesc}`);
  }

  // Invite / magic links can also arrive with the session in the URL fragment (#access_token=…),
  // which a server route never sees. /auth/accept reads it in the browser, stores the session and
  // comes back here with ?resume=1 so the same checks (active user, modules, landing page) run.
  const resume = searchParams.get('resume') === '1';
  if (!code && !(tokenHash && type) && !resume) {
    const nextQs = rawNext ? `?next=${encodeURIComponent(rawNext)}` : '';
    return NextResponse.redirect(`${redirectOrigin}/auth/accept${nextQs}`);
  }

  if (code || (tokenHash && type) || resume) {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    
    let sessionData: any = null;
    let authError: any = null;

    if (resume) {
      // session already stored by /auth/accept
      const { data, error } = await supabase.auth.getUser();
      sessionData = data?.user ? { user: data.user, session: null } : null;
      authError = error;
    } else if (code) {
      // Exchange the auth code for a user session
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      sessionData = data;
      authError = error;
    } else if (tokenHash && type) {
      // Exchange token_hash (e.g. email invitation or magic link) for a user session
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      sessionData = data;
      authError = error;
    }
    
    if (!authError && sessionData?.user) {
      // Step 1: Automatically sync Microsoft identity & profile claims into user_master
      let syncResult: Awaited<ReturnType<typeof syncMicrosoftUserToMaster>> = { success: false, userRecord: null, isNewUser: false };
      try {
        syncResult = await syncMicrosoftUserToMaster({
          authUserId: sessionData.user.id,
          email: sessionData.user.email,
          userMetadata: sessionData.user.user_metadata,
          providerToken: sessionData.session?.provider_token,
        });
      } catch (syncErr: any) {
        console.error("Auth Callback Sync Error:", syncErr?.message || syncErr);
        return NextResponse.redirect(`${redirectOrigin}/login?error=auth-network-error`);
      }

      const userRecord = syncResult.userRecord;

      if (!userRecord) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${redirectOrigin}/login?error=not-registered`);
      }

      if (userRecord.is_deleted || userRecord.is_active === false) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${redirectOrigin}/login?error=account-disabled`);
      }

      // Step 2: Determine Super Admin role
      let isSuperAdmin = false;
      if (userRecord.role_id) {
        const { data: roleData } = await supabaseAdmin
          .from('roles')
          .select('code')
          .eq('id', userRecord.role_id)
          .maybeSingle();
        
        const roleCode = String(roleData?.code || '').toUpperCase();
        isSuperAdmin = ['SUPER_ADMIN', 'ROLE_SUPER_ADMIN'].includes(roleCode);
      }

      if (!isSuperAdmin && !isAllowedCorporateEmail(userRecord.email)) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${redirectOrigin}/login?error=invalid-domain`);
      }

      if (!isSuperAdmin && userRecord.is_workspace_user === false) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${redirectOrigin}/login?error=no-module-access`);
      }

      // Step 3: Fetch authoritative assigned modules from user_modules and user_module_access
      const [{ data: userModuleRows }, { data: umaRows }] = await Promise.all([
        supabaseAdmin
          .from('user_modules')
          .select('module_id, is_default, module:modules_master(id, code, route_path, is_active)')
          .eq('user_id', sessionData.user.id),
        supabaseAdmin
          .from('user_module_access')
          .select('module_code, scope, is_default')
          .eq('user_id', sessionData.user.id),
      ]);

      const assignedModules: { code: string; route: string; is_default: boolean }[] = [];
      const seenModCodes = new Set<string>();
      for (const row of userModuleRows || []) {
        const mod = row.module as any;
        if (mod && mod.is_active && !seenModCodes.has(mod.code)) {
          seenModCodes.add(mod.code);
          let route = mod.route_path || '/';
          if (mod.code === 'TASK_WORKFLOW' && (route === '/workspaces/tasks' || !route)) route = '/';
          if (mod.code === 'VEHICLE_DESK' && (!route || route === '/vehicle/dashboard')) route = '/vehicle';
          if (mod.code === 'DESIGN_TRACKING' && (!route || route === '/design/dashboard')) route = '/design/matrix';
          if (mod.code === 'DASHBOARDS' && !route) route = '/dashboards';
          assignedModules.push({
            code: mod.code,
            route,
            is_default: Boolean(row.is_default),
          });
        }
      }
      for (const row of umaRows || []) {
        const code = String((row as any).module_code || '');
        const scopeType = String((row as any).scope?.type || 'all').toLowerCase();
        if (!code || scopeType === 'none' || seenModCodes.has(code)) continue;
        seenModCodes.add(code);
        let route = '/';
        if (code === 'VEHICLE_DESK') route = '/vehicle';
        if (code === 'DESIGN_TRACKING') route = '/design/matrix';
        if (code === 'DASHBOARDS') route = '/dashboards';
        assignedModules.push({
          code,
          route,
          is_default: Boolean((row as any).is_default),
        });
      }

      // Step 4: Strict Module Resolution (Non-negotiable governance)
      let destination = '/select-module';
      let activeModuleCode = 'TASK_WORKFLOW';

      if (!isSuperAdmin) {
        if (assignedModules.length === 0) {
          // User has zero authorized modules: deny entry
          await supabase.auth.signOut();
          return NextResponse.redirect(`${redirectOrigin}/login?error=no-module-access`);
        } else if (assignedModules.length === 1) {
          // Exactly 1 module authorized: automatically land on that module
          destination = assignedModules[0].route;
          activeModuleCode = assignedModules[0].code;
        } else {
          // Multiple modules authorized: check for explicit default module
          const explicitDefault = assignedModules.find((m) => m.is_default);
          if (explicitDefault) {
            destination = explicitDefault.route;
            activeModuleCode = explicitDefault.code;
          } else {
            // No default module configured: open Module Selection screen
            destination = '/select-module';
            activeModuleCode = assignedModules[0].code;
          }
        }
      } else {
        // Super Admin: check for explicit default module
        const explicitDefault = assignedModules.find((m) => m.is_default);
        if (explicitDefault) {
          destination = explicitDefault.route;
          activeModuleCode = explicitDefault.code;
        } else {
          // No explicit default: open Module Selection screen
          destination = '/select-module';
          activeModuleCode = 'TASK_WORKFLOW';
        }
      }

      // Step 5: Validate rawNext if requested. With several modules and no default, the deep link is
      // handed to the selection screen instead of overriding it (the person still chooses first).
      if (destination === '/select-module' && rawNext && rawNext !== '/' && !rawNext.startsWith('/select-module') && !rawNext.includes('/login')) {
        destination = `/select-module?next=${encodeURIComponent(rawNext)}`;
      } else if (rawNext && rawNext !== '/' && rawNext !== '/select-module' && !rawNext.includes('/login')) {
        const requestedModule = moduleOfPath(rawNext);
        const isAuthorizedForNext =
          isSuperAdmin ||
          requestedModule === null ||
          assignedModules.some((m) => m.code === requestedModule);
        if (isAuthorizedForNext) {
          destination = rawNext;
          if (requestedModule) activeModuleCode = requestedModule;
        }
      }

      const response = NextResponse.redirect(`${redirectOrigin}${destination}`);
      response.cookies.set('active_module', activeModuleCode, {
        path: '/',
        maxAge: 60 * 60 * 24 * 30, // 30 days
        sameSite: 'lax',
        httpOnly: false,
      });
      // Module gate (lib/module-gate.ts): a fresh sign-in starts unchosen unless a rule already opened a module
      if (destination.startsWith('/select-module')) {
        response.cookies.set('module_chosen', '', { path: '/', maxAge: 0 });
      } else {
        response.cookies.set('module_chosen', '1', { path: '/', sameSite: 'lax', httpOnly: false });
      }

      return response;
    } else {
      const msg = String(authError?.message || "");
      const causeCode = String((authError as any)?.cause?.code || (authError as any)?.code || "");
      console.error("Auth Callback Error:", msg || "User data missing in session", causeCode || "");
      const isNetworkFail = /fetch failed|socket|timeout|econnreset|etimedout|other side closed/i.test(msg + " " + causeCode);
      if (isNetworkFail) {
        return NextResponse.redirect(`${redirectOrigin}/login?error=auth-network-error`);
      }
    }
  }

  // If there's an error or no code, redirect back to login
  return NextResponse.redirect(`${redirectOrigin}/login?error=auth-callback-failed`);
}

