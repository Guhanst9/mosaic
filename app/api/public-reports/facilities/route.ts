import { NextRequest, NextResponse } from "next/server";
import { rateLimiter } from "@/lib/server/rate-limit";
import { searchCampusFacilities } from "@/lib/server/search";
import { isCampusWorkspace, workspaceIdForSlug } from "@/lib/workspaces";

// Facility autocomplete is debounced in the client, but a one-hour window is
// still too easy to exhaust during normal typing and repeated report testing.
// Keep abuse protection while letting a real reporter correct and retry.
const rateLimited = rateLimiter(120, 10 * 60 * 1000);

export async function GET(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many searches from this connection. Try again later." }, { status: 429 });
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const workspaceId = workspaceIdForSlug(request.nextUrl.searchParams.get("workspace"));
  if (!isCampusWorkspace(workspaceId)) return NextResponse.json({ facilities: [] });
  if (q.length < 2) return NextResponse.json({ facilities: [] });
  const result = await searchCampusFacilities(q, workspaceId, 8);
  const facilities = result.facilities.map(facility => ({
      id: facility.id,
      name: facility.name,
      code: facility.code,
      address: facility.address,
      lat: facility.lat,
      lon: facility.lon,
      category: facility.category,
      campusArea: facility.campusArea
    }));
  return NextResponse.json({ facilities, source: result.source });
}
