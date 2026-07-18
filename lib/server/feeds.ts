import type { IncidentType, Report } from "../types";
import type { FeedSyncResult, RuntimeState } from "../server-types";
import { ingest } from "./engine";

const USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson";
const EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=40";
const NWS_URL = "https://api.weather.gov/alerts/active?severity=Extreme,Severe";
const NWS_MAX_ALERTS = 40;

const FETCH_TIMEOUT_MS = 10000;

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`${url} responded ${response.status}`);
  return response.json();
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC"
  }).format(new Date(iso));
}

function baseReport(partial: Omit<Report, "incidentId" | "confidence" | "status" | "time">): Report {
  return {
    ...partial,
    time: `${formatTime(partial.reportedAt)}Z`,
    incidentId: "",
    confidence: 0,
    status: "unverified"
  };
}

interface UsgsFeature {
  id: string;
  properties: { mag: number | null; place: string | null; time: number; url: string; title: string };
  geometry: { coordinates: [number, number, number] };
}

async function fetchUsgsReports(): Promise<Report[]> {
  const data = (await fetchJson(USGS_URL)) as { features: UsgsFeature[] };
  return data.features
    .filter(f => f.geometry?.coordinates && f.properties.mag !== null)
    .map(f => {
      const [lon, lat, depth] = f.geometry.coordinates;
      const place = f.properties.place ?? "Unknown location";
      return baseReport({
        id: `R-USGS-${f.id}`,
        reportedAt: new Date(f.properties.time).toISOString(),
        kind: "SENSOR",
        language: "English",
        original: f.properties.title,
        translated: `M${f.properties.mag?.toFixed(1)} earthquake, ${place} (depth ${Math.round(depth)} km)`,
        type: "EARTHQUAKE",
        location: place,
        landmark: place,
        lat,
        lon,
        contribution: "Seismic network detection with instrument-located epicenter.",
        source: "USGS",
        externalId: `usgs:${f.id}`,
        externalUrl: f.properties.url,
        measure: `M ${f.properties.mag?.toFixed(1)}`
      });
    });
}

const eonetCategoryTypes: Record<string, IncidentType> = {
  wildfires: "WILDFIRE",
  severeStorms: "SEVERE STORM",
  volcanoes: "VOLCANO",
  floods: "FLOOD"
};

interface EonetEvent {
  id: string;
  title: string;
  link: string;
  categories: Array<{ id: string; title: string }>;
  geometry: Array<{ date: string; type: string; coordinates: unknown }>;
}

function eonetPoint(geometry: EonetEvent["geometry"]): { lat: number; lon: number; date: string } | null {
  for (let i = geometry.length - 1; i >= 0; i--) {
    const entry = geometry[i];
    if (entry.type === "Point" && Array.isArray(entry.coordinates)) {
      const [lon, lat] = entry.coordinates as [number, number];
      return { lat, lon, date: entry.date };
    }
    if (entry.type === "Polygon" && Array.isArray(entry.coordinates)) {
      const ring = (entry.coordinates as number[][][])[0];
      if (ring?.length) {
        const lat = ring.reduce((n, p) => n + p[1], 0) / ring.length;
        const lon = ring.reduce((n, p) => n + p[0], 0) / ring.length;
        return { lat, lon, date: entry.date };
      }
    }
  }
  return null;
}

async function fetchEonetReports(): Promise<Report[]> {
  const data = (await fetchJson(EONET_URL)) as { events: EonetEvent[] };
  const reports: Report[] = [];
  for (const event of data.events) {
    const type = event.categories.map(c => eonetCategoryTypes[c.id]).find(Boolean);
    if (!type) continue;
    const point = eonetPoint(event.geometry ?? []);
    if (!point) continue;
    reports.push(
      baseReport({
        id: `R-EONET-${event.id}`,
        reportedAt: new Date(point.date).toISOString(),
        kind: "SATELLITE",
        language: "English",
        original: event.title,
        translated: `${event.categories[0]?.title ?? type}: ${event.title}`,
        type,
        location: event.title,
        landmark: event.title,
        lat: point.lat,
        lon: point.lon,
        contribution: "Earth-observation detection from the NASA EONET event tracker.",
        source: "NASA EONET",
        externalId: `eonet:${event.id}`,
        externalUrl: event.link
      })
    );
  }
  return reports;
}

const nwsEventTypes: Array<[RegExp, IncidentType]> = [
  [/flood|surge|tsunami|seiche/i, "FLOOD"],
  [/fire|red flag/i, "WILDFIRE"],
  [/hazardous materials|chemical|radiological/i, "HAZMAT"],
  [/tornado|thunderstorm|hurricane|tropical|typhoon|storm|wind|blizzard|winter|ice|snow squall/i, "SEVERE STORM"]
];

interface NwsFeature {
  id: string;
  geometry: { type: string; coordinates: number[][][] } | null;
  properties: {
    id: string;
    event: string;
    headline: string | null;
    severity: string;
    areaDesc: string;
    sent: string;
    web?: string;
  };
}

async function fetchNwsReports(): Promise<Report[]> {
  const data = (await fetchJson(NWS_URL, { "User-Agent": "mosaic-local-demo" })) as { features: NwsFeature[] };
  const reports: Report[] = [];
  for (const feature of data.features) {
    if (reports.length >= NWS_MAX_ALERTS) break;
    const match = nwsEventTypes.find(([pattern]) => pattern.test(feature.properties.event));
    if (!match) continue;
    // Zone-referenced alerts carry no geometry; skip those rather than guess a location.
    if (feature.geometry?.type !== "Polygon" || !feature.geometry.coordinates?.[0]?.length) continue;
    const ring = feature.geometry.coordinates[0];
    const lat = ring.reduce((n, p) => n + p[1], 0) / ring.length;
    const lon = ring.reduce((n, p) => n + p[0], 0) / ring.length;
    const area = feature.properties.areaDesc.split(";")[0].trim();
    reports.push(
      baseReport({
        id: `R-NWS-${feature.properties.id.slice(-12)}`,
        reportedAt: new Date(feature.properties.sent).toISOString(),
        kind: "ALERT",
        language: "English",
        original: feature.properties.headline ?? feature.properties.event,
        translated: `${feature.properties.event} — ${area}`,
        type: match[1],
        location: area,
        landmark: area,
        lat,
        lon,
        contribution: "Official National Weather Service warning for the affected area.",
        source: "NWS",
        externalId: `nws:${feature.properties.id}`,
        externalUrl: feature.properties.web,
        measure: feature.properties.severity.toUpperCase()
      })
    );
  }
  return reports;
}

/**
 * Pull all live feeds and run every new event through the same ingestion
 * engine used for operator reports. Items already ingested (matched by
 * externalId) are skipped, so repeated syncs are idempotent.
 */
export async function syncFeeds(state: RuntimeState): Promise<Omit<FeedSyncResult, "state">> {
  const results = await Promise.allSettled([fetchUsgsReports(), fetchEonetReports(), fetchNwsReports()]);
  const feedNames = ["USGS", "NASA EONET", "NWS"];
  const errors: string[] = [];
  const incoming: Report[] = [];

  results.forEach((result, index) => {
    if (result.status === "fulfilled") incoming.push(...result.value);
    else errors.push(`${feedNames[index]}: ${result.reason instanceof Error ? result.reason.message : "fetch failed"}`);
  });

  incoming.sort((a, b) => a.reportedAt.localeCompare(b.reportedAt));

  const known = new Set(state.reports.flatMap(r => (r.externalId ? [r.externalId] : [])));
  let ingested = 0;
  let skipped = 0;
  for (const report of incoming) {
    if (report.externalId && known.has(report.externalId)) {
      skipped++;
      continue;
    }
    try {
      ingest(state, report);
      if (report.externalId) known.add(report.externalId);
      ingested++;
    } catch {
      skipped++;
    }
  }

  state.lastSync = new Date().toISOString();
  return { fetched: incoming.length, ingested, skipped, errors };
}
