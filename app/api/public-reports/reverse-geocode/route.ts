import { NextRequest, NextResponse } from "next/server";
import { reverseGeocodeLocation } from "@/lib/server/intake";
import { rateLimiter, getClientIp } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const rateLimited = rateLimiter(60, 10 * 60 * 1000);

export async function GET(request: NextRequest) {
  try {
    if (rateLimited(getClientIp(request))) {
      return NextResponse.json({ error: "Too many location lookups. Try again shortly." }, { status: 429 });
    }
    const lat = Number(request.nextUrl.searchParams.get("lat"));
    const lon = Number(request.nextUrl.searchParams.get("lon"));
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      return NextResponse.json({ error: "Valid coordinates are required" }, { status: 400 });
    }
    const location = await reverseGeocodeLocation(lat, lon);
    if (!location) return NextResponse.json({ error: "No nearby address was found" }, { status: 404 });
    return NextResponse.json({ location });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Location lookup failed" },
      { status: 502 }
    );
  }
}
