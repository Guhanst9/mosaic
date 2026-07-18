"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import type { IntakeSubmission } from "@/lib/server-types";
import type { Incident, Report } from "@/lib/types";

export interface MapLayers {
  reports: boolean;
  labels: boolean;
  radius: boolean;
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
}

const TILE_URL = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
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

function incidentIcon(incident: Incident, selected: boolean, showLabel: boolean, respondStatus?: RespondStatus) {
  // The respond button rides inside the same label element as the id/confidence
  // text so it stacks below them in normal flow instead of needing hand-tuned offsets.
  const respondButton = selected
    ? `<button type="button" class="marker-respond-btn ${respondStatus ?? "empty"}">Respond</button>`
    : "";
  const label = showLabel
    ? `<span class="pin-label">${escapeHtml(incident.id)}<small>${incident.confidence}% · ${incident.reportIds.length} SOURCES</small>${respondButton}</span>`
    : "";
  return L.divIcon({
    className: "incident-marker",
    html: `<span class="pin-shape ${selected ? "selected" : ""} ${incident.status.toLowerCase()}" style="--pin:${incident.color}"><b>${incident.reportIds.length}</b></span>${label}`,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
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
  onRespond
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const flownRef = useRef("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [30, -40],
      zoom: 3,
      minZoom: 2,
      worldCopyJump: true,
      zoomControl: false
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, subdomains: "abcd", maxZoom: 19 }).addTo(map);
    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  // Rebuild markers whenever data or layer visibility changes; volumes stay well
  // under a few hundred markers, so a full rebuild is simpler than diffing.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.clearLayers();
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
        dot.bindTooltip(`${report.id} · ${report.translated}`, { direction: "top", opacity: 0.92 });
        dot.on("click", () => onSelectReport(report));
        overlay.addLayer(dot);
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
        `${highlightedSubmission.id} · ${highlightedSubmission.extraction?.summary || highlightedSubmission.rawText || "Needs review"}`,
        { direction: "top", opacity: 0.92 }
      );
      overlay.addLayer(marker);
    }

    const highlightedReport = reports.find(item => item.id === highlightedReportId);
    const highlightedIncident = incidents.find(item => item.id === selectedId);
    if (highlightedReport && highlightedIncident) {
      overlay.addLayer(L.polyline(
        [[highlightedReport.lat, highlightedReport.lon], [highlightedIncident.lat, highlightedIncident.lon]],
        { color: accent, weight: 2, dashArray: "6 6", opacity: 0.8 }
      ));
    }

    for (const incident of incidents) {
      if (layers.radius) {
        overlay.addLayer(
          L.circle([incident.lat, incident.lon], {
            radius: incident.uncertainty,
            color: incident.color,
            weight: 1,
            dashArray: "4 5",
            opacity: 0.5,
            fillColor: incident.color,
            fillOpacity: 0.06
          })
        );
      }
      const isSelected = incident.id === selectedId;
      const marker = L.marker([incident.lat, incident.lon], {
        icon: incidentIcon(incident, isSelected, layers.labels || isSelected, isSelected ? respondStatus : undefined),
        keyboard: true,
        alt: `Incident ${incident.id}: ${incident.title}`
      });
      marker.on("click", () => onSelectIncident(incident.id));
      if (isSelected) {
        // The button lives inside the marker's own DOM node, so disable click
        // propagation on it — otherwise a click bubbles up into the marker's
        // own "click" handler above instead of triggering the respond action.
        marker.on("add", () => {
          const button = marker.getElement()?.querySelector<HTMLButtonElement>(".marker-respond-btn");
          if (!button) return;
          L.DomEvent.disableClickPropagation(button);
          L.DomEvent.on(button, "click", () => onRespond(incident.id));
        });
      }
      overlay.addLayer(marker);
    }
  }, [reports, incidents, selectedId, highlightedReportId, highlightedSubmission, layers, respondStatus, onSelectIncident, onSelectReport, onRespond]);

  // Fly to an incident when the selection changes (queue click, search hit, feed jump).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId || flownRef.current === selectedId) return;
    const incident = incidents.find(i => i.id === selectedId);
    if (!incident) return;
    flownRef.current = selectedId;
    const zoom = Math.max(map.getZoom(), 6);
    if (prefersReducedMotion()) map.setView([incident.lat, incident.lon], zoom);
    else map.flyTo([incident.lat, incident.lon], zoom, { duration: 0.8 });
  }, [selectedId, incidents]);

  // A proposed fusion match needs both points in view, not just the incident.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightedReportId || !selectedId) return;
    const report = reports.find(item => item.id === highlightedReportId);
    const incident = incidents.find(item => item.id === selectedId);
    if (!report || !incident) return;
    const bounds = L.latLngBounds([[report.lat, report.lon], [incident.lat, incident.lon]]);
    const options = { padding: [70, 70] as [number, number], maxZoom: 11 };
    if (prefersReducedMotion()) map.fitBounds(bounds, options);
    else map.flyToBounds(bounds, { ...options, duration: 0.65 });
  }, [highlightedReportId, selectedId, reports, incidents]);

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
