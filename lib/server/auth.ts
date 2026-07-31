import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabaseAdmin, hasSupabaseAuth } from "./supabase";
import { DEFAULT_WORKSPACE_ID, SEATTLEU_WORKSPACE_ID, UW_WORKSPACE_ID, workspaceConfig } from "../workspaces";

export const ADMIN_ROLE = "admin";

function devBypassAllowed() {
  return process.env.NODE_ENV !== "production" && process.env.MOSAIC_DEV_AUTH_BYPASS === "true";
}

async function getSessionUser() {
  const cookieStore = await cookies();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: values => {
          try {
            values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Components cannot write cookies; middleware refreshes the session.
          }
        }
      }
    }
  );
  const { data: { user } } = await client.auth.getUser();
  return user;
}

async function workspaceIdForOperator(userId: string, email: string) {
  const admin = getSupabaseAdmin();
  if (admin) {
    try {
      // Parameterized .eq() filters — never string-interpolate the user-controlled email into a
      // PostgREST .or() expression, where a crafted address could alter the filter.
      const byUser = await admin
        .from("workspace_memberships")
        .select("workspace_id")
        .eq("user_id", userId)
        .limit(1)
        .maybeSingle();
      if (byUser.data?.workspace_id) return byUser.data.workspace_id as string;
      const byEmail = await admin
        .from("workspace_memberships")
        .select("workspace_id")
        .eq("email", email)
        .limit(1)
        .maybeSingle();
      if (byEmail.data?.workspace_id) return byEmail.data.workspace_id as string;
    } catch {
      // Migration may not be applied locally yet; use the demo-account fallback below.
    }
  }
  const normalizedEmail = email.toLowerCase();
  if (normalizedEmail === "admin-uw@mosaic.test") return UW_WORKSPACE_ID;
  if (normalizedEmail === "admin-seattleu@mosaic.test") return SEATTLEU_WORKSPACE_ID;
  return DEFAULT_WORKSPACE_ID;
}

/**
 * Command-center access requires an administrator account: a Supabase user whose
 * app_metadata.mosaic_role is "admin". app_metadata can only be set with the
 * service key, so regular sign-ups can never grant themselves access.
 */
export async function getOperator() {
  if (devBypassAllowed()) {
    return { id: "local-operator", email: "local@mosaic.test", workspace: workspaceConfig(DEFAULT_WORKSPACE_ID) };
  }
  if (!hasSupabaseAuth()) {
    return null;
  }

  const user = await getSessionUser();
  if (!user || user.app_metadata?.mosaic_role !== ADMIN_ROLE) return null;
  const email = user.email ?? "operator";
  const workspaceId = await workspaceIdForOperator(user.id, email);
  return { id: user.id, email, workspace: workspaceConfig(workspaceId) };
}

export async function requireOperator() {
  const operator = await getOperator();
  if (!operator) throw new Error("UNAUTHORIZED");
  return operator;
}

export async function requireOperatorPage() {
  const operator = await getOperator();
  if (operator) return operator;
  // A signed-in non-admin is sent home; anonymous visitors get the sign-in page.
  if (hasSupabaseAuth() && !devBypassAllowed() && (await getSessionUser())) redirect("/");
  redirect("/login");
}
