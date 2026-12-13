import { NextResponse, type NextRequest } from "next/server";

// Runs on the server before a page renders: no flash of /projects before bouncing to /login.
// It only checks that a non-expired login cookie exists; the API still verifies the signature
// on every request (a forged cookie gets a 401 and the page logs out — see app/projects/page.tsx).

const COOKIE = "access_token"; // set by the backend (app/lib/auth.py), same domain via the /api rewrite
const AUTH_PAGES = new Set(["/login", "/signup"]);

function hasSession(request: NextRequest): boolean {
  const token = request.cookies.get(COOKIE)?.value;
  if (!token) return false;
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(part)) as { exp?: number };
    return typeof exp !== "number" || exp * 1000 > Date.now();
  } catch {
    return false; // not a JWT
  }
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = hasSession(request);
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (AUTH_PAGES.has(pathname)) return loggedIn ? go("/projects") : NextResponse.next();
  if (!loggedIn) return go("/login");
  if (pathname === "/") return go("/projects");
  return NextResponse.next();
}

// Only pages that need a decision; never /api, static files, icons or the share image
export const config = {
  matcher: ["/", "/projects/:path*", "/login", "/signup"],
};
