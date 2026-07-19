import { describe, expect, it } from "vitest";
import { calculateIncidentFormationSummary } from "../incident-formation";
import {
  approveAction,
  haversineKm,
  ingest,
  mergeIncidents,
  reopenIncident,
  resolveFusionReview,
  resolveIncident,
  setIncidentPriority,
  splitIncident
} from "./engine";
import { emptyState } from "./store";
import type { Report } from "../types";

let counter = 0;
function makeReport(overrides: Partial<Report>): Report {
  counter += 1;
  return {
    id: `R-TEST-${counter}`,
    reportedAt: "2026-07-16T08:00:00.000Z",
    time: "08:00Z",
    kind: "SENSOR",
    language: "English",
    original: "M4.8 earthquake, 12km ESE of Ridgecrest, CA",
    translated: "M4.8 earthquake, 12km ESE of Ridgecrest, CA (depth 8 km)",
    type: "EARTHQUAKE",
    incidentId: "",
    location: "12km ESE of Ridgecrest, CA",
    landmark: "12km ESE of Ridgecrest, CA",
    lat: 35.62,
    lon: -117.67,
    confidence: 0,
    contribution: "Seismic network detection.",
    status: "unverified",
    source: "USGS",
    ...overrides
  };
}

describe("geography", () => {
  it("computes great-circle distance", () => {
    const la = { lat: 34.05, lon: -118.24 };
    const sf = { lat: 37.77, lon: -122.42 };
    expect(haversineKm(la, sf)).toBeGreaterThan(540);
    expect(haversineKm(la, sf)).toBeLessThan(580);
  });
});

describe("incident fusion", () => {
  it("fuses a nearby aftershock but keeps a different hazard separate", () => {
    const state = emptyState();
    ingest(state, makeReport({}));
    const aftershock = ingest(
      state,
      makeReport({
        reportedAt: "2026-07-16T08:30:00.000Z",
        translated: "M3.2 earthquake, 10km ESE of Ridgecrest, CA (depth 6 km)",
        location: "10km ESE of Ridgecrest, CA",
        landmark: "10km ESE of Ridgecrest, CA",
        lat: 35.64,
        lon: -117.65
      })
    );
    const fire = ingest(
      state,
      makeReport({
        kind: "SATELLITE",
        type: "WILDFIRE",
        translated: "Wildfires: Garnet Fire, Ridgecrest, California",
        location: "Garnet Fire, Ridgecrest, California",
        landmark: "Garnet Fire, Ridgecrest, California",
        lat: 35.6,
        lon: -117.7,
        source: "NASA EONET"
      })
    );

    expect(aftershock.decision).toBe("ATTACHED");
    expect(fire.decision).toBe("CREATED");
    expect(state.incidents).toHaveLength(2);
    expect(state.incidents.find(i => i.type === "EARTHQUAKE")?.reportIds).toHaveLength(2);
  });

  it("routes a medium-strength match to explicit review and supports rejecting it", () => {
    const state = emptyState();
    ingest(state, makeReport({}));
    const result = ingest(
      state,
      makeReport({
        reportedAt: "2026-07-16T08:20:00.000Z",
        translated: "M4.5 earthquake, 30km NW of Barstow, CA (depth 10 km)",
        location: "30km NW of Barstow, CA",
        landmark: "30km NW of Barstow, CA",
        lat: 35.3,
        lon: -117.4
      })
    );

    expect(result.decision).toBe("REVIEW_REQUIRED");
    const created = resolveFusionReview(state, result.report.id, false, "TESTER");
    expect(state.incidents).toHaveLength(2);
    expect(created.reportIds).toEqual([result.report.id]);
  });

  it("reconciles victim ranges by median, never by summing", () => {
    const state = emptyState();
    ingest(state, makeReport({ kind: "FIELD", victims: [8, 12] }));
    ingest(
      state,
      makeReport({
        kind: "911",
        reportedAt: "2026-07-16T08:10:00.000Z",
        victims: [6, 14],
        lat: 35.63,
        lon: -117.66
      })
    );
    const incident = state.incidents[0];
    expect(incident.reportIds).toHaveLength(2);
    expect(incident.victimRange).toEqual([7, 13]);
  });

  it("supports operator split and compatible-hazard merge", () => {
    const state = emptyState();
    ingest(state, makeReport({}));
    ingest(state, makeReport({ reportedAt: "2026-07-16T08:15:00.000Z", lat: 35.63, lon: -117.66 }));
    const source = state.incidents[0];

    const created = splitIncident(state, source.id, [source.reportIds[0]], "TESTER");
    expect(state.incidents).toHaveLength(2);

    mergeIncidents(state, source.id, created.id, "TESTER");
    expect(state.incidents).toHaveLength(1);
    expect(source.reportIds).toHaveLength(2);
  });
});

describe("incident identity", () => {
  it("never reuses an incident id across split, merge, and fresh ingestion", () => {
    const state = emptyState();
    ingest(state, makeReport({}));
    ingest(state, makeReport({ reportedAt: "2026-07-16T08:15:00.000Z", lat: 35.63, lon: -117.66 }));
    const source = state.incidents[0];
    const created = splitIncident(state, source.id, [source.reportIds[0]], "TESTER");
    mergeIncidents(state, source.id, created.id, "TESTER");
    splitIncident(state, source.id, [source.reportIds[0]], "TESTER");
    ingest(state, makeReport({ type: "FLOOD", kind: "ALERT", translated: "Flood Warning — Sacramento County", lat: 38.5, lon: -121.5 }));

    const ids = state.incidents.map(i => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const audited = new Set(state.audit.map(a => a.entityId));
    expect(ids.filter(id => audited.has(id)).length).toBeGreaterThan(0);
  });
});

describe("incident formation explanation", () => {
  it("derives report count, time window, evidence diversity, and shared place", () => {
    const state = emptyState();
    ingest(state, makeReport({
      kind: "VOICE",
      reportedAt: "2026-07-16T08:01:00.000Z",
      landmark: "Central Library",
      location: "Central Library, Riverside"
    }));
    ingest(state, makeReport({
      kind: "PHOTO",
      reportedAt: "2026-07-16T08:12:00.000Z",
      landmark: "central library",
      location: "Central Library, Riverside",
      lat: 35.621,
      lon: -117.671
    }));

    const summary = calculateIncidentFormationSummary(state.incidents[0], state.reports);
    expect(summary.reportCount).toBe(2);
    expect(summary.windowMinutes).toBe(11);
    expect(summary.evidenceTypes).toEqual(["photo", "voice"]);
    expect(summary.sharedPlace).toBe("Central Library");
    expect(summary.victimConflict).toBe(false);
  });

  it("flags only victim ranges with no common overlap", () => {
    const state = emptyState();
    ingest(state, makeReport({ kind: "FIELD", victims: [8, 10], landmark: "North Tower" }));
    ingest(state, makeReport({
      kind: "911",
      reportedAt: "2026-07-16T08:06:00.000Z",
      victims: [12, 14],
      landmark: "North Tower",
      lat: 35.621,
      lon: -117.671
    }));

    expect(calculateIncidentFormationSummary(state.incidents[0], state.reports).victimConflict).toBe(true);
  });

  it("omits unsupported corroboration for one-report incidents", () => {
    const state = emptyState();
    ingest(state, makeReport({ kind: "SMS", landmark: "" }));

    const summary = calculateIncidentFormationSummary(state.incidents[0], state.reports);
    expect(summary.reportCount).toBe(1);
    expect(summary.windowMinutes).toBeNull();
    expect(summary.sharedPlace).toBeUndefined();
    expect(summary.evidenceTypes).toEqual(["text"]);
  });
});

describe("action approval", () => {
  it("uses deterministic rules for new public-report incident types", () => {
    const state = emptyState();
    const collapse = ingest(state, makeReport({
      type: "STRUCTURAL COLLAPSE", kind: "FIELD", source: "PUBLIC WEB",
      translated: "Apartment building collapsed with residents trapped"
    })).incident;
    const resources = state.actionCards.find(card => card.incidentId === collapse.id)!.resources.map(item => item.type);
    expect(resources).toEqual(["usar_team", "ems_team", "structural_engineer"]);
    expect(state.actionCards.find(card => card.incidentId === collapse.id)!.triggerFacts).toEqual([
      "STRUCTURAL COLLAPSE selected Structural Rescue Playbook §2.2",
      "Fixed rule used: Structural rescue initial response requests 1 usar team, 1 ems team, 1 structural engineer",
      "Inventory check passed for 3 requested resource types"
    ]);

    const unknown = ingest(state, makeReport({
      type: "OTHER", kind: "FIELD", source: "PUBLIC WEB", lat: 40.2, lon: -105.1,
      translated: "Unclassified public condition"
    })).incident;
    const card = state.actionCards.find(item => item.incidentId === unknown.id)!;
    expect(card.resources).toEqual([]);
    expect(card.missingInformation).toContain("Operator classification required before resources can be recommended");
    expect(card.triggerFacts).toContain("Inventory check deferred because no resources can be reserved before classification");
  });

  it("reserves inventory once and is idempotent", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    approveAction(state, incident.id, "TESTER");
    approveAction(state, incident.id, "TESTER");
    expect(state.resources.find(r => r.type === "usar_team")?.available).toBe(1);
    expect(state.resources.find(r => r.type === "ems_team")?.available).toBe(3);
    expect(incident.status).toBe("CONFIRMED");
  });

  it("rechecks live inventory before approval so resources never drop below zero", () => {
    const state = emptyState();
    const first = ingest(state, makeReport({
      type: "FLOOD",
      kind: "FIELD",
      translated: "Floodwater entering a building",
      lat: 35,
      lon: -117
    })).incident;
    const second = ingest(state, makeReport({
      type: "FLOOD",
      kind: "FIELD",
      translated: "Floodwater covering a different road",
      lat: 40,
      lon: -117
    })).incident;
    const third = ingest(state, makeReport({
      type: "FLOOD",
      kind: "FIELD",
      translated: "Floodwater around another neighborhood",
      lat: 45,
      lon: -117
    })).incident;

    approveAction(state, first.id, "TESTER");
    approveAction(state, second.id, "TESTER");
    expect(() => approveAction(state, third.id, "TESTER")).toThrow("Action cannot be approved while resources are unavailable");
    expect(state.resources.find(r => r.type === "swiftwater_team")?.available).toBe(0);
  });

  it("freezes an approved card so later evidence cannot drift reserved quantities", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    approveAction(state, incident.id, "TESTER");
    const before = state.actionCards.find(c => c.incidentId === incident.id)!.resources.find(
      r => r.type === "usar_team"
    )!.quantity;

    // Pile on corroboration that would raise confidence past the 2-team threshold.
    ingest(state, makeReport({ kind: "FIELD", reportedAt: "2026-07-16T08:05:00.000Z", lat: 35.63, lon: -117.66 }));
    ingest(state, makeReport({ kind: "PHOTO", reportedAt: "2026-07-16T08:10:00.000Z", lat: 35.62, lon: -117.68 }));

    const card = state.actionCards.find(c => c.incidentId === incident.id)!;
    expect(card.approvalStatus).toBe("APPROVED");
    expect(card.resources.find(r => r.type === "usar_team")?.quantity).toBe(before);
    expect(card.triggerFacts).toContain("Corroboration threshold not met: earthquake confidence is below 80%, so USAR quantity stays at 1");
  });
});

describe("incident lifecycle", () => {
  it("releases reserved resources back to inventory on resolve, once", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    approveAction(state, incident.id, "TESTER");
    expect(state.resources.find(r => r.type === "usar_team")?.available).toBe(1);

    resolveIncident(state, incident.id, "TESTER");
    expect(incident.status).toBe("RESOLVED");
    expect(incident.resolvedBy).toBe("TESTER");
    expect(state.resources.find(r => r.type === "usar_team")?.available).toBe(2);

    // Resolving twice must not double-release inventory.
    resolveIncident(state, incident.id, "TESTER");
    expect(state.resources.find(r => r.type === "usar_team")?.available).toBe(2);
  });

  it("reopens a resolved incident without re-reserving resources", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    approveAction(state, incident.id, "TESTER");
    resolveIncident(state, incident.id, "TESTER");

    reopenIncident(state, incident.id, "TESTER");
    expect(incident.status).toBe("CONFIRMED");
    expect(incident.resolvedAt).toBeUndefined();
    expect(state.resources.find(r => r.type === "usar_team")?.available).toBe(2);
  });

  it("blocks approve, split, and merge on a resolved incident", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    const other = ingest(state, makeReport({ reportedAt: "2026-07-16T09:00:00.000Z", lat: 10, lon: 10 })).incident;
    resolveIncident(state, incident.id, "TESTER");

    expect(() => approveAction(state, incident.id, "TESTER")).toThrow();
    expect(() => splitIncident(state, incident.id, [incident.reportIds[0]], "TESTER")).toThrow();
    expect(() => mergeIncidents(state, other.id, incident.id, "TESTER")).toThrow();
  });

  it("lets an operator change priority and records it in the audit trail", () => {
    const state = emptyState();
    const incident = ingest(state, makeReport({})).incident;
    expect(incident.priority).toBe("CRITICAL");

    setIncidentPriority(state, incident.id, "MEDIUM", "TESTER");
    expect(incident.priority).toBe("MEDIUM");
    expect(state.audit.some(e => e.eventType === "PRIORITY_CHANGED")).toBe(true);

    resolveIncident(state, incident.id, "TESTER");
    expect(() => setIncidentPriority(state, incident.id, "HIGH", "TESTER")).toThrow();
  });
});
