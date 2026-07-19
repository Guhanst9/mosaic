import { NextRequest, NextResponse } from "next/server";
import { rateLimiter } from "@/lib/server/rate-limit";
import { uwFacilities } from "@/lib/workspaces";

const rateLimited = rateLimiter(60, 60 * 60 * 1000);

export async function GET(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many searches from this connection. Try again later." }, { status: 429 });
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  if (q.length < 2) return NextResponse.json({ facilities: [] });
  const facilities = uwFacilities
    .filter(facility => [facility.name, facility.code, facility.address, ...facility.aliases].some(value => value.toLowerCase().includes(q)))
    .slice(0, 8)
    .map(facility => ({
      id: facility.id,
      name: facility.name,
      code: facility.code,
      address: facility.address,
      lat: facility.lat,
      lon: facility.lon
    }));
  return NextResponse.json({ facilities });
}
