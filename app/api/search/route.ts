import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/server/auth";
import { haversineKm } from "@/lib/server/engine";
import { federatedSearch, hasSearch, nearbySearch, rankLocalFacilities, type FederatedSearchResult } from "@/lib/server/search";
import { readState } from "@/lib/server/store";
import type { RuntimeState } from "@/lib/server-types";
import type { FacilityRecord } from "@/lib/workspaces";

function naiveSearch(state: RuntimeState, query: string, workspaceId: string): FederatedSearchResult {
  const needle = query.trim().toLowerCase();
  const has = (values: Array<string | undefined>) => values.some(value => value?.toLowerCase().includes(needle));
  return {
    incidents: state.incidents.filter(i => has([i.id, i.title, i.location, i.type])).slice(0, 6),
    reports: state.reports.filter(r => has([r.id, r.translated, r.original, r.location, r.landmark, r.source])).slice(0, 8),
    submissions: state.submissions
      .filter(s => has([s.id, s.rawText, s.transcript, s.locationText, s.extraction?.summary]))
      .slice(0, 6),
    audit: state.audit.filter(a => has([a.entityId, a.detail, a.eventType, a.actor])).slice(0, 6),
    facilities: rankLocalFacilities(query, workspaceId, 8)
  };
}

function publicFacility(facility: FacilityRecord) {
  return {
    id: facility.id,
    name: facility.name,
    code: facility.code,
    address: facility.address,
    lat: facility.lat,
    lon: facility.lon,
    category: facility.category,
    campusArea: facility.campusArea
  };
}

function naiveNearby(state: RuntimeState, lat: number, lon: number, radiusKm: number) {
  const within = <T extends { lat: number; lon: number }>(list: T[]) =>
    list
      .map(item => ({ ...item, distanceMeters: haversineKm({ lat, lon }, item) * 1000 }))
      .filter(item => item.distanceMeters <= radiusKm * 1000)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 25);
  return { incidents: within(state.incidents), reports: within(state.reports) };
}

export async function GET(request: NextRequest) {
  try {
    const operator = await requireOperator();
    const params = request.nextUrl.searchParams;
    const state = await readState(operator.workspace.id);

    if (params.get("mode") === "nearby") {
      const lat = Number(params.get("lat"));
      const lon = Number(params.get("lon"));
      const radiusKm = Number(params.get("radiusKm")) || 25;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return NextResponse.json({ error: "lat and lon are required for nearby search" }, { status: 400 });
      }
      const result = await nearbySearch(state, lat, lon, radiusKm, operator.workspace.id);
      return NextResponse.json({
        source: result ? "typesense" : "fallback",
        ...(result ?? naiveNearby(state, lat, lon, radiusKm))
      });
    }

    const q = params.get("q") || "";
    if (q.trim().length < 2) return NextResponse.json({ source: hasSearch() ? "typesense" : "fallback", incidents: [], reports: [], submissions: [], audit: [], facilities: [] });
    const result = await federatedSearch(state, q, operator.workspace.id);
    const resolved = result ?? naiveSearch(state, q, operator.workspace.id);
    return NextResponse.json({ ...resolved, facilities: resolved.facilities.map(publicFacility), source: result ? "typesense" : "fallback" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
