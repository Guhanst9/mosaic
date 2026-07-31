"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import type { IntakeSubmission, WorkspaceConfig } from "@/lib/server-types";
import type { Incident, Report } from "@/lib/types";
import { facilitiesForWorkspace, isCampusWorkspace, SEATTLEU_WORKSPACE_ID, type FacilityRecord } from "@/lib/workspaces";

export interface MapLayers {
  reports: boolean;
  labels: boolean;
  radius: boolean;
  facilities?: boolean;
  entrances?: boolean;
}

type RespondStatus = "ready" | "shortage" | "approved" | "empty";

interface IncidentMapProps {
  reports: Report[];
  incidents: Incident[];
  selectedId: string;
  highlightedReportId: string;
  highlightedSubmission?: IntakeSubmission;
  layers: MapLayers;
  respondStatus?: RespondStatus;
  onSelectIncident: (id: string) => void;
  onSelectReport: (report: Report) => void;
  onRespond: (id: string) => void;
  focusedFacilityId?: string;
  onSelectFacility?: (facilityId: string) => void;
  workspace?: WorkspaceConfig;
}

const TILE_URL = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
const SEATTLEU_TILE_URL = "https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function cssToken(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

type MappableFacility = FacilityRecord & {
  footprint?:
    | { type: "Polygon"; coordinates: [number, number][][] }
    | { type: "MultiPolygon"; coordinates: [number, number][][][] };
  category?: "academic" | "residential" | "recreation" | "administrative";
  campusArea?: "first-hill" | "cornish-main" | "seattle-center";
};

function titleCase(value: string) {
  return value
    .split("-")
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function facilityBounds(workspaceId: string) {
  const bounds = L.latLngBounds([]);
  for (const facility of facilitiesForWorkspace(workspaceId) as MappableFacility[]) {
    if (!facility.footprint) continue;
    const geometry = L.geoJSON(facility.footprint as Parameters<typeof L.geoJSON>[0]);
    const geometryBounds = geometry.getBounds();
    if (geometryBounds.isValid()) bounds.extend(geometryBounds);
  }
  return bounds;
}

function focusCampus(map: L.Map, workspace: WorkspaceConfig, animate: boolean) {
  if (workspace.id !== SEATTLEU_WORKSPACE_ID) {
    map.flyTo(workspace.map.center, workspace.map.zoom, { duration: animate ? 0.65 : 0 });
    return;
  }

  const bounds = facilityBounds(workspace.id);
  if (!bounds.isValid()) {
    map.flyTo(workspace.map.center, workspace.map.zoom, { duration: animate ? 0.65 : 0 });
    return;
  }

  const options: L.FitBoundsOptions = {
    paddingTopLeft: [48, 72],
    paddingBottomRight: [48, 48],
    maxZoom: 16,
    animate
  };
  if (animate) map.flyToBounds(bounds, { ...options, duration: 0.65 });
  else map.fitBounds(bounds, options);
}

function facilityPopup(facility: MappableFacility) {
  const category = titleCase(facility.category || "campus building");
  const campusArea = titleCase(facility.campusArea || "first-hill");
  return `
    <article class="seattleu-building-card">
      <header>
        <b>${escapeHtml(facility.code)}</b>
        <span>${escapeHtml(campusArea)}</span>
      </header>
      <strong>${escapeHtml(facility.name)}</strong>
      <small>${escapeHtml(category)}</small>
    </article>
  `;
}

function incidentIcon(incident: Incident, selected: boolean, showLabel: boolean, respondStatus?: RespondStatus, campus = false) {
  // The respond button rides inside the same label element as the id/confidence
  // text so it stacks below them in normal flow instead of needing hand-tuned offsets.
  const respondButton = selected
    ? `<button type="button" class="marker-respond-btn ${respondStatus ?? "empty"}">Respond</button>`
    : "";
  const label = showLabel
    ? `<span class="pin-label">${escapeHtml(incident.id)}<small>${incident.confidence}% · ${incident.reportIds.length} SOURCES</small>${respondButton}</span>`
    : "";
  return L.divIcon({
    className: campus ? "incident-marker campus-incident" : "incident-marker",
    html: `<span class="pin-shape ${selected ? "selected" : ""} ${incident.status.toLowerCase()}" style="--pin:${incident.color}"><b>${incident.reportIds.length}</b></span>${label}`,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
}

function facilityStyle(selected: boolean, hovered = false): L.PathOptions {
  return {
    pane: "facilityBuildings",
    color: selected ? "#006d7c" : "#780000",
    weight: selected ? 2.25 : hovered ? 1.5 : 0.75,
    opacity: 1,
    fillColor: selected ? "#00a6c4" : hovered ? "#fab82f" : "#aa0000",
    fillOpacity: 1
  };
}

type FacilityPathEntry = {
  paths: L.Path[];
  selected: boolean;
};

type IncidentMarkerEntry = {
  marker: L.Marker;
  iconKey: string;
};

function facilityIcon(name: string, code: string, selected: boolean) {
  return L.divIcon({
    className: "facility-marker",
    html: `<span class="${selected ? "selected" : ""}"><b>${escapeHtml(code)}</b><em>${escapeHtml(name)}</em></span>`,
    iconSize: [190, 30],
    iconAnchor: [18, 30]
  });
}

function entranceIcon(type: string) {
  return L.divIcon({
    className: "entrance-marker",
    html: `<span title="${escapeHtml(type)} entrance"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7]
  });
}

export default function IncidentMap({
  reports,
  incidents,
  selectedId,
  highlightedReportId,
  highlightedSubmission,
  layers,
  respondStatus,
  onSelectIncident,
  onSelectReport,
  onRespond,
  focusedFacilityId,
  onSelectFacility,
  workspace
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const reportLayerRef = useRef<L.LayerGroup | null>(null);
  const facilityLayerRef = useRef<L.LayerGroup | null>(null);
  const entranceLayerRef = useRef<L.LayerGroup | null>(null);
  const relationshipLayerRef = useRef<L.LayerGroup | null>(null);
  const radiusLayerRef = useRef<L.LayerGroup | null>(null);
  const incidentLayerRef = useRef<L.LayerGroup | null>(null);
  const facilityPathsRef = useRef(new Map<string, FacilityPathEntry>());
  const incidentMarkersRef = useRef(new Map<string, IncidentMarkerEntry>());
  const directFacilitySelectionRef = useRef("");
  const flownRef = useRef("");
  const selectIncidentRef = useRef(onSelectIncident);
  const selectReportRef = useRef(onSelectReport);
  const respondRef = useRef(onRespond);
  const selectFacilityRef = useRef(onSelectFacility);

  useEffect(() => {
    selectIncidentRef.current = onSelectIncident;
    selectReportRef.current = onSelectReport;
    respondRef.current = onRespond;
    selectFacilityRef.current = onSelectFacility;
  }, [onSelectIncident, onSelectReport, onRespond, onSelectFacility]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: workspace?.map.center ?? [30, -40],
      zoom: workspace?.map.zoom ?? 3,
      minZoom: workspace?.map.minZoom ?? 2,
      worldCopyJump: true,
      zoomControl: false
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    const seattleuMap = workspace?.id === SEATTLEU_WORKSPACE_ID;
    L.tileLayer(seattleuMap ? SEATTLEU_TILE_URL : TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      className: seattleuMap ? "seattleu-map-tile" : "",
      keepBuffer: seattleuMap ? 4 : 2,
      opacity: seattleuMap ? 0.92 : 1,
      subdomains: "abcd",
      maxZoom: 19
    }).addTo(map);
    const facilityPane = map.createPane("facilityBuildings");
    facilityPane.style.zIndex = "330";
    facilityPane.style.pointerEvents = "auto";
    facilityLayerRef.current = L.layerGroup().addTo(map);
    radiusLayerRef.current = L.layerGroup().addTo(map);
    relationshipLayerRef.current = L.layerGroup().addTo(map);
    reportLayerRef.current = L.layerGroup().addTo(map);
    entranceLayerRef.current = L.layerGroup().addTo(map);
    incidentLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      reportLayerRef.current = null;
      facilityLayerRef.current = null;
      entranceLayerRef.current = null;
      relationshipLayerRef.current = null;
      radiusLayerRef.current = null;
      incidentLayerRef.current = null;
      facilityPathsRef.current.clear();
      incidentMarkersRef.current.clear();
    };
  }, [workspace?.id, workspace?.map.center, workspace?.map.minZoom, workspace?.map.zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || workspace?.id !== SEATTLEU_WORKSPACE_ID) return;
    focusCampus(map, workspace, false);
  }, [workspace]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !workspace?.directoryEnabled) return;
    const Control = L.Control.extend({
      options: { position: "topright" },
      onAdd: () => {
        const button = L.DomUtil.create("button", "return-campus-control");
        button.type = "button";
        button.textContent = "Return to campus";
        L.DomEvent.disableClickPropagation(button);
        L.DomEvent.on(button, "click", () => focusCampus(map, workspace, !prefersReducedMotion()));
        return button;
      }
    });
    const control = new Control();
    control.addTo(map);
    return () => { control.remove(); };
  }, [workspace]);

  const selectedIncident = incidents.find(item => item.id === selectedId);
  const selectedFacilityId = focusedFacilityId || selectedIncident?.locationDetails?.facilityId || "";
  const facilityVisibilityKey = layers.facilities ? "all" : selectedFacilityId;
  const facilityRenderKey = workspace?.id === SEATTLEU_WORKSPACE_ID
    ? facilityVisibilityKey
    : `${facilityVisibilityKey}:${selectedFacilityId}`;
  const reportRenderKey = [
    layers.reports ? "all" : "highlighted",
    highlightedReportId,
    highlightedSubmission?.id || "",
    ...reports
      .filter(report => layers.reports || report.id === highlightedReportId)
      .map(report => `${report.id}:${report.lat}:${report.lon}:${report.translated}`)
  ].join("|");
  const radiusRenderKey = layers.radius
    ? incidents.map(incident => `${incident.id}:${incident.lat}:${incident.lon}:${incident.uncertainty}:${incident.color}`).join("|")
    : "off";
  const relationshipRenderKey = `${highlightedReportId}:${selectedId}:${reports.find(item => item.id === highlightedReportId)?.lat || ""}:${reports.find(item => item.id === highlightedReportId)?.lon || ""}:${selectedIncident?.lat || ""}:${selectedIncident?.lon || ""}`;

  useEffect(() => {
    const layer = reportLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const accent = cssToken("--accent", "#2b5fc4");
    const hazard = cssToken("--hazard", "#cf4c2c");
    const reportMuted = cssToken("--ink-faint", "#8792a3");
    const reportFill = cssToken("--bg-hover", "#e9edf2");
    const panel = cssToken("--bg-panel", "#ffffff");

    if (layers.reports || highlightedReportId) {
      for (const report of reports) {
        const highlighted = report.id === highlightedReportId;
        if (!layers.reports && !highlighted) continue;
        const dot = L.circleMarker([report.lat, report.lon], {
          radius: highlighted ? 8 : 4,
          color: highlighted ? accent : reportMuted,
          weight: highlighted ? 3 : 1,
          fillColor: highlighted ? panel : reportFill,
          fillOpacity: highlighted ? 1 : 0.85
        });
        dot.bindTooltip(`${escapeHtml(report.id)} · ${escapeHtml(report.translated)}`, { direction: "top", opacity: 0.92 });
        dot.on("click", () => selectReportRef.current(report));
        layer.addLayer(dot);
      }
    }

    if (
      highlightedSubmission &&
      Number.isFinite(highlightedSubmission.lat) &&
      Number.isFinite(highlightedSubmission.lon)
    ) {
      const marker = L.circleMarker([highlightedSubmission.lat!, highlightedSubmission.lon!], {
        radius: 9,
        color: hazard,
        weight: 3,
        fillColor: panel,
        fillOpacity: 1
      });
      marker.bindTooltip(
        `${escapeHtml(highlightedSubmission.id)} · ${escapeHtml(highlightedSubmission.extraction?.summary || highlightedSubmission.rawText || "Needs review")}`,
        { direction: "top", opacity: 0.92 }
      );
      layer.addLayer(marker);
    }
  }, [reportRenderKey]);

  useEffect(() => {
    const layer = facilityLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    facilityPathsRef.current.clear();
    if (!workspace?.directoryEnabled) return;
    const facilities = facilitiesForWorkspace(workspace.id) as MappableFacility[];

    if (workspace.id === SEATTLEU_WORKSPACE_ID) {
      for (const facility of facilities) {
        if (!facility.footprint || (!layers.facilities && facility.id !== selectedFacilityId)) continue;
        const entry: FacilityPathEntry = { paths: [], selected: facility.id === focusedFacilityId };
        const footprint = L.geoJSON(facility.footprint as Parameters<typeof L.geoJSON>[0], {
          pane: "facilityBuildings",
          style: { ...facilityStyle(entry.selected), className: `seattleu-building-footprint${entry.selected ? " is-selected" : ""}` },
          onEachFeature: (_feature, path) => {
            const buildingPath = path as L.Path;
            entry.paths.push(buildingPath);
            buildingPath.bindPopup(facilityPopup(facility), {
              className: "seattleu-facility-popup",
              closeButton: true,
              maxWidth: 260,
              autoPan: false
            });
            buildingPath.on("mouseover", () => buildingPath.setStyle(facilityStyle(entry.selected, true)));
            buildingPath.on("mouseout", () => buildingPath.setStyle(facilityStyle(entry.selected)));
            buildingPath.on("click", () => {
              directFacilitySelectionRef.current = facility.id;
              selectFacilityRef.current?.(facility.id);
              window.setTimeout(() => {
                if (directFacilitySelectionRef.current === facility.id) directFacilitySelectionRef.current = "";
              }, 0);
            });
            buildingPath.on("add", () => {
              const element = buildingPath.getElement();
              if (!element) return;
              if (entry.selected) buildingPath.bringToFront();
              element.setAttribute("tabindex", "0");
              element.setAttribute("role", "button");
              element.setAttribute("aria-label", `${facility.name}, ${titleCase(facility.category || "campus building")}`);
              element.addEventListener("keydown", event => {
                const keyEvent = event as KeyboardEvent;
                if (keyEvent.key !== "Enter" && keyEvent.key !== " ") return;
                event.preventDefault();
                buildingPath.openPopup();
                directFacilitySelectionRef.current = facility.id;
                selectFacilityRef.current?.(facility.id);
                window.setTimeout(() => {
                  if (directFacilitySelectionRef.current === facility.id) directFacilitySelectionRef.current = "";
                }, 0);
              });
            });
          }
        });
        facilityPathsRef.current.set(facility.id, entry);
        layer.addLayer(footprint);
      }
      return;
    }

    for (const facility of facilities) {
      if (!layers.facilities && facility.id !== selectedFacilityId) continue;
      layer.addLayer(L.marker([facility.lat, facility.lon], {
        icon: facilityIcon(facility.name, facility.code, facility.id === selectedFacilityId),
        interactive: false
      }));
    }
  }, [workspace?.id, workspace?.directoryEnabled, layers.facilities, facilityRenderKey]);

  useEffect(() => {
    if (workspace?.id !== SEATTLEU_WORKSPACE_ID) return;
    for (const [facilityId, entry] of facilityPathsRef.current) {
      const selected = facilityId === focusedFacilityId;
      if (entry.selected === selected) continue;
      entry.selected = selected;
      for (const path of entry.paths) {
        path.setStyle(facilityStyle(selected));
        path.getElement()?.classList.toggle("is-selected", selected);
        if (selected) path.bringToFront();
      }
    }
  }, [focusedFacilityId, workspace?.id, facilityVisibilityKey]);

  useEffect(() => {
    const layer = entranceLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!workspace?.directoryEnabled || (!layers.entrances && !selectedFacilityId)) return;
    for (const facility of facilitiesForWorkspace(workspace.id)) {
      if (!layers.entrances && facility.id !== selectedFacilityId) continue;
      for (const entrance of facility.entrances) {
        const marker = L.marker([entrance.lat, entrance.lon], {
          icon: entranceIcon(entrance.type),
          keyboard: false,
          interactive: false
        });
        marker.bindTooltip(`${facility.name} · ${entrance.name}<br>${entrance.road}`, { direction: "top", opacity: 0.92 });
        layer.addLayer(marker);
      }
    }
  }, [workspace?.id, workspace?.directoryEnabled, layers.entrances, selectedFacilityId]);

  useEffect(() => {
    const layer = relationshipLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const highlightedReport = reports.find(item => item.id === highlightedReportId);
    if (!highlightedReport || !selectedIncident) return;
    layer.addLayer(L.polyline(
      [[highlightedReport.lat, highlightedReport.lon], [selectedIncident.lat, selectedIncident.lon]],
      { color: cssToken("--accent", "#2b5fc4"), weight: 2, dashArray: "6 6", opacity: 0.8 }
    ));
  }, [relationshipRenderKey]);

  useEffect(() => {
    const layer = radiusLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!layers.radius) return;
    for (const incident of incidents) {
      layer.addLayer(L.circle([incident.lat, incident.lon], {
        radius: incident.uncertainty,
        color: incident.color,
        weight: 1,
        dashArray: "4 5",
        opacity: 0.5,
        fillColor: incident.color,
        fillOpacity: 0.06
      }));
    }
  }, [radiusRenderKey]);

  useEffect(() => {
    const layer = incidentLayerRef.current;
    if (!layer) return;
    const activeIds = new Set(incidents.map(incident => incident.id));
    for (const [incidentId, entry] of incidentMarkersRef.current) {
      if (activeIds.has(incidentId)) continue;
      layer.removeLayer(entry.marker);
      incidentMarkersRef.current.delete(incidentId);
    }

    for (const incident of incidents) {
      const isSelected = incident.id === selectedId;
      const iconKey = [
        incident.id,
        incident.status,
        incident.color,
        incident.confidence,
        incident.reportIds.length,
        isSelected ? "selected" : "resting",
        layers.labels || isSelected ? "label" : "pin",
        isSelected ? respondStatus || "empty" : ""
      ].join(":");
      let entry = incidentMarkersRef.current.get(incident.id);

      if (!entry) {
        const marker = L.marker([incident.lat, incident.lon], {
          icon: incidentIcon(incident, isSelected, layers.labels || isSelected, isSelected ? respondStatus : undefined, isCampusWorkspace(workspace?.id)),
          keyboard: true,
          alt: `Incident ${incident.id}: ${incident.title}`,
          zIndexOffset: isSelected ? 1000 : 0
        });
        marker.on("click", event => {
          const target = (event.originalEvent as MouseEvent | undefined)?.target as Element | null;
          if (target?.closest(".marker-respond-btn")) return;
          selectIncidentRef.current(incident.id);
        });
        layer.addLayer(marker);
        entry = { marker, iconKey };
        incidentMarkersRef.current.set(incident.id, entry);
      } else {
        const latLng = entry.marker.getLatLng();
        if (latLng.lat !== incident.lat || latLng.lng !== incident.lon) entry.marker.setLatLng([incident.lat, incident.lon]);
        if (entry.iconKey !== iconKey) {
          entry.marker.setIcon(incidentIcon(incident, isSelected, layers.labels || isSelected, isSelected ? respondStatus : undefined, isCampusWorkspace(workspace?.id)));
          entry.iconKey = iconKey;
        }
        entry.marker.setZIndexOffset(isSelected ? 1000 : 0);
      }

      if (isSelected) {
        const button = entry.marker.getElement()?.querySelector<HTMLButtonElement>(".marker-respond-btn");
        if (button && button.dataset.bound !== "true") {
          button.dataset.bound = "true";
          L.DomEvent.disableClickPropagation(button);
          L.DomEvent.on(button, "click", () => respondRef.current(incident.id));
        }
      }
    }
  }, [incidents, selectedId, layers.labels, respondStatus, workspace?.id]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || workspace?.id !== SEATTLEU_WORKSPACE_ID || !focusedFacilityId) return;
    if (directFacilitySelectionRef.current === focusedFacilityId) {
      directFacilitySelectionRef.current = "";
      return;
    }
    const facility = (facilitiesForWorkspace(workspace.id) as MappableFacility[]).find(item => item.id === focusedFacilityId);
    if (!facility?.footprint) return;
    const bounds = L.geoJSON(facility.footprint as Parameters<typeof L.geoJSON>[0]).getBounds();
    if (!bounds.isValid()) return;
    const openPopup = () => facilityPathsRef.current.get(focusedFacilityId)?.paths[0]?.openPopup();
    const options: L.FitBoundsOptions = { padding: [72, 72], maxZoom: 18 };
    if (prefersReducedMotion()) {
      map.fitBounds(bounds, options);
      openPopup();
      return;
    }
    map.once("moveend", openPopup);
    map.flyToBounds(bounds, { ...options, duration: 0.5 });
    return () => { map.off("moveend", openPopup); };
  }, [focusedFacilityId, workspace?.id]);

  // Fly to an incident when the selection changes (queue click, search hit, feed jump).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId || flownRef.current === selectedId) return;
    const incident = incidents.find(i => i.id === selectedId);
    if (!incident) return;
    flownRef.current = selectedId;
    const zoom = Math.max(map.getZoom(), isCampusWorkspace(workspace?.id) ? 17 : 6);
    if (prefersReducedMotion()) map.setView([incident.lat, incident.lon], zoom);
    else map.flyTo([incident.lat, incident.lon], zoom, { duration: 0.8 });
  }, [selectedId, incidents, workspace?.id]);

  // A proposed fusion match needs both points in view, not just the incident.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightedReportId || !selectedId) return;
    const report = reports.find(item => item.id === highlightedReportId);
    const incident = incidents.find(item => item.id === selectedId);
    if (!report || !incident) return;
    const bounds = L.latLngBounds([[report.lat, report.lon], [incident.lat, incident.lon]]);
    const options = { padding: [70, 70] as [number, number], maxZoom: isCampusWorkspace(workspace?.id) ? 17 : 11 };
    if (prefersReducedMotion()) map.fitBounds(bounds, options);
    else map.flyToBounds(bounds, { ...options, duration: 0.65 });
  }, [highlightedReportId, selectedId, reports, incidents, workspace?.id]);

  // Raw submissions that need review may not have an incident yet; pan to the
  // submission point so operators see the location before editing fields.
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !highlightedSubmission ||
      !Number.isFinite(highlightedSubmission.lat) ||
      !Number.isFinite(highlightedSubmission.lon)
    ) return;
    const center: [number, number] = [highlightedSubmission.lat!, highlightedSubmission.lon!];
    const zoom = Math.max(map.getZoom(), 10);
    if (prefersReducedMotion()) map.setView(center, zoom);
    else map.flyTo(center, zoom, { duration: 0.65 });
  }, [highlightedSubmission]);

  return <div ref={containerRef} className="incident-map" role="application" aria-label="Incident map" />;
}
