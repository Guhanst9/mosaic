import { afterEach, describe, expect, it, vi } from "vitest";
import { canAutoFuse, geocodeLocation } from "./intake";
import type { IntakeSubmission } from "../server-types";
import { publicReportInitSchema } from "../validation";
import { resolveLocationDetails } from "../workspaces";

function submission(overrides: Partial<IntakeSubmission> = {}): IntakeSubmission {
  const now = new Date().toISOString();
  return {
    id: "MR-TEST", channel: "WEB", status: "PROCESSING", createdAt: now, updatedAt: now,
    rawText: "A building collapsed with people trapped", lat: 39.7, lon: -104.9, media: [],
    extraction: {
      incidentType: "STRUCTURAL COLLAPSE", sourceLanguage: "English", translatedText: "A building collapsed",
      summary: "Occupied building collapse", location: "Test Street", landmark: "Test Street",
      hazards: ["unstable structure"], accessProblems: [], extractionNotes: []
    },
    ...overrides
  };
}

describe("public intake gating", () => {
  it("auto-fuses only complete, supported, geolocated reports", () => {
    expect(canAutoFuse(submission())).toBe(true);
    expect(canAutoFuse(submission({ lat: undefined, lon: undefined }))).toBe(false);
    expect(canAutoFuse(submission({ extraction: { ...submission().extraction!, incidentType: "OTHER" } }))).toBe(false);
    expect(canAutoFuse(submission({ extraction: { ...submission().extraction!, summary: "short" } }))).toBe(false);
  });

  it("rejects unsupported and oversized media declarations", () => {
    expect(publicReportInitSchema.safeParse({
      text: "Fire visible", locationText: "Main Street",
      media: [{ slot: "photo", name: "scene.gif", contentType: "image/gif", size: 100 }]
    }).success).toBe(false);
    expect(publicReportInitSchema.safeParse({
      text: "Fire visible", locationText: "Main Street",
      media: [{ slot: "audio", name: "note.webm", contentType: "audio/webm", size: 16 * 1024 * 1024 }]
    }).success).toBe(false);
  });

  it("requires a complete coordinate pair", () => {
    expect(publicReportInitSchema.safeParse({ text: "Water is rising", lat: 39.7, media: [] }).success).toBe(false);
  });

  it("accepts a reporter-reviewed voice transcript", () => {
    const result = publicReportInitSchema.safeParse({
      text: "Water is rising",
      locationText: "Cedar Bridge",
      voiceTranscript: "Two people are trapped on a roof.",
      media: [{ slot: "audio", name: "note.webm", contentType: "audio/webm", size: 1024 }]
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.voiceTranscript).toContain("Two people");
  });

  it("resolves UW Aerospace reports to the campus directory", () => {
    const details = resolveLocationDetails({
      workspaceId: "uw-seattle",
      text: "Smoke in the aerospace building",
      locationText: "aerospace building",
      lat: 29.2108,
      lon: -81.0228
    });
    expect(details?.facilityCode).toBe("AERB");
    expect(details?.lat).toBeCloseTo(47.65396, 5);
    expect(details?.lon).toBeCloseTo(-122.30583, 5);
    expect(details?.warnings).toContain("Coordinates are outside the UW Seattle workspace");
  });

  it("rejects unresolved off-campus coordinates for UW reports", () => {
    const details = resolveLocationDetails({
      workspaceId: "uw-seattle",
      text: "Something is happening near a random beach",
      locationText: "Daytona Beach",
      lat: 29.2108,
      lon: -81.0228
    });
    expect(details?.lat).toBeUndefined();
    expect(details?.lon).toBeUndefined();
    expect(details?.precision).toBe("UNKNOWN");
  });
});

describe("geocoder adapter", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resolves and caches a typed place", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([
      { lat: "39.7392", lon: "-104.9903", display_name: "Denver, Colorado" }
    ]), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const query = `Denver test ${crypto.randomUUID()}`;
    const first = await geocodeLocation(query);
    const second = await geocodeLocation(query);
    expect(first).toEqual({ lat: 39.7392, lon: -104.9903, label: "Denver, Colorado" });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("bounds UW geocoding to campus", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([
      { lat: "29.2108", lon: "-81.0228", display_name: "Daytona Beach, Florida" },
      { lat: "47.65396", lon: "-122.30583", display_name: "Aerospace & Engineering Research Building, UW Seattle" }
    ]), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await geocodeLocation(`AERB test ${crypto.randomUUID()}`, { uwOnly: true });
    expect(result).toEqual({
      lat: 47.65396,
      lon: -122.30583,
      label: "Aerospace & Engineering Research Building, UW Seattle"
    });
    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toContain("bounded=1");
    expect(requestedUrl).toContain("viewbox=");
  });
});
