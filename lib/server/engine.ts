import type { Incident, IncidentType, Report } from "../types";
import type { AuditEvent, IngestResult, RuntimeActionCard, RuntimeState } from "../server-types";

const colors: Record<IncidentType, string> = {
  EARTHQUAKE: "#f06445",
  WILDFIRE: "#f89c4b",
  "SEVERE STORM": "#5ca9ff",
  FLOOD: "#53b8e0",
  VOLCANO: "#e05353",
  HAZMAT: "#a78bfa",
  "STRUCTURAL COLLAPSE": "#c46842",
  "URBAN FIRE": "#d94f35",
  RESCUE: "#2978b8",
  OTHER: "#667085"
};

const priorities: Record<IncidentType, Incident["priority"]> = {
  EARTHQUAKE: "CRITICAL",
  VOLCANO: "CRITICAL",
  WILDFIRE: "HIGH",
  FLOOD: "HIGH",
  "SEVERE STORM": "MEDIUM",
  HAZMAT: "HIGH",
  "STRUCTURAL COLLAPSE": "CRITICAL",
  "URBAN FIRE": "CRITICAL",
  RESCUE: "HIGH",
  OTHER: "MEDIUM"
};

const titles: Record<IncidentType, string> = {
  EARTHQUAKE: "Seismic event",
  WILDFIRE: "Wildfire",
  "SEVERE STORM": "Severe storm",
  FLOOD: "Flooding",
  VOLCANO: "Volcanic activity",
  HAZMAT: "Hazardous materials",
  "STRUCTURAL COLLAPSE": "Structural collapse",
  "URBAN FIRE": "Urban fire",
  RESCUE: "Rescue needed",
  OTHER: "Unclassified emergency"
};

/** Great-circle distance in kilometers. */
export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

const words = (value: string) =>
  new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3));

const overlap = (a: string, b: string) => {
  const one = words(a);
  const two = words(b);
  if (!one.size || !two.size) return 0;
  return [...one].filter(w => two.has(w)).length / Math.min(one.size, two.size);
};

const minutesBetween = (a: string, b: string) =>
  Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60000;

/**
 * Deterministic fusion score (0-100) between an incoming report and an
 * existing incident. Components: geography (0-35), semantics (0-25),
 * recency (0-20), shared place names (0-20). Hazard types must match.
 */
export function candidateScore(report: Report, incident: Incident, state: RuntimeState) {
  if (report.type !== incident.type) return 0;
  const previous = state.reports.filter(r => incident.reportIds.includes(r.id));
  if (!previous.length) return 0;
  const incomingFacility = report.locationDetails?.facilityId;
  const incidentFacility = incident.locationDetails?.facilityId;
  if (incomingFacility && incidentFacility && incomingFacility !== incidentFacility) return 0;
  if (report.locationDetails?.warnings?.some(item => /could not be resolved|multiple buildings|conflict|outside/i.test(item))) return 0;

  const km = haversineKm(report, incident);
  // Full geographic credit inside ~10 km, fading to zero near 120 km.
  const location = incomingFacility && incomingFacility === incidentFacility
    ? 35
    : Math.max(0, 35 - Math.max(0, km - 10) * 0.32);

  // Positive-evidence gate. Geography and recency alone are not evidence that two same-type
  // reports describe the SAME incident. Without a shared facility, near-identical coordinates,
  // or any overlapping place/description tokens, this report starts its own incident instead of
  // silently attaching — otherwise two distinct emergencies kilometers apart fuse on proximity.
  const sameFacility = Boolean(incomingFacility && incomingFacility === incidentFacility);
  const evidenceOverlap = Math.max(0, ...previous.map(r => Math.max(
    overlap(report.translated, r.translated),
    overlap(report.landmark, r.landmark),
    overlap(report.location, r.location)
  )));
  if (!sameFacility && km >= 1 && evidenceOverlap <= 0) return 0;

  const semantics = 18 + Math.max(0, ...previous.map(r => overlap(report.translated, r.translated))) * 7;

  const latest = previous[previous.length - 1];
  const minutes = minutesBetween(report.reportedAt, latest.reportedAt);
  // Reports within 6 hours of the incident's latest evidence keep full credit.
  const time = Math.max(0, 20 - Math.max(0, minutes - 360) / 90);

  const roomBoost = incomingFacility && incomingFacility === incidentFacility &&
    report.locationDetails?.room && report.locationDetails.room === incident.locationDetails?.room ? 6 : 0;
  const floorBoost = incomingFacility && incomingFacility === incidentFacility &&
    report.locationDetails?.floor && report.locationDetails.floor === incident.locationDetails?.floor ? 4 : 0;
  const details =
    Math.max(0, ...previous.map(r =>
      Math.max(overlap(report.landmark, r.landmark), overlap(report.location, r.location))
    )) * 20 + roomBoost + floorBoost;

  return Math.min(100, Math.round(location + semantics + time + details));
}

function allocateIncidentId(state: RuntimeState) {
  // Audit entityIds included so a retired id (e.g. merged away) is never resurrected with stale history.
  const used = [
    ...state.incidents.map(i => i.id),
    ...state.reports.map(r => r.incidentId),
    ...state.audit.map(a => a.entityId)
  ];
  const numbers = used.map(id => Number(/^MOSAIC-(\d+)$/.exec(id ?? "")?.[1])).filter(Number.isFinite);
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  return `MOSAIC-${String(next).padStart(3, "0")}`;
}

function reconcileIncident(incident: Incident, state: RuntimeState) {
  const evidence = state.reports.filter(r => incident.reportIds.includes(r.id));
  if (!evidence.length) return;

  const ranges = evidence.flatMap(r => (r.victims ? [r.victims] : []));
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  };
  if (ranges.length) {
    incident.victimRange = [median(ranges.map(v => v[0])), median(ranges.map(v => v[1]))];
  }

  const facilityEvidence = evidence.find(r => r.locationDetails?.facilityId && r.locationDetails.lat && r.locationDetails.lon);
  incident.lat = facilityEvidence?.locationDetails?.lat ?? evidence.reduce((n, r) => n + r.lat, 0) / evidence.length;
  incident.lon = facilityEvidence?.locationDetails?.lon ?? evidence.reduce((n, r) => n + r.lon, 0) / evidence.length;
  incident.location = evidence[evidence.length - 1].location;
  incident.locationDetails = facilityEvidence?.locationDetails || evidence[evidence.length - 1].locationDetails || incident.locationDetails;
  // Positional uncertainty shrinks with corroboration: 25 km single-source down to a 3 km floor.
  incident.uncertainty = Math.max(3000, 25000 - evidence.length * 4500);

  const kinds = new Set(evidence.map(r => r.kind)).size;
  const sources = new Set(evidence.map(r => r.source ?? "operator")).size;
  const official = evidence.some(r => r.kind === "SENSOR" || r.kind === "ALERT");
  const visual = evidence.some(r => r.kind === "SATELLITE" || r.kind === "PHOTO");
  const rangeConflict =
    ranges.length > 1 && Math.max(...ranges.map(v => v[1])) - Math.min(...ranges.map(v => v[0])) > 3;

  incident.confidence = Math.min(
    98,
    Math.round(
      38 +
        evidence.length * 9 +
        kinds * 4 +
        sources * 2 +
        (official ? 8 : 0) +
        (visual ? 5 : 0) -
        (rangeConflict ? 4 : 0)
    )
  );
}

function audit(state: RuntimeState, entityId: string, eventType: string, detail: string, actor = "MOSAIC") {
  const event: AuditEvent = {
    id: crypto.randomUUID(),
    time: new Date().toISOString(),
    entityId,
    actor,
    eventType,
    detail
  };
  state.audit.push(event);
}

export function ingest(state: RuntimeState, incoming: Report): IngestResult {
  if (state.reports.some(r => r.id === incoming.id)) {
    throw new Error(`Duplicate report ${incoming.id}`);
  }
  if (incoming.externalId && state.reports.some(r => r.externalId === incoming.externalId)) {
    throw new Error(`Duplicate external report ${incoming.externalId}`);
  }

  const candidates = state.incidents
    .map(incident => ({ incident, score: candidateScore(incoming, incident, state) }))
    .sort((a, b) => b.score - a.score);
  const best = candidates[0];

  let incident: Incident;
  let decision: IngestResult["decision"];

  if (best && best.score >= 62) {
    incident = best.incident;
    incoming.incidentId = incident.id;
    incident.reportIds.push(incoming.id);
    decision = best.score >= 82 ? "ATTACHED" : "REVIEW_REQUIRED";
  } else {
    const id = allocateIncidentId(state);
    incoming.incidentId = id;
    incident = {
      id,
      title: titles[incoming.type],
      type: incoming.type,
      priority: priorities[incoming.type],
      location: incoming.location,
      uncertainty: 25000,
      lat: incoming.lat,
      lon: incoming.lon,
      confidence: 48,
      victimRange: incoming.victims,
      reportIds: [incoming.id],
      status: "PROVISIONAL",
      color: colors[incoming.type],
      locationDetails: incoming.locationDetails
    };
    state.incidents.push(incident);
    decision = "CREATED";
  }

  const score = best?.score ?? 0;
  state.reports.push(incoming);
  incoming.fusionDecision = decision;
  incoming.matchScore = score;
  reconcileIncident(incident, state);
  audit(state, incident.id, "REPORT_INGESTED", `${incoming.id} ${decision.toLowerCase()} · match score ${score}%`);
  buildActionCard(state, incident);
  return { report: incoming, incident, matchScore: score, decision };
}

interface PlaybookRule {
  resources: (incident: Incident) => Array<[string, number]>;
  missing: string[];
  citation: string;
  explanation: string[];
  actionName: string;
}

const rules: Record<IncidentType, PlaybookRule> = {
  EARTHQUAKE: {
    resources: incident => [
      ["usar_team", incident.confidence >= 80 ? 2 : 1],
      ["ems_team", 1],
      ["structural_engineer", 1]
    ],
    missing: ["Confirm structural damage reports", "Confirm shaking intensity at populated centers"],
    citation: "Seismic Response Playbook §2.1",
    actionName: "Seismic initial response",
    explanation: [
      "USAR staffing follows the corroboration threshold in the authored rule",
      "Structural assessment precedes any building re-entry"
    ]
  },
  WILDFIRE: {
    resources: () => [
      ["fire_crew", 2],
      ["air_tanker", 1],
      ["evac_coordinator", 1]
    ],
    missing: ["Confirm fire perimeter and spread direction", "Confirm evacuation zone population"],
    citation: "Wildland Fire Playbook §1.4",
    actionName: "Wildland initial attack",
    explanation: ["Initial attack pairing of ground crews with air support per authored rule"]
  },
  "SEVERE STORM": {
    resources: () => [
      ["ems_team", 1],
      ["utility_crew", 1],
      ["shelter_liaison", 1]
    ],
    missing: ["Confirm storm track against populated areas"],
    citation: "Severe Weather Playbook §3.2",
    actionName: "Severe weather staging",
    explanation: ["Utility and shelter staging precedes landfall or peak impact"]
  },
  FLOOD: {
    resources: () => [
      ["swiftwater_team", 1],
      ["ems_team", 1],
      ["shelter_liaison", 1]
    ],
    missing: ["Confirm water depth and rate of rise", "Confirm road access for teams"],
    citation: "Flood Response Playbook §2.3",
    actionName: "Flood response staging",
    explanation: ["Swiftwater capability is staged before conditions block access"]
  },
  VOLCANO: {
    resources: () => [
      ["evac_coordinator", 1],
      ["air_quality_unit", 1],
      ["shelter_liaison", 1]
    ],
    missing: ["Confirm exclusion zone radius", "Confirm ashfall forecast"],
    citation: "Volcanic Activity Playbook §1.2",
    actionName: "Volcanic evacuation support",
    explanation: ["Evacuation coordination and air monitoring lead the volcanic response"]
  },
  HAZMAT: {
    resources: () => [
      ["hazmat_unit", 1],
      ["fire_crew", 1],
      ["ems_team", 1]
    ],
    missing: ["Confirm substance identification", "Confirm wind direction for plume modeling"],
    citation: "Hazardous Materials Playbook §4.1",
    actionName: "Hazardous materials containment",
    explanation: ["Containment precedes remediation per authored rule"]
  },
  "STRUCTURAL COLLAPSE": {
    resources: () => [["usar_team", 1], ["ems_team", 1], ["structural_engineer", 1]],
    missing: ["Confirm building occupancy", "Confirm secondary collapse hazards"],
    citation: "Structural Rescue Playbook §2.2",
    actionName: "Structural rescue initial response",
    explanation: ["USAR, medical support, and structural assessment deploy together"]
  },
  "URBAN FIRE": {
    resources: () => [["fire_crew", 2], ["ems_team", 1]],
    missing: ["Confirm occupancy", "Confirm hydrant access and exposures"],
    citation: "Urban Fire Playbook §1.1",
    actionName: "Urban fire first alarm",
    explanation: ["Two initial crews pair suppression with search while EMS stages nearby"]
  },
  RESCUE: {
    resources: () => [["usar_team", 1], ["ems_team", 1]],
    missing: ["Confirm rescue mechanism", "Confirm safe team access"],
    citation: "Technical Rescue Playbook §1.3",
    actionName: "Technical rescue initial response",
    explanation: ["A rescue team deploys with medical support until the mechanism is confirmed"]
  },
  OTHER: {
    resources: () => [],
    missing: ["Operator classification required before resources can be recommended"],
    citation: "Intake Triage Standard §1.0",
    actionName: "Human triage",
    explanation: ["Unclassified reports stay under human review"]
  }
};

const uwRules: Partial<Record<IncidentType, PlaybookRule>> = {
  EARTHQUAKE: {
    resources: () => [["uwpd_patrol", 1], ["uw_facilities_unit_2", 1], ["atc20_structural_team", 1], ["emergency_management_coordinator", 1]],
    missing: ["Confirm affected building occupancy", "Confirm safe access route"],
    citation: "UW Campus Safety Seismic Annex §1.0",
    actionName: "Campus seismic initial response",
    explanation: ["UWPD secures the scene while facilities and structural assessment verify building safety"]
  },
  FLOOD: {
    resources: () => [["uw_facilities_unit_2", 1], ["uwpd_patrol", 1]],
    missing: ["Confirm water depth", "Confirm building entrance access"],
    citation: "UW Facilities Water Intrusion Playbook §2.0",
    actionName: "Campus flood response",
    explanation: ["Facilities handles water isolation while UWPD manages access and scene control"]
  },
  HAZMAT: {
    resources: () => [["uwpd_patrol", 1], ["ehs_duty_officer", 1], ["uw_facilities_unit_2", 1], ["seattle_fire_ems_coordination", 1]],
    missing: ["Confirm substance identity", "Confirm ventilation and evacuation status"],
    citation: "UW EH&S Hazardous Materials Response §4.0",
    actionName: "Campus hazmat response",
    explanation: ["EH&S leads substance assessment while UWPD and Seattle Fire/EMS coordinate perimeter and medical support"]
  },
  "STRUCTURAL COLLAPSE": {
    resources: () => [["uwpd_patrol", 1], ["uw_facilities_unit_2", 1], ["atc20_structural_team", 1], ["emergency_management_coordinator", 1]],
    missing: ["Confirm building occupancy", "Confirm secondary collapse hazards"],
    citation: "UW Building Assessment Playbook §3.0",
    actionName: "Campus structural response",
    explanation: ["UWPD, Facilities, and ATC-20 assessment deploy together for building safety decisions"]
  },
  "URBAN FIRE": {
    resources: () => [["uwpd_patrol", 1], ["uw_facilities_unit_2", 1], ["seattle_fire_ems_coordination", 1]],
    missing: ["Confirm smoke or flame location", "Confirm evacuation status"],
    citation: "UW Campus Fire Coordination Playbook §1.0",
    actionName: "Campus fire coordination",
    explanation: ["UWPD and Facilities support evacuation and access while Seattle Fire/EMS handles fire response"]
  },
  RESCUE: {
    resources: () => [["uwpd_patrol", 1], ["campus_safety_responder", 1], ["seattle_fire_ems_coordination", 1]],
    missing: ["Confirm rescue mechanism", "Confirm safest access point"],
    citation: "UW Campus Rescue Triage §1.0",
    actionName: "Campus rescue response",
    explanation: ["Campus responders locate the person while UWPD and Seattle Fire/EMS coordinate the response"]
  },
  "SEVERE STORM": {
    resources: () => [["emergency_management_coordinator", 1], ["uw_facilities_unit_2", 1], ["uw_alert_channel", 1]],
    missing: ["Confirm impacted facilities", "Confirm shelter or closure needs"],
    citation: "UW Severe Weather Playbook §3.0",
    actionName: "Campus severe weather coordination",
    explanation: ["Emergency Management coordinates messaging while Facilities checks campus impacts"]
  },
  OTHER: {
    resources: () => [],
    missing: ["Operator classification required before resources can be recommended"],
    citation: "UW Campus Intake Triage §1.0",
    actionName: "Human triage",
    explanation: ["Unclassified campus reports stay under human review"]
  }
};

const seattleuRules: Partial<Record<IncidentType, PlaybookRule>> = {
  "URBAN FIRE": {
    resources: () => [["seattleu_public_safety_patrol", 1], ["seattleu_facilities", 1], ["seattleu_fire_ems_coordination", 1]],
    missing: ["Confirm smoke or flame location", "Confirm evacuation status"],
    citation: "Seattle U Public Safety fire coordination training reference",
    actionName: "Campus fire coordination",
    explanation: ["Public Safety supports scene access while Fire/EMS coordination is requested", "Training inventory is simulated until Seattle U validates operating procedures"]
  },
  FLOOD: {
    resources: () => [["seattleu_facilities", 1], ["seattleu_public_safety_patrol", 1]],
    missing: ["Confirm water source", "Confirm affected floor and access conditions"],
    citation: "Seattle U facilities response training reference",
    actionName: "Campus water intrusion response",
    explanation: ["Facilities assessment is paired with Public Safety scene support", "Training inventory is simulated until Seattle U validates operating procedures"]
  },
  HAZMAT: {
    resources: () => [["seattleu_public_safety_patrol", 1], ["seattleu_facilities", 1], ["seattleu_fire_ems_coordination", 1]],
    missing: ["Confirm substance identity", "Confirm ventilation and evacuation status"],
    citation: "Seattle U Public Safety hazardous-materials training reference",
    actionName: "Campus hazard coordination",
    explanation: ["Public Safety secures the scene while facilities and Fire/EMS coordination assess the hazard", "Training inventory is simulated until Seattle U validates operating procedures"]
  },
  RESCUE: {
    resources: () => [["seattleu_public_safety_patrol", 1], ["seattleu_first_aid_aed", 1], ["seattleu_fire_ems_coordination", 1]],
    missing: ["Confirm patient condition", "Confirm the safest responder access"],
    citation: "Seattle U Public Safety first aid and AED training reference",
    actionName: "Campus medical coordination",
    explanation: ["Public Safety and first-aid capability are staged while Fire/EMS coordination is requested", "Training inventory is simulated until Seattle U validates operating procedures"]
  },
  "STRUCTURAL COLLAPSE": {
    resources: () => [["seattleu_public_safety_patrol", 1], ["seattleu_facilities", 1], ["seattleu_emergency_communications", 1]],
    missing: ["Confirm occupancy", "Confirm secondary collapse hazards"],
    citation: "Seattle U emergency operations training reference",
    actionName: "Campus structural coordination",
    explanation: ["Public Safety restricts access while facilities and emergency communications coordinate escalation", "Training inventory is simulated until Seattle U validates operating procedures"]
  },
  OTHER: {
    resources: () => [],
    missing: ["Operator classification required before a resource recommendation"],
    citation: "Seattle U campus intake training reference",
    actionName: "Human triage",
    explanation: ["Unclassified campus reports stay with an operator for review"]
  }
};

function rulesForState(state: RuntimeState) {
  if (state.resources.some(resource => resource.type === "uwpd_patrol")) return { ...rules, ...uwRules } as Record<IncidentType, PlaybookRule>;
  if (state.resources.some(resource => resource.type === "seattleu_public_safety_patrol")) return { ...rules, ...seattleuRules } as Record<IncidentType, PlaybookRule>;
  return rules;
}

function quantitySummary(resources: Array<[string, number]>) {
  if (!resources.length) return "No deployable resources until classification is resolved";
  return resources.map(([type, quantity]) => `${quantity} ${type.replaceAll("_", " ")}`).join(", ");
}

function triggerFactsFor(incident: Incident, rule: PlaybookRule, requested: Array<[string, number]>, resources: RuntimeActionCard["resources"]) {
  const facts = [
    `${incident.type} selected ${rule.citation}`,
    `Fixed rule used: ${rule.actionName} requests ${quantitySummary(requested)}`
  ];
  if (incident.type === "EARTHQUAKE") {
    facts.push(
      incident.confidence >= 80
        ? "Corroboration threshold met: earthquake confidence is at least 80%, so USAR quantity is 2"
        : "Corroboration threshold not met: earthquake confidence is below 80%, so USAR quantity stays at 1"
    );
  }
  if (!resources.length) {
    facts.push("Inventory check deferred because no resources can be reserved before classification");
    return facts;
  }
  const shortages = resources.filter(resource => !resource.feasible).map(resource => resource.type.replaceAll("_", " "));
  facts.push(
    shortages.length
      ? `Inventory check found shortage: ${shortages.join(", ")}`
      : `Inventory check passed for ${resources.length} requested resource type${resources.length === 1 ? "" : "s"}`
  );
  return facts;
}

function availableUnits(resource: RuntimeState["resources"][number] | undefined) {
  return resource ? Math.max(0, resource.available) : 0;
}

export function buildActionCard(state: RuntimeState, incident: Incident) {
  const rule = rulesForState(state)[incident.type];
  const previous = state.actionCards.find(c => c.incidentId === incident.id);
  // Approved cards already reserved inventory; recomputing quantities would drift from what was reserved.
  if (previous?.approvalStatus === "APPROVED") return previous;

  const requested = rule.resources(incident);
  const resources = requested.map(([type, quantity]) => {
    const inventory = state.resources.find(r => r.type === type);
    const available = availableUnits(inventory);
    return { type, quantity, available, feasible: available >= quantity };
  });
  const card: RuntimeActionCard = {
    incidentId: incident.id,
    resources,
    missingInformation: rule.missing,
    citations: [rule.citation, "Resource Catalog RC-04"],
    explanation: rule.explanation,
    triggerFacts: triggerFactsFor(incident, rule, requested, resources),
    approvalStatus: previous?.approvalStatus ?? "DRAFT",
    approvedBy: previous?.approvedBy
  };
  state.actionCards = state.actionCards.filter(c => c.incidentId !== incident.id).concat(card);
  return card;
}

export function approveAction(state: RuntimeState, incidentId: string, actor: string) {
  const card = state.actionCards.find(c => c.incidentId === incidentId);
  const incident = state.incidents.find(i => i.id === incidentId);
  if (!card || !incident) throw new Error("Incident or action card not found");
  if (incident.status === "RESOLVED") throw new Error("Incident is resolved — reopen it before approving actions");
  if (card.approvalStatus === "APPROVED") return card;
  if (card.resources.some(r => !r.feasible)) {
    throw new Error("Action cannot be approved while resources are unavailable");
  }
  const liveResources = card.resources.map(request => {
    const resource = state.resources.find(r => r.type === request.type);
    const available = availableUnits(resource);
    return { request, resource, available };
  });
  const shortage = liveResources.filter(item => !item.resource || item.available < item.request.quantity);
  if (shortage.length) {
    card.resources = card.resources.map(request => {
      const live = liveResources.find(item => item.request.type === request.type);
      const available = live?.available ?? 0;
      return { ...request, available, feasible: available >= request.quantity };
    });
    throw new Error("Action cannot be approved while resources are unavailable");
  }

  liveResources.forEach(({ request, resource }) => {
    resource!.available = Math.max(0, resource!.available - request.quantity);
  });
  card.approvalStatus = "APPROVED";
  card.approvedBy = actor;
  incident.status = "CONFIRMED";
  audit(state, incidentId, "ACTION_APPROVED", `Resources reserved by ${actor}`, actor);
  return card;
}

export function resolveFusionReview(state: RuntimeState, reportId: string, accept: boolean, actor: string) {
  const report = state.reports.find(r => r.id === reportId);
  if (!report || report.fusionDecision !== "REVIEW_REQUIRED") {
    throw new Error("Pending fusion review not found");
  }
  const current = state.incidents.find(i => i.id === report.incidentId);
  if (!current) throw new Error("Incident not found");

  if (accept) {
    report.fusionDecision = "ATTACHED";
    report.status = "corroborated";
    audit(state, current.id, "FUSION_APPROVED", `${report.id} link approved`, actor);
    return current;
  }

  current.reportIds = current.reportIds.filter(id => id !== report.id);
  reconcileIncident(current, state);
  buildActionCard(state, current);

  const id = allocateIncidentId(state);
  report.incidentId = id;
  report.fusionDecision = "CREATED";
  const created: Incident = {
    id,
    title: titles[report.type],
    type: report.type,
    priority: priorities[report.type],
    location: report.location,
    uncertainty: 25000,
    lat: report.lat,
    lon: report.lon,
    confidence: 53,
    victimRange: report.victims,
    reportIds: [report.id],
    status: "PROVISIONAL",
    color: colors[report.type]
  };
  state.incidents.push(created);
  buildActionCard(state, created);
  audit(state, id, "FUSION_REJECTED", `${report.id} split from ${current.id}`, actor);
  return created;
}

export function mergeIncidents(state: RuntimeState, targetId: string, sourceId: string, actor: string) {
  if (targetId === sourceId) throw new Error("Cannot merge an incident into itself");
  const target = state.incidents.find(i => i.id === targetId);
  const source = state.incidents.find(i => i.id === sourceId);
  if (!target || !source) throw new Error("Incident not found");
  if (target.status === "RESOLVED" || source.status === "RESOLVED") {
    throw new Error("Resolved incidents cannot be merged — reopen first");
  }
  if (target.type !== source.type) throw new Error("Incompatible hazard types cannot be merged");

  source.reportIds.forEach(id => {
    const report = state.reports.find(r => r.id === id);
    if (report) report.incidentId = target.id;
  });
  target.reportIds = [...new Set([...target.reportIds, ...source.reportIds])];
  state.incidents = state.incidents.filter(i => i.id !== source.id);
  state.actionCards = state.actionCards.filter(c => c.incidentId !== source.id);
  reconcileIncident(target, state);
  buildActionCard(state, target);
  audit(state, target.id, "INCIDENTS_MERGED", `${source.id} merged by ${actor}`, actor);
  return target;
}

export function splitIncident(state: RuntimeState, incidentId: string, reportIds: string[], actor: string) {
  const source = state.incidents.find(i => i.id === incidentId);
  if (!source) throw new Error("Incident not found");
  if (source.status === "RESOLVED") throw new Error("Resolved incidents cannot be split — reopen first");
  if (!reportIds.length || reportIds.length >= source.reportIds.length) {
    throw new Error("Select some, but not all, evidence to split");
  }
  if (reportIds.some(id => !source.reportIds.includes(id))) {
    throw new Error("Evidence does not belong to incident");
  }

  const id = allocateIncidentId(state);
  const evidence = state.reports.filter(r => reportIds.includes(r.id));
  evidence.forEach(r => (r.incidentId = id));
  source.reportIds = source.reportIds.filter(rid => !reportIds.includes(rid));

  const first = evidence[0];
  const created: Incident = {
    ...source,
    id,
    location: first.location,
    lat: first.lat,
    lon: first.lon,
    reportIds: [...reportIds],
    status: "PROVISIONAL",
    confidence: 48
  };
  state.incidents.push(created);
  reconcileIncident(source, state);
  reconcileIncident(created, state);
  buildActionCard(state, source);
  buildActionCard(state, created);
  audit(state, id, "INCIDENT_SPLIT", `${reportIds.length} reports split from ${source.id}`, actor);
  return created;
}

export function resolveIncident(state: RuntimeState, incidentId: string, actor: string) {
  const incident = state.incidents.find(i => i.id === incidentId);
  if (!incident) throw new Error("Incident not found");
  if (incident.status === "RESOLVED") return incident;

  const card = state.actionCards.find(c => c.incidentId === incidentId);
  let released = false;
  if (card?.approvalStatus === "APPROVED" && !card.resourcesReleased) {
    card.resources.forEach(request => {
      const resource = state.resources.find(r => r.type === request.type);
      if (resource) resource.available = Math.min(resource.total, resource.available + request.quantity);
    });
    card.resourcesReleased = true;
    released = true;
  }

  incident.status = "RESOLVED";
  incident.resolvedAt = new Date().toISOString();
  incident.resolvedBy = actor;
  audit(state, incidentId, "INCIDENT_RESOLVED", `Resolved by ${actor}${released ? " · resources released to inventory" : ""}`, actor);
  return incident;
}

export function reopenIncident(state: RuntimeState, incidentId: string, actor: string) {
  const incident = state.incidents.find(i => i.id === incidentId);
  if (!incident) throw new Error("Incident not found");
  if (incident.status !== "RESOLVED") return incident;

  incident.status = "CONFIRMED";
  incident.resolvedAt = undefined;
  incident.resolvedBy = undefined;
  audit(state, incidentId, "INCIDENT_REOPENED", `Reopened by ${actor} — re-approve the action card to reserve resources`, actor);
  return incident;
}

const priorityLevels: Incident["priority"][] = ["CRITICAL", "HIGH", "MEDIUM"];

export function setIncidentPriority(state: RuntimeState, incidentId: string, priority: Incident["priority"], actor: string) {
  const incident = state.incidents.find(i => i.id === incidentId);
  if (!incident) throw new Error("Incident not found");
  if (incident.status === "RESOLVED") throw new Error("Resolved incidents cannot be reprioritized — reopen first");
  if (!priorityLevels.includes(priority)) throw new Error("Unknown priority level");
  if (incident.priority === priority) return incident;

  const previous = incident.priority;
  incident.priority = priority;
  audit(state, incidentId, "PRIORITY_CHANGED", `${previous} to ${priority} by ${actor}`, actor);
  return incident;
}
