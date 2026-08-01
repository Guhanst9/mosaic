import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORKSPACE_ID,
  SEATTLEU_WORKSPACE_ID,
  detectFacility,
  inferWorkspaceForPublicReport,
  isOnCampus,
  resolveLocationDetails,
  seattleuFacilities,
  seattleuInitialState
} from "./workspaces";
import type { RuntimeState } from "./server-types";
import { ingest } from "./server/engine";

const blankState: RuntimeState = { reports: [], incidents: [], actionCards: [], audit: [], submissions: [], resources: [] };

function pointInRing(lon: number, lat: number, ring: [number, number][]) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    if ((y > lat) !== (previousY > lat) && lon < ((previousX - x) * (lat - y)) / (previousY - y) + x) inside = !inside;
  }
  return inside;
}

function pointInFootprint(lon: number, lat: number, facility: (typeof seattleuFacilities)[number]) {
  if (!facility.footprint) return false;
  const polygons = facility.footprint.type === "Polygon" ? [facility.footprint.coordinates] : facility.footprint.coordinates;
  return polygons.some(polygon => pointInRing(lon, lat, polygon[0]) && !polygon.slice(1).some(hole => pointInRing(lon, lat, hole)));
}

describe("Seattle University campus workspace", () => {
  it("contains all 48 official Seattle U and Cornish facilities", () => {
    expect(seattleuFacilities).toHaveLength(48);
    expect(seattleuFacilities.map(facility => facility.name).sort()).toEqual([
      "1103 East Madison Building", "1313 East Columbia Building", "1401 East Jefferson Building",
      "Administration Building", "Advancement and Alumni Building", "Archbishop Murphy Apartments",
      "Arrupe Jesuit Residence", "Bannan Engineering Building", "Bannan Science Building", "Beebe Building",
      "Behnke Family Gallery", "Bellarmine Residence Hall", "CHAF Varsity Soccer and Tennis", "Campion Residence Hall",
      "Casey Building", "Chapel of St. Ignatius", "Cornish Commons", "Cornish Lui Building", "Cornish Main Campus",
      "Cornish Notion Building", "Cornish Playhouse", "Cornish Scene Shop", "Cornish The Annex", "Fine Arts Building",
      "Garrand Building", "Hunthausen Hall", "James C. Pigott Pavilion for Leadership", "James Tower",
      "Jim and Janet Sinegal Center for Science and Innovation", "John and Judy Harding Building",
      "Kolvenbach Homes 1217", "Kolvenbach Homes 1220", "Lee Center for the Arts",
      "Lemieux Library and McGoldrick Learning Commons", "Loyola Hall", "Madison Building", "O'Brien Center",
      "Pigott Building", "Raisbeck Auditorium", "Raisbeck Performance Hall", "Redhawk Center",
      "Seattle University Park", "Student Center", "Sullivan Hall School of Law", "Teilhard de Chardin Hall",
      "The Douglas", "Vi Hilbert Hall", "Xavier Residence Hall"
    ].sort());
  });

  it("uses valid official footprints with an interior centroid in every campus area", () => {
    expect(new Set(seattleuFacilities.map(facility => facility.campusArea))).toEqual(
      new Set(["first-hill", "cornish-main", "seattle-center"])
    );
    for (const facility of seattleuFacilities) {
      expect(facility.footprint, facility.name).toBeDefined();
      expect(pointInFootprint(facility.lon, facility.lat, facility), facility.name).toBe(true);
      expect(isOnCampus(SEATTLEU_WORKSPACE_ID, facility.lat, facility.lon), facility.name).toBe(true);
    }
  });

  it.each([
    ["SINE 200", "seattleu-sinegal"],
    ["Lemieux library lower level", "seattleu-lemieux"],
    ["Redhawk Center court", "seattleu-redhawk"],
    ["CLMB Public Safety", "seattleu-public-safety"]
  ])("resolves %s through the campus directory", (text, facilityId) => {
    expect(detectFacility(SEATTLEU_WORKSPACE_ID, text)?.facility.id).toBe(facilityId);
  });

  it("uses the known facility instead of conflicting device coordinates", () => {
    const resolved = resolveLocationDetails({
      workspaceId: SEATTLEU_WORKSPACE_ID,
      facilityId: "seattleu-sinegal",
      locationText: "SINE 200",
      lat: 47.6504,
      lon: -122.302
    });
    expect(resolved?.facilityId).toBe("seattleu-sinegal");
    expect(resolved?.lat).toBeCloseTo(seattleuFacilities.find(item => item.id === "seattleu-sinegal")!.lat, 5);
    expect(resolved?.warnings).toContain("Device and reported locations conflict");
  });

  it("does not accept unrelated coordinates as a Seattle U location", () => {
    expect(isOnCampus(SEATTLEU_WORKSPACE_ID, 47.6504, -122.302)).toBe(false);
    const resolved = resolveLocationDetails({
      workspaceId: SEATTLEU_WORKSPACE_ID,
      locationText: "Somewhere off campus",
      lat: 47.6504,
      lon: -122.302
    });
    expect(resolved?.lat).toBeUndefined();
    expect(resolved?.warnings.join(" ")).toContain("outside");
  });

  it("routes campus reports only by explicit slug or on-campus coordinates, never by free text", () => {
    // The campus report page passes the slug explicitly.
    expect(inferWorkspaceForPublicReport({ workspaceSlug: SEATTLEU_WORKSPACE_ID, text: "Smoke in SINE" })).toBe(SEATTLEU_WORKSPACE_ID);
    // Device coordinates physically on campus are a high-confidence signal.
    expect(inferWorkspaceForPublicReport({ lat: 47.609, lon: -122.315 })).toBe(SEATTLEU_WORKSPACE_ID);
    // Free report text alone must NOT choose a campus tenant — otherwise a generic default-queue
    // report mentioning a building name is silently misfiled into a campus workspace.
    expect(inferWorkspaceForPublicReport({ text: "Smoke in SINE 200" })).toBe(DEFAULT_WORKSPACE_ID);
  });

  it("lets shared off-campus device coordinates override the campus report page", () => {
    expect(inferWorkspaceForPublicReport({
      workspaceSlug: SEATTLEU_WORKSPACE_ID,
      text: "Flood water is rising near Cedar Bridge",
      lat: 34.0522,
      lon: -118.2437
    })).toBe(DEFAULT_WORKSPACE_ID);
  });

  it("keeps an off-site reporter in the campus workspace after an explicit facility selection", () => {
    expect(inferWorkspaceForPublicReport({
      workspaceSlug: SEATTLEU_WORKSPACE_ID,
      facilityId: "seattleu-sinegal",
      text: "Smoke in SINE 200",
      lat: 34.0522,
      lon: -118.2437
    })).toBe(SEATTLEU_WORKSPACE_ID);
  });

  it("ships five clearly marked training scenarios", () => {
    expect(seattleuInitialState(blankState).seedReports).toHaveLength(5);
  });

  it("keeps training scenarios within the Seattle U workspace and applies campus rules", () => {
    const { state, seedReports } = seattleuInitialState({ ...blankState, resources: [] });
    seedReports.forEach(item => ingest(state, item));
    expect(state.incidents).toHaveLength(5);
    expect(state.incidents.every(item => isOnCampus(SEATTLEU_WORKSPACE_ID, item.lat, item.lon))).toBe(true);
    expect(state.actionCards.some(card => card.resources.some(resource => resource.type === "seattleu_public_safety_patrol"))).toBe(true);
  });
});
