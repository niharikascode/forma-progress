import type { NextRequest } from "next/server";

/** True unless the request carries an Origin header from another host. */
export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = new URL(origin).host;
  return (
    host === request.headers.get("host") ||
    host === request.headers.get("x-forwarded-host")
  );
}
