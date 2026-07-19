import type { RuntimeState, WorkspaceConfig } from "./server-types";
import type { Incident, IncidentType, LocationDetails, Report } from "./types";

export const DEFAULT_WORKSPACE_ID = "default";
export const UW_WORKSPACE_ID = "uw-seattle";
export const KNOWN_WORKSPACE_IDS = [DEFAULT_WORKSPACE_ID, UW_WORKSPACE_ID] as const;
export type WorkspaceId = typeof KNOWN_WORKSPACE_IDS[number];

export interface FacilityEntrance {
  id: string;
  name: string;
  lat: number;
  lon: number;
  type: "primary" | "accessible" | "service";
  road: string;
  accessibilityNote?: string;
  approachNote: string;
  verifiedAt: string;
}

export interface FacilityRecord {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lon: number;
  priority?: boolean;
  labelOffset?: [number, number];
  aliases: string[];
  entrances: FacilityEntrance[];
}

export const workspaceConfigs: Record<WorkspaceId, WorkspaceConfig> = {
  [DEFAULT_WORKSPACE_ID]: {
    id: DEFAULT_WORKSPACE_ID,
    slug: "default",
    name: "MOSAIC Command Center",
    shortName: "Command center",
    theme: { accent: "#2b5fc4", accentDeep: "#244da0", accentSoft: "#e7eefc" },
    map: { center: [30, -40], zoom: 3, minZoom: 2 },
    directoryEnabled: false,
    externalFeedsDefault: true
  },
  [UW_WORKSPACE_ID]: {
    id: UW_WORKSPACE_ID,
    slug: UW_WORKSPACE_ID,
    name: "UW Seattle Campus Safety",
    shortName: "UW Seattle",
    cssClass: "workspace-uw",
    theme: { accent: "#4b2e83", accentDeep: "#35205f", accentSoft: "#f2eefb" },
    map: { center: [47.6547, -122.3067], zoom: 16, minZoom: 13 },
    directoryEnabled: true,
    externalFeedsDefault: false
  }
};

export const uwFacilities: FacilityRecord[] = [
  {
    id: "uw-paul-allen",
    name: "Paul G. Allen Center",
    code: "CSE",
    address: "185 E Stevens Way NE, Seattle, WA 98195",
    lat: 47.653232,
    lon: -122.305896,
    priority: true,
    labelOffset: [8, -14],
    aliases: ["paul g allen", "paul allen", "allen center", "allen", "uw cse", "cse", "computer science"],
    entrances: [
      { id: "uw-paul-allen-main", name: "Main entrance", lat: 47.65326, lon: -122.30621, type: "primary", road: "E Stevens Way NE", approachNote: "Approach from E Stevens Way NE and stage outside the main plaza.", accessibilityNote: "Use marked accessible paths from Stevens Way.", verifiedAt: "2026-07-18" },
      { id: "uw-paul-allen-service", name: "Service access", lat: 47.65309, lon: -122.30555, type: "service", road: "E Stevens Way NE", approachNote: "Use only if the main entrance is blocked or directed by UW staff.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-suzzallo",
    name: "Suzzallo Library",
    code: "SUZ",
    address: "4000 15th Ave NE, Seattle, WA 98195",
    lat: 47.655809,
    lon: -122.308053,
    priority: true,
    labelOffset: [8, -12],
    aliases: ["suzzallo", "suzzallo library", "suz", "reading room"],
    entrances: [
      { id: "uw-suzzallo-main", name: "Red Square entrance", lat: 47.65566, lon: -122.30784, type: "primary", road: "Red Square", approachNote: "Approach from Red Square; keep heavy vehicles outside the pedestrian core.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-odegaard",
    name: "Odegaard Library",
    code: "OUG",
    address: "4060 George Washington Lane NE, Seattle, WA 98195",
    lat: 47.656465,
    lon: -122.310421,
    priority: true,
    labelOffset: [8, -10],
    aliases: ["odegaard", "odegaard library", "oug", "ode"],
    entrances: [
      { id: "uw-odegaard-main", name: "Main entrance", lat: 47.6563, lon: -122.31022, type: "primary", road: "George Washington Lane NE", approachNote: "Approach from George Washington Lane NE near Red Square.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-mary-gates",
    name: "Mary Gates Hall",
    code: "MGH",
    address: "1851 NE Grant Lane, Seattle, WA 98195",
    lat: 47.654849,
    lon: -122.307787,
    priority: true,
    labelOffset: [8, 10],
    aliases: ["mary gates", "mary gates hall", "mgh"],
    entrances: [
      { id: "uw-mary-gates-main", name: "Grant Lane entrance", lat: 47.65473, lon: -122.30756, type: "primary", road: "NE Grant Lane", approachNote: "Approach from NE Grant Lane; check for pedestrian crowding.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-hub",
    name: "Husky Union Building",
    code: "HUB",
    address: "4001 E Stevens Way NE, Seattle, WA 98195",
    lat: 47.655369,
    lon: -122.305102,
    priority: true,
    labelOffset: [8, 12],
    aliases: ["hub", "the hub", "husky union", "husky union building"],
    entrances: [
      { id: "uw-hub-main", name: "HUB Yard entrance", lat: 47.65536, lon: -122.30542, type: "primary", road: "E Stevens Way NE", approachNote: "Approach from E Stevens Way NE and stage near HUB Yard.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-aerb",
    name: "Aerospace & Engineering Research Building",
    code: "AERB",
    address: "3795 E Stevens Way NE, Seattle, WA 98195",
    lat: 47.65396,
    lon: -122.30583,
    priority: true,
    aliases: [
      "aerb",
      "aer",
      "aerospace",
      "aerospace building",
      "aerospace engineering",
      "aerospace engineering building",
      "aerospace engineering research building",
      "aerospace and engineering research building",
      "aerospace & engineering research building"
    ],
    entrances: [
      { id: "uw-aerb-main", name: "Stevens Way entrance", lat: 47.65401, lon: -122.30598, type: "primary", road: "E Stevens Way NE", approachNote: "Approach from E Stevens Way NE and stage clear of Engineering pedestrian traffic.", verifiedAt: "2026-07-18" },
      { id: "uw-aerb-service", name: "Service access", lat: 47.65383, lon: -122.30561, type: "service", road: "E Stevens Way NE", approachNote: "Use only if the primary entrance is blocked or directed by UW staff.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-kane",
    name: "Kane Hall",
    code: "KNE",
    address: "4069 Spokane Lane NE, Seattle, WA 98195",
    lat: 47.656601,
    lon: -122.309175,
    priority: true,
    aliases: ["kane", "kane hall", "kne"],
    entrances: [
      { id: "uw-kane-main", name: "Red Square entrance", lat: 47.65643, lon: -122.309, type: "primary", road: "Red Square", approachNote: "Approach from Red Square; keep vehicle staging outside the square.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-bagley",
    name: "Bagley Hall",
    code: "BAG",
    address: "Chemistry Library, Seattle, WA 98195",
    lat: 47.653489,
    lon: -122.308847,
    priority: true,
    aliases: ["bagley", "bagley hall", "bag", "chemistry"],
    entrances: [
      { id: "uw-bagley-main", name: "Stevens Way entrance", lat: 47.65367, lon: -122.30857, type: "primary", road: "E Stevens Way NE", approachNote: "Approach from E Stevens Way NE; keep responders upwind for chemical odor calls.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-husky-stadium",
    name: "Husky Stadium",
    code: "STD",
    address: "3800 Montlake Blvd NE, Seattle, WA 98195",
    lat: 47.650374,
    lon: -122.301976,
    priority: true,
    aliases: ["husky stadium", "stadium", "std"],
    entrances: [
      { id: "uw-husky-stadium-west", name: "West entrance", lat: 47.65045, lon: -122.3032, type: "primary", road: "Montlake Blvd NE", approachNote: "Approach from Montlake Blvd NE; coordinate traffic control for event crowds.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-ima",
    name: "IMA",
    code: "IMA",
    address: "3924 Montlake Blvd NE, Seattle, WA 98195",
    lat: 47.653743,
    lon: -122.301231,
    priority: true,
    aliases: ["ima", "intramural activities building", "gym"],
    entrances: [
      { id: "uw-ima-main", name: "Main entrance", lat: 47.65375, lon: -122.30185, type: "primary", road: "Walla Walla Road NE", approachNote: "Approach from Walla Walla Road NE; use east-side staging if Montlake is congested.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uwmc-montlake",
    name: "UW Medical Center Montlake",
    code: "UWMC",
    address: "1959 NE Pacific St, Seattle, WA 98195",
    lat: 47.649411,
    lon: -122.307638,
    priority: true,
    aliases: ["uwmc", "uw medical center", "uwmc montlake", "medical center", "hospital"],
    entrances: [
      { id: "uwmc-emergency", name: "Emergency entrance", lat: 47.64948, lon: -122.30842, type: "primary", road: "NE Pacific St", approachNote: "Approach from NE Pacific St and coordinate with hospital security.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uwpd",
    name: "UW Police Department",
    code: "UWPD",
    address: "3939 15th Ave NE, Seattle, WA 98195",
    lat: 47.6544,
    lon: -122.312608,
    priority: true,
    aliases: ["uwpd", "uw police", "police department", "campus police"],
    entrances: [
      { id: "uwpd-main", name: "Main entrance", lat: 47.6544, lon: -122.31225, type: "primary", road: "15th Ave NE", approachNote: "Approach from 15th Ave NE.", verifiedAt: "2026-07-18" }
    ]
  },
  {
    id: "uw-hseb",
    name: "Health Sciences Education Building",
    code: "HSEB",
    address: "1607 NE Pacific St, Seattle, WA 98195",
    lat: 47.651638,
    lon: -122.310522,
    priority: true,
    aliases: ["hseb", "health sciences education", "health sciences education building"],
    entrances: [
      { id: "uw-hseb-main", name: "Pacific Street entrance", lat: 47.6515, lon: -122.31074, type: "primary", road: "NE Pacific St", approachNote: "Approach from NE Pacific St; confirm access with Health Sciences security.", verifiedAt: "2026-07-18" }
    ]
  }
];

const allFacilityAliases = uwFacilities.flatMap(facility => [
  facility.name,
  facility.code,
  ...facility.aliases
].map(alias => ({ facility, alias: alias.toLowerCase() })));

export function normalizeWorkspaceId(id?: string | null): WorkspaceId {
  return id === UW_WORKSPACE_ID ? UW_WORKSPACE_ID : DEFAULT_WORKSPACE_ID;
}

export function workspaceConfig(id?: string | null) {
  return workspaceConfigs[normalizeWorkspaceId(id)];
}

export function workspaceIdForSlug(slug?: string | null) {
  return slug === UW_WORKSPACE_ID ? UW_WORKSPACE_ID : DEFAULT_WORKSPACE_ID;
}

export function isOnUwCampus(lat?: number, lon?: number) {
  return Number.isFinite(lat) && Number.isFinite(lon) &&
    lat! >= 47.646 && lat! <= 47.661 &&
    lon! >= -122.3145 && lon! <= -122.299;
}

export function detectUwFacility(text?: string | null) {
  const normalized = (text || "").toLowerCase();
  if (!normalized) return null;
  return allFacilityAliases
    .filter(item => normalized.includes(item.alias))
    .sort((a, b) => b.alias.length - a.alias.length)[0] ?? null;
}

export function locationDetailsForUwFacility(
  facility: FacilityRecord,
  input: {
    rawText?: string;
    matchedAlias?: string;
    floor?: string;
    room?: string;
    entranceName?: string;
    lat?: number;
    lon?: number;
    accessProblems?: string[];
    previous?: LocationDetails;
  } = {}
): LocationDetails {
  const rawText = input.rawText || "";
  const warnings: string[] = [];
  const accessProblems = [...(input.accessProblems || [])];
  const floor = input.floor || extractFloor(rawText) || input.previous?.floor;
  const room = input.room || extractRoom(rawText) || input.previous?.room;
  const entrance = facility.entrances.find(item =>
    input.entranceName
      ? item.name.toLowerCase().includes(input.entranceName.toLowerCase()) || input.entranceName.toLowerCase().includes(item.name.toLowerCase())
      : rawText.toLowerCase().includes(item.name.toLowerCase())
  ) || facility.entrances[0];
  const blocked = rawText.match(/\b(blocked|closed|cannot enter|can't enter|no access|inaccessible)\b/i);

  if (!floor) warnings.push("Floor missing");
  if (!room) warnings.push("Room missing");
  if (input.lat !== undefined && input.lon !== undefined && isOnUwCampus(input.lat, input.lon)) {
    const tooFar = Math.hypot((input.lat - facility.lat) * 111_000, (input.lon - facility.lon) * 74_000) > 350;
    if (tooFar) warnings.push("Device and reported locations conflict");
  }
  if (input.lat !== undefined && input.lon !== undefined && !isOnUwCampus(input.lat, input.lon)) {
    warnings.push("Coordinates are outside the UW Seattle workspace");
  }
  if (blocked) {
    warnings.push("Reporter says an entrance or route may be blocked");
    accessProblems.push("Reporter described blocked or limited access");
  }

  return {
    workspaceId: UW_WORKSPACE_ID,
    campusId: "uw-seattle",
    facilityId: facility.id,
    facilityName: facility.name,
    facilityCode: facility.code,
    floor,
    room,
    entranceId: entrance.id,
    entranceName: entrance.name,
    rawText,
    matchedAlias: input.matchedAlias,
    displayAddress: facility.address,
    lat: facility.lat,
    lon: facility.lon,
    resolutionSource: "DIRECTORY",
    precision: room ? "ROOM" : floor ? "FLOOR" : "BUILDING",
    warnings,
    accessProblems,
    approachRoad: entrance.road,
    approachNote: entrance.approachNote,
    accessibilityNote: entrance.accessibilityNote
  };
}

function extractFloor(text: string) {
  return /(?:floor|level|fl\.?)\s*([a-z0-9-]+)/i.exec(text)?.[1] ||
    /(?:^|\s)(?:on|at)\s+(?:the\s+)?(\d+)(?:st|nd|rd|th)\s+floor/i.exec(text)?.[1];
}

function extractRoom(text: string) {
  return /\b(?:room|rm\.?|suite|lab)\s*([a-z]{0,4}\s*\d{2,5}[a-z]?)\b/i.exec(text)?.[1]?.replace(/\s+/g, " ").toUpperCase();
}

export function resolveLocationDetails(input: {
  workspaceId?: string;
  text?: string;
  locationText?: string;
  lat?: number;
  lon?: number;
  accessProblems?: string[];
  previous?: LocationDetails;
}): LocationDetails | undefined {
  const workspaceId = normalizeWorkspaceId(input.workspaceId);
  if (workspaceId !== UW_WORKSPACE_ID) return input.previous;
  const rawText = [input.locationText, input.text].filter(Boolean).join(" ").trim();
  const match = detectUwFacility(rawText);
  const warnings: string[] = [];
  const accessProblems = [...(input.accessProblems || [])];
  const blocked = rawText.match(/\b(blocked|closed|cannot enter|can't enter|no access|inaccessible)\b/i);
  if (blocked) warnings.push("Reporter says an entrance or route may be blocked");

  if (!match) {
    const outsideCampus = input.lat !== undefined && input.lon !== undefined && !isOnUwCampus(input.lat, input.lon);
    if (outsideCampus) {
      warnings.push("Coordinates are outside the UW Seattle workspace");
    }
    return {
      workspaceId,
      campusId: "uw-seattle",
      rawText,
      lat: outsideCampus ? undefined : input.lat,
      lon: outsideCampus ? undefined : input.lon,
      resolutionSource: input.lat !== undefined && !outsideCampus ? "DEVICE" : "FALLBACK",
      precision: input.lat !== undefined && !outsideCampus ? "COORDINATES" : "UNKNOWN",
      warnings: warnings.length ? warnings : ["Building could not be resolved"],
      accessProblems
    };
  }

  return locationDetailsForUwFacility(match.facility, {
    rawText,
    matchedAlias: match.alias,
    lat: input.lat,
    lon: input.lon,
    accessProblems,
    previous: input.previous
  });
}

export function inferWorkspaceForPublicReport(input: { workspaceSlug?: string; text?: string; locationText?: string; lat?: number; lon?: number }) {
  if (input.workspaceSlug === UW_WORKSPACE_ID) return UW_WORKSPACE_ID;
  if (isOnUwCampus(input.lat, input.lon)) return UW_WORKSPACE_ID;
  if (detectUwFacility([input.text, input.locationText].filter(Boolean).join(" "))) return UW_WORKSPACE_ID;
  return DEFAULT_WORKSPACE_ID;
}

function report(partial: Partial<Report> & Pick<Report, "id" | "reportedAt" | "kind" | "original" | "translated" | "type" | "location" | "landmark" | "lat" | "lon">): Report {
  return {
    language: "English",
    incidentId: "",
    confidence: 0,
    contribution: "Seeded UW campus report.",
    status: "unverified",
    source: "PUBLIC WEB",
    time: new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(partial.reportedAt)),
    ...partial
  };
}

export function uwInitialState(base: RuntimeState): { state: RuntimeState; seedReports: Report[] } {
  const state: RuntimeState = {
    ...base,
    resources: [
      { type: "uwpd_patrol", total: 4, available: 4 },
      { type: "campus_safety_responder", total: 3, available: 3 },
      { type: "uw_facilities_unit_2", total: 2, available: 2 },
      { type: "ehs_duty_officer", total: 1, available: 1 },
      { type: "atc20_structural_team", total: 1, available: 1 },
      { type: "emergency_management_coordinator", total: 2, available: 2 },
      { type: "husky_assist", total: 1, available: 1 },
      { type: "safe_trip_unit", total: 2, available: 2 },
      { type: "seattle_fire_ems_coordination", total: 2, available: 2 },
      { type: "uw_alert_channel", total: 1, available: 1 }
    ]
  };
  const createdAt = new Date("2026-07-18T16:00:00.000Z");
  const seedReports = [
    report({
      id: "R-UW-ALLEN-001",
      reportedAt: createdAt.toISOString(),
      kind: "SMS",
      original: "Smoke on second floor of Paul G Allen room 201. Maybe 2 people coughing.",
      translated: "Smoke reported on the second floor of Paul G. Allen Center near room 201. Two people may need help.",
      type: "URBAN FIRE",
      location: "Paul G. Allen Center",
      landmark: "Paul G. Allen Center",
      victims: [1, 2],
      lat: 47.653232,
      lon: -122.305896,
      locationDetails: resolveLocationDetails({ workspaceId: UW_WORKSPACE_ID, text: "Smoke on second floor of Paul G Allen room 201", locationText: "Paul G Allen room 201" })
    }),
    report({
      id: "R-UW-ALLEN-002",
      reportedAt: new Date(createdAt.getTime() + 4 * 60000).toISOString(),
      kind: "VOICE",
      language: "Spanish",
      original: "Hay humo en el segundo piso del edificio Paul Allen.",
      translated: "There is smoke on the second floor of the Paul Allen building. Three people are nearby.",
      type: "URBAN FIRE",
      location: "Paul G. Allen Center",
      landmark: "Paul G. Allen Center",
      victims: [3, 3],
      lat: 47.653232,
      lon: -122.305896,
      locationDetails: resolveLocationDetails({ workspaceId: UW_WORKSPACE_ID, text: "second floor Paul Allen", locationText: "Paul Allen" })
    }),
    report({
      id: "R-UW-MGH-001",
      reportedAt: new Date(createdAt.getTime() + 9 * 60000).toISOString(),
      kind: "FIELD",
      original: "Burst pipe in Mary Gates Hall. Grant Lane entrance looks wet but passable.",
      translated: "Burst pipe in Mary Gates Hall. Grant Lane entrance looks wet but passable.",
      type: "FLOOD",
      location: "Mary Gates Hall",
      landmark: "Mary Gates Hall",
      lat: 47.654849,
      lon: -122.307787,
      accessProblems: ["Wet entrance"],
      locationDetails: resolveLocationDetails({ workspaceId: UW_WORKSPACE_ID, text: "Burst pipe in Mary Gates Hall Grant Lane entrance", locationText: "Mary Gates Hall", accessProblems: ["Wet entrance"] })
    }),
    report({
      id: "R-UW-BAG-001",
      reportedAt: new Date(createdAt.getTime() + 14 * 60000).toISOString(),
      kind: "SMS",
      original: "Chemical smell on floor 3 of Bagley Hall, maybe lab 332. People are leaving.",
      translated: "Chemical odor on floor 3 of Bagley Hall near lab 332. People are evacuating.",
      type: "HAZMAT",
      location: "Bagley Hall",
      landmark: "Bagley Hall",
      lat: 47.653489,
      lon: -122.308847,
      hazards: ["Chemical odor"],
      locationDetails: resolveLocationDetails({ workspaceId: UW_WORKSPACE_ID, text: "Chemical smell on floor 3 of Bagley Hall lab 332", locationText: "Bagley Hall" })
    }),
    report({
      id: "R-UW-STADIUM-001",
      reportedAt: new Date(createdAt.getTime() + 18 * 60000).toISOString(),
      kind: "FIELD",
      original: "Medical distress near Husky Stadium west entrance after event.",
      translated: "Medical distress near Husky Stadium west entrance after event.",
      type: "RESCUE",
      location: "Husky Stadium",
      landmark: "Husky Stadium",
      lat: 47.650374,
      lon: -122.301976,
      fusionDecision: "REVIEW_REQUIRED",
      locationDetails: resolveLocationDetails({ workspaceId: UW_WORKSPACE_ID, text: "Husky Stadium west entrance", locationText: "Husky Stadium" })
    })
  ];
  return { state, seedReports };
}
