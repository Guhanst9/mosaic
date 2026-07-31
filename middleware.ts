import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const devBypass = () =>
  process.env.NODE_ENV === "development" &&
  process.env.MOSAIC_DEV_AUTH_BYPASS === "true" &&
  !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

export async function middleware(request: NextRequest) {
  const isDashboard = request.nextUrl.pathname.startsWith("/dashboard");

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    if (isDashboard && !devBypass()) {
      const login = request.nextUrl.clone();
      login.pathname = "/login";
      login.search = "";
      return NextResponse.redirect(login);
    }
    return NextResponse.next();
  }
  let response = NextResponse.next({ request });
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: cookies => {
          cookies.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        }
      }
    }
  );
  let user = null;
  try {
    const result = await client.auth.getUser();
    user = result.data.user;
  } catch {
    if (!isDashboard) return response;
  }

  // The command center is restricted to administrator accounts.
  if (isDashboard && !devBypass()) {
    if (!user) {
      const login = request.nextUrl.clone();
      login.pathname = "/login";
      login.search = "";
      return NextResponse.redirect(login);
    }
    if (user.app_metadata?.mosaic_role !== "admin") {
      const home = request.nextUrl.clone();
      home.pathname = "/";
      home.search = "?denied=command-center";
      return NextResponse.redirect(home);
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"]
};
