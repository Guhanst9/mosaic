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

interface IncidentMapProps {
  reports: Report[];
  incidents: Incident[];
  selectedId: string;
  highlightedReportId: string;
  highlightedSubmission?: IntakeSubmission;
  layers: MapLayers;
  onSelectIncident: (id: string) => void;
  onSelectReport: (report: Report) => void;
}

const TILE_URL = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function incidentIcon(incident: Incident, selected: boolean, showLabel: boolean) {
  const label = showLabel
    ? `<span class="pin-label">${escapeHtml(incident.id)}<small>${incident.confidence}% · ${incident.reportIds.length} SOURCES</small></span>`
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
  onSelectIncident,
  onSelectReport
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

    if (layers.reports || highlightedReportId) {
      for (const report of reports) {
        const highlighted = report.id === highlightedReportId;
        if (!layers.reports && !highlighted) continue;
        const dot = L.circleMarker([report.lat, report.lon], {
          radius: highlighted ? 8 : 4,
          color: highlighted ? "#2b5fc4" : "#98a2b8",
          weight: highlighted ? 3 : 1,
          fillColor: highlighted ? "#ffffff" : "#e9edf5",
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
        color: "#cf4c2c",
        weight: 3,
        fillColor: "#ffffff",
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
        { color: "#2b5fc4", weight: 2, dashArray: "6 6", opacity: 0.8 }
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
      const marker = L.marker([incident.lat, incident.lon], {
        icon: incidentIcon(incident, incident.id === selectedId, layers.labels || incident.id === selectedId),
        keyboard: true,
        alt: `Incident ${incident.id}: ${incident.title}`
      });
      marker.on("click", () => onSelectIncident(incident.id));
      overlay.addLayer(marker);
    }
  }, [reports, incidents, selectedId, highlightedReportId, highlightedSubmission, layers, onSelectIncident, onSelectReport]);

  // Fly to an incident when the selection changes (queue click, search hit, feed jump).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId || flownRef.current === selectedId) return;
    const incident = incidents.find(i => i.id === selectedId);
    if (!incident) return;
    flownRef.current = selectedId;
    map.flyTo([incident.lat, incident.lon], Math.max(map.getZoom(), 6), { duration: 0.8 });
  }, [selectedId, incidents]);

  // A proposed fusion match needs both points in view, not just the incident.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightedReportId || !selectedId) return;
    const report = reports.find(item => item.id === highlightedReportId);
    const incident = incidents.find(item => item.id === selectedId);
    if (!report || !incident) return;
    map.flyToBounds(
      L.latLngBounds([[report.lat, report.lon], [incident.lat, incident.lon]]),
      { padding: [70, 70], maxZoom: 11, duration: 0.65 }
    );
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
    map.flyTo([highlightedSubmission.lat!, highlightedSubmission.lon!], Math.max(map.getZoom(), 10), { duration: 0.65 });
  }, [highlightedSubmission]);

  return <div ref={containerRef} className="incident-map" role="application" aria-label="Incident map" />;
}
