"use client";

import {
  Activity, AlertTriangle, ArrowLeft, BookOpen, Box, Building2, Check, CheckCircle2, ChevronDown,
  ChevronRight, CircleDot, CloudLightning, FileImage, FileText, Flame, GitMerge, GraduationCap, History,
  HelpCircle, Languages, LifeBuoy, LogOut, MapPin, MessageSquareText, Mountain, PanelLeftClose, PanelLeftOpen,
  Plus, Radiation, Radio, RotateCcw, Satellite, Search, Send, ShieldCheck, Split, Timer, Upload, Users, Waves, X
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "framer-motion";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { calculateIncidentFormationSummary, type IncidentFormationSummary } from "@/lib/incident-formation";
import type { AuditEvent, IntakeSubmission, RuntimeActionCard, RuntimeState, WorkspaceConfig } from "@/lib/server-types";
import type { Incident, IncidentType, Report } from "@/lib/types";
import { createBrowserSupabase, hasBrowserSupabase } from "@/lib/supabase-browser";
import { useModalA11y } from "@/lib/use-modal-a11y";
import type { MapLayers } from "./incident-map";
import { ProductTour, type TourStep } from "./product-tour";

const IncidentMap = dynamic(() => import("./incident-map"), {
  ssr: false,
  loading: () => <div className="incident-map map-loading">Loading map…</div>
});

const emptyState: RuntimeState = {
  submissions: [],
  reports: [],
  incidents: [],
  actionCards: [],
  audit: [],
  resources: []
};

const kindIcons: Record<Report["kind"], typeof Radio> = {
  SENSOR: Activity,
  SATELLITE: Satellite,
  ALERT: AlertTriangle,
  FIELD: Radio,
  SMS: FileText,
  "911": FileText,
  VOICE: Radio,
  PHOTO: FileImage
};

// Events pulled in from external feeds (USGS/EONET/NWS) arrive already in English with no
// distinct source text to translate — showing "Original" next to "Normalized" just duplicates it.
const importedFeedKinds = new Set<Report["kind"]>(["SENSOR", "SATELLITE", "ALERT"]);

const typeIcons: Record<IncidentType, typeof Activity> = {
  EARTHQUAKE: Activity,
  WILDFIRE: Flame,
  "SEVERE STORM": CloudLightning,
  FLOOD: Waves,
  VOLCANO: Mountain,
  HAZMAT: Radiation,
  "STRUCTURAL COLLAPSE": Building2,
  "URBAN FIRE": Flame,
  RESCUE: LifeBuoy,
  OTHER: HelpCircle
};

type View = "ops" | "evidence" | "resources" | "playbooks" | "audit";
type Tab = "evidence" | "audit";
type FeedTab = "public" | "review" | "incidents";

const detailTabs: Array<[Tab, string]> = [
  ["evidence", "Evidence timeline"],
  ["audit", "Activity"]
];

const feedTabs: Array<[FeedTab, string]> = [
  ["public", "Public reports"],
  ["review", "Needs review"],
  ["incidents", "Incidents"]
];

const railItems: Array<[View, string, typeof Activity]> = [
  ["ops", "Operations", MapPin],
  ["evidence", "Evidence", FileText],
  ["resources", "Resources", Box],
  ["playbooks", "Playbooks", BookOpen],
  ["audit", "Audit", History]
];

type DashboardTourStep = TourStep & { view: View };

const TOUR_SEEN_KEY = "mosaic-tour-seen";
const RAIL_COLLAPSED_KEY = "mosaic-rail-collapsed";

/**
 * Onboarding walkthrough for new operators. Each step names the dashboard
 * `view` it needs on screen; the dashboard switches into that view before the
 * tour measures the target, so the highlight always lands on a real element
 * even if the operator jumps around mid-tour.
 */
const tourSteps: DashboardTourStep[] = [
  {
    id: "welcome", target: "", view: "ops",
    title: "Welcome to the command center",
    body: "This is a quick walkthrough of how public reports become verified incidents and approved response plans. Press Next to continue, or Esc anytime to exit."
  },
  {
    id: "rail", target: "rail-ops", view: "ops", placement: "right",
    title: "Navigation rail",
    body: "Switch between Operations, Evidence, Resources, Playbooks, and Audit from here. Operations is the live map and incident workspace where most of a shift happens."
  },
  {
    id: "new-report", target: "new-report", view: "ops", placement: "bottom",
    title: "Log a report manually",
    body: "Phone calls and field observations that don't come through the public form can be entered here: text, an optional translation, hazard type, coordinates, and photo or audio evidence."
  },
  {
    id: "map", target: "map", view: "ops", placement: "right",
    title: "The live operational picture",
    body: "Every report and incident appears on the map. Marker color shows whether it is a raw report, developing incident, or confirmed incident. The key is in the bottom-left corner."
  },
  {
    id: "map-search", target: "map-search", view: "ops", placement: "bottom",
    title: "Find anything fast",
    body: "Search incidents, reports, and place names. Picking a result jumps the map straight to that record."
  },
  {
    id: "queue-public", target: "queue-public", view: "ops", placement: "right",
    title: "Public reports queue",
    body: "Every text, photo, and voice submission from the public reporting page lands here first, before MOSAIC has extracted structured facts from it."
  },
  {
    id: "queue-review", target: "queue-review", view: "ops", placement: "right",
    title: "Needs review",
    body: "Reports MOSAIC could not place confidently wait here for an operator decision. Common reasons are a missing location or an ambiguous match. Nothing joins an incident automatically without a clear match."
  },
  {
    id: "queue-incidents", target: "queue-incidents", view: "ops", placement: "right",
    title: "Incidents queue",
    body: "Matched reports are grouped into a single incident. Filter by Active, Resolved, or All, and click any row to open its case file on the right."
  },
  {
    id: "detail-panel", target: "detail-panel", view: "ops", placement: "left",
    title: "The incident case file",
    body: "The evidence timeline, response plan, and audit trail live here with priority and resolve controls. Operators can see the reasoning behind each decision, not just a score."
  },
  {
    id: "rail-evidence", target: "rail-evidence", view: "evidence", placement: "right",
    title: "Evidence ledger",
    body: "Every ingested report across every incident is searchable and filterable by fusion decision. This helps operators audit what the system saw, not only what it decided."
  },
  {
    id: "rail-resources", target: "rail-resources", view: "resources", placement: "right",
    title: "Resources",
    body: "Live inventory of teams and equipment. Action cards check requested quantities against what's actually available before an operator can approve them."
  },
  {
    id: "rail-playbooks", target: "rail-playbooks", view: "playbooks", placement: "right",
    title: "Playbooks",
    body: "These are the authored rules behind every recommendation. Resource quantities come from fixed rules, not model improvisation."
  },
  {
    id: "rail-audit", target: "rail-audit", view: "audit", placement: "right",
    title: "Audit trail",
    body: "A permanent, unfiltered record of every automated fusion event and human decision across all incidents."
  },
  {
    id: "sync", target: "sync-feeds", view: "ops", placement: "top",
    title: "External feeds",
    body: "Pull live USGS, NASA EONET, and NWS data on demand, and toggle whether those external incidents show alongside public reports."
  },
  {
    id: "profile", target: "operator-profile", view: "ops", placement: "right",
    title: "You're signed in",
    body: "Your operator identity is attached to every decision you make, for accountability. Sign out here when your shift ends."
  },
  {
    id: "done", target: "", view: "ops",
    title: "You're ready",
    body: "That covers the workspace. Reopen this tour anytime from the Tutorial button in the header."
  }
];

const timeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false
});

const submissionStatusLabels: Record<IntakeSubmission["status"], string> = {
  RECEIVED: "Received",
  PROCESSING: "Processing",
  NEEDS_REVIEW: "Needs review",
  FUSED: "Added to incident",
  REJECTED: "Rejected",
  FAILED: "Failed"
};

const incidentStatusLabels: Record<Incident["status"], string> = {
  PROVISIONAL: "Developing incident",
  CONFIRMED: "Confirmed incident",
  RESOLVED: "Resolved"
};

const actionStatusLabels: Record<RuntimeActionCard["approvalStatus"], string> = {
  DRAFT: "Draft",
  APPROVED: "Approved",
  REJECTED: "Rejected"
};

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `Within ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `Within ${hours} hour${hours === 1 ? "" : "s"}`;
}

function formatElapsed(ms: number) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function incidentOpenedAt(incidentId: string, reports: Report[]) {
  const timestamps = reports.filter(r => r.incidentId === incidentId).map(r => new Date(r.reportedAt).getTime());
  return timestamps.length ? Math.min(...timestamps) : undefined;
}

export function OperationsDashboard({ operatorEmail, workspace }: { operatorEmail?: string; workspace?: WorkspaceConfig }) {
  const workspaceId = workspace?.id || "default";
  const [state, setState] = useState<RuntimeState>(emptyState);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [intake, setIntake] = useState(false);
  const [reviewId, setReviewId] = useState("");
  // External feed incidents (USGS/EONET/NWS) are the bulk of live data. Always
  // start with the complete operational picture; a stale persisted filter made
  // markers flash on first paint and then disappear after hydration.
  const [showExternal, setShowExternal] = useState(workspace?.externalFeedsDefault ?? true);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("evidence");
  const [view, setView] = useState<View>("ops");
  const [splitIds, setSplitIds] = useState<string[]>([]);
  const [layers] = useState<MapLayers>({ reports: false, labels: false, radius: false, facilities: Boolean(workspace?.directoryEnabled), entrances: false });
  const [highlightedSubmissionId, setHighlightedSubmissionId] = useState("");
  const [focusedFacilityId, setFocusedFacilityId] = useState("");
  const [feedTab, setFeedTab] = useState<FeedTab>("public");
  const [statusFilter, setStatusFilter] = useState<"ACTIVE" | "RESOLVED" | "ALL">("ACTIVE");
  const [reviewCursor, setReviewCursor] = useState(0);
  const [connected, setConnected] = useState(true);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [tourNudge, setTourNudge] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [responseOpen, setResponseOpen] = useState(false);
  const syncingRef = useRef(false);
  const mainFrameRef = useRef<HTMLElement>(null);
  const [feedWidth, setFeedWidth] = useState(380);
  const [detailHeight, setDetailHeight] = useState(280);

  const dashboardLayout = {
    "--feed-width": `${feedWidth}px`,
    "--detail-height": `${detailHeight}px`
  } as CSSProperties;

  function startPanelResize(kind: "feed" | "detail", event: React.PointerEvent<HTMLDivElement>) {
    if (window.innerWidth <= 980 || !mainFrameRef.current) return;
    event.preventDefault();
    const frame = mainFrameRef.current.getBoundingClientRect();
    const startValue = kind === "feed" ? feedWidth : detailHeight;
    const startPointer = kind === "feed" ? event.clientX : event.clientY;

    const onMove = (moveEvent: PointerEvent) => {
      const movement = (kind === "feed" ? moveEvent.clientX : moveEvent.clientY) - startPointer;
      if (kind === "feed") {
        const min = 300;
        const max = Math.min(560, Math.max(min, frame.width - 470));
        setFeedWidth(Math.round(Math.min(max, Math.max(min, startValue - movement))));
      } else {
        const min = 280;
        const max = Math.min(640, Math.max(min, frame.height - 64 - 250));
        setDetailHeight(Math.round(Math.min(max, Math.max(min, startValue - movement))));
      }
    };

    const onEnd = () => {
      document.body.classList.remove("panel-resizing");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };

    document.body.classList.add("panel-resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  function resizeWithKeyboard(kind: "feed" | "detail", event: React.KeyboardEvent<HTMLDivElement>) {
    const decrease = kind === "feed" ? event.key === "ArrowLeft" : event.key === "ArrowUp";
    const increase = kind === "feed" ? event.key === "ArrowRight" : event.key === "ArrowDown";
    if (!decrease && !increase) return;
    event.preventDefault();
    const amount = event.shiftKey ? 40 : 20;
    if (kind === "feed") setFeedWidth(value => Math.min(560, Math.max(300, value + (increase ? amount : -amount))));
    else setDetailHeight(value => Math.min(640, Math.max(280, value + (increase ? amount : -amount))));
  }

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      if (!response.ok) {
        setConnected(false);
        return;
      }
      const next: RuntimeState = await response.json();
      setState(next);
      setLoaded(true);
      setConnected(true);
      const external = new Set(["USGS", "NASA EONET", "NWS"]);
      const publicIncidentIds = new Set(next.reports.filter(item => !external.has(item.source || "")).map(item => item.incidentId));
      const available = showExternal ? next.incidents : next.incidents.filter(item => publicIncidentIds.has(item.id));
      setSelected(id => (id && available.some(i => i.id === id) ? id : available[0]?.id || ""));
    } catch {
      // Backend briefly unreachable; the next poll retries.
      setConnected(false);
    }
  }, [showExternal]);

  const sync = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setError("");
    try {
      const response = await fetch("/api/feeds/sync", { method: "POST" });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Feed sync failed");
        return;
      }
      setState(data.state);
      setSelected(id => (id && data.state.incidents.some((i: Incident) => i.id === id) ? id : data.state.incidents[0]?.id || ""));
      const feedErrors = data.errors?.length ? ` · ${data.errors.length} feed error(s)` : "";
      setSyncSummary(`${data.ingested} new · ${data.skipped} known${feedErrors}`);
      if (data.errors?.length) setError(data.errors.join(" — "));
    } catch {
      setError("Feed sync failed — backend unreachable");
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    if (!hasBrowserSupabase()) return () => clearInterval(timer);
    const client = createBrowserSupabase()!;
    const channel = client.channel(`mosaic-operator-state-${workspaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "runtime_state", filter: `id=eq.${workspaceId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "intake_submissions", filter: `workspace_id=eq.${workspaceId}` }, refresh)
      .subscribe();
    return () => { clearInterval(timer); void client.removeChannel(channel); };
  }, [refresh, workspaceId]);

  useEffect(() => {
    if (localStorage.getItem(TOUR_SEEN_KEY)) return;
    const timer = window.setTimeout(() => setTourNudge(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (localStorage.getItem(RAIL_COLLAPSED_KEY) === "1") setRailCollapsed(true);
  }, []);

  function toggleRailCollapsed() {
    setRailCollapsed(value => {
      localStorage.setItem(RAIL_COLLAPSED_KEY, value ? "0" : "1");
      return !value;
    });
  }

  useEffect(() => {
    if (!tourOpen) return;
    setView(tourSteps[tourStep]?.view ?? "ops");
    const target = tourSteps[tourStep]?.target;
    if (target === "queue-public" || target === "queue-review" || target === "queue-incidents") {
      setFeedTab(target.slice("queue-".length) as FeedTab);
    }
  }, [tourOpen, tourStep]);

  const submissionReviews = state.submissions.filter(item => ["NEEDS_REVIEW", "FAILED"].includes(item.status));
  // Keyboard cursor only ranges over the rows actually rendered in the sidebar (below).
  const visibleReviewCount = submissionReviews.length;

  useEffect(() => {
    setReviewCursor(current => Math.min(current, Math.max(visibleReviewCount - 1, 0)));
  }, [visibleReviewCount]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable));
      if (typing || view !== "ops" || tourOpen || reviewId || !visibleReviewCount) return;
      if (event.key === "j" || event.key === "k") {
        event.preventDefault();
        setReviewCursor(current => {
          const next = event.key === "j" ? current + 1 : current - 1;
          return Math.min(Math.max(next, 0), visibleReviewCount - 1);
        });
      } else if (event.key === "a") {
        event.preventDefault();
        void quickApprove(submissionReviews[reviewCursor]);
      } else if (event.key === "r") {
        event.preventDefault();
        void quickReject(submissionReviews[reviewCursor]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, tourOpen, reviewId, submissionReviews, reviewCursor, visibleReviewCount]);

  function startTour() {
    localStorage.setItem(TOUR_SEEN_KEY, "1");
    setTourNudge(false);
    setTourStep(0);
    setTourOpen(true);
  }

  function closeTour() {
    localStorage.setItem(TOUR_SEEN_KEY, "1");
    setTourOpen(false);
  }

  function dismissNudge() {
    localStorage.setItem(TOUR_SEEN_KEY, "1");
    setTourNudge(false);
  }

  const incident = state.incidents.find(i => i.id === selected);
  const evidence = state.reports.filter(r => r.incidentId === selected);
  const card = state.actionCards.find(c => c.incidentId === selected);
  const cardHasLiveShortage = Boolean(card?.resources.some(request => {
    const resource = state.resources.find(item => item.type === request.type);
    return Math.max(0, resource?.available ?? 0) < request.quantity;
  }));
  const respondStatus = !card
    ? "empty"
    : card.approvalStatus === "APPROVED"
      ? "approved"
      : cardHasLiveShortage
        ? "shortage"
        : "ready";
  const formation = useMemo(
    () => incident ? calculateIncidentFormationSummary(incident, state.reports) : null,
    [incident, state.reports]
  );
  const externalSources = new Set(["USGS", "NASA EONET", "NWS"]);
  const visibleReports = showExternal ? state.reports : state.reports.filter(item => !externalSources.has(item.source || ""));
  const pending = visibleReports.filter(r => r.fusionDecision === "REVIEW_REQUIRED");
  const visibleIncidentIds = new Set(visibleReports.map(item => item.incidentId));
  const sourceScopedIncidents = showExternal ? state.incidents : state.incidents.filter(item => visibleIncidentIds.has(item.id));
  const visibleIncidents = sourceScopedIncidents.filter(item =>
    statusFilter === "ALL" || (statusFilter === "RESOLVED" ? item.status === "RESOLVED" : item.status !== "RESOLVED")
  );
  const mergeTargets = incident
    ? sourceScopedIncidents.filter(i => i.id !== incident.id && i.type === incident.type && i.status !== "RESOLVED")
    : [];

  async function mutate(url: string, body: object = {}) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Operation failed");
        return false;
      }
      await refresh();
      return true;
    } catch {
      setError("Backend unreachable — check that the server is running");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function decide(r: Report, accept: boolean) {
    await mutate(`/api/reports/${r.id}/fusion-decision`, { accept, actor: "OPERATOR" });
  }

  // Keyboard triage (j/k/a/r): approves or rejects using the extraction MOSAIC
  // already produced, with no manual edits — the fast path for the common case
  // where the operator just needs to confirm what's already there. Open the
  // full review panel instead when a field actually needs correcting.
  async function quickApprove(item: IntakeSubmission) {
    if (!item.extraction || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)) {
      setError("Open this report to fill in missing fields before approving");
      return;
    }
    await mutate(`/api/intake-submissions/${item.id}/approve`, {
      incidentType: item.extraction.incidentType,
      summary: item.extraction.summary,
      translatedText: item.extraction.translatedText,
      location: item.locationText || item.extraction.location,
      landmark: item.extraction.landmark,
      lat: item.lat,
      lon: item.lon,
      victimMin: item.extraction.victims?.[0] ?? null,
      victimMax: item.extraction.victims?.[1] ?? null,
      hazards: item.extraction.hazards,
      accessProblems: item.extraction.accessProblems,
      extractionNotes: item.extraction.extractionNotes
    });
  }

  async function quickReject(item: IntakeSubmission) {
    await mutate(`/api/intake-submissions/${item.id}/reject`, { reason: "Rejected via keyboard triage" });
  }

  async function approve() {
    if (incident) await mutate(`/api/incidents/${incident.id}/approve`, { actor: "OPERATOR" });
  }

  async function resolve() {
    if (incident) await mutate(`/api/incidents/${incident.id}/resolve`, { actor: "OPERATOR" });
  }

  async function reopen() {
    if (incident) await mutate(`/api/incidents/${incident.id}/reopen`, { actor: "OPERATOR" });
  }

  async function setPriority(priority: Incident["priority"]) {
    if (incident) await mutate(`/api/incidents/${incident.id}/priority`, { priority, actor: "OPERATOR" });
  }

  async function split() {
    if (incident && (await mutate(`/api/incidents/${incident.id}/split`, { reportIds: splitIds, actor: "OPERATOR" }))) {
      setSplitIds([]);
    }
  }

  async function merge(targetId: string) {
    if (incident && (await mutate(`/api/incidents/${targetId}/merge`, { sourceId: incident.id, actor: "OPERATOR" }))) {
      setSelected(targetId);
    }
  }

  function focusIncident(id: string) {
    setView("ops");
    setSelected(id);
    setReport(null);
    setHighlightedSubmissionId("");
    setFocusedFacilityId("");
    setResponseOpen(false);
  }

  function focusReport(r: Report) {
    setView("ops");
    setSelected(r.incidentId);
    setReport(r);
    setHighlightedSubmissionId("");
    setFocusedFacilityId("");
    setTab("evidence");
    setResponseOpen(false);
  }

  function focusSubmissionReview(item: IntakeSubmission) {
    setView("ops");
    const fusedReport = item.reportId ? state.reports.find(candidate => candidate.id === item.reportId) : undefined;
    if (fusedReport) {
      focusReport(fusedReport);
    } else {
      setReport(null);
      setHighlightedSubmissionId(Number.isFinite(item.lat) && Number.isFinite(item.lon) ? item.id : "");
      setSelected(item.incidentId || "");
      setFocusedFacilityId("");
    }
    setReviewId(item.id);
  }

  async function signOut() {
    const client = createBrowserSupabase();
    if (client) await client.auth.signOut();
    window.location.assign("/login");
  }

  return (
    <main className={[
      "real-ops",
      view !== "ops" && "no-dock",
      railCollapsed && "rail-collapsed",
      workspace?.cssClass
    ].filter(Boolean).join(" ")}>
      <aside className={railCollapsed ? "real-rail collapsed" : "real-rail"}>
        <Link href="/" className="rail-brand" title="MOSAIC home">
          <span className="real-logo"><i /><i /><i /><i /></span>
          <span><b>MOSAIC</b><small>{workspace?.shortName || "Command center"}</small></span>
        </Link>
        <nav>
          {railItems.map(([id, label, Icon]) => (
            <button key={id} data-tour={`rail-${id}`} className={view === id ? "active" : ""} title={label} aria-label={label} onClick={() => setView(id)}>
              <Icon /><span>{label}</span>
            </button>
          ))}
          <button
            className="rail-collapse-toggle"
            title={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={toggleRailCollapsed}
          >
            {railCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>Collapse</span>
          </button>
        </nav>
        <div className="operator-profile" data-tour="operator-profile">
          <span className="operator-avatar">{(operatorEmail || "OP").slice(0, 2).toUpperCase()}</span>
          <span><b>{operatorEmail ? operatorEmail.split("@")[0] : "Operator"}</b><small>Administrator · on duty</small></span>
          <button onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut /></button>
        </div>
      </aside>

      <section ref={mainFrameRef} className="real-main" style={dashboardLayout}>
        <header className="real-header">
          <div>
            <Link href="/" aria-label="Back to landing page"><ArrowLeft size={14} /></Link>
            <span><b>{workspace?.name || "Command center"}</b><small>Live incident operations</small></span>
          </div>
          <div className="header-actions">
            <button className="tour-trigger" onClick={startTour}><GraduationCap size={16} /> Tutorial</button>
            <button data-tour="new-report" onClick={() => setIntake(true)}><Plus size={16} /> New report</button>
            <span className={connected ? "connection-status" : "connection-status offline"} title={connected ? "Connected to the live operational feed" : "Backend unreachable — retrying"}>
              <i />{connected ? "Live" : "Reconnecting…"}
            </span>
          </div>
        </header>

        <nav className="mobile-tabbar" aria-label="Views">
          {railItems.map(([id, label, Icon]) => (
            <button key={id} aria-label={label} className={view === id ? "active" : ""} onClick={() => setView(id)}><Icon /></button>
          ))}
          <button aria-label="Sign out" onClick={signOut}><LogOut /></button>
        </nav>

        {error && (
          <button className="ops-error" onClick={() => setError("")} role="alert" aria-live="assertive">
            <AlertTriangle size={14} />{error}<X size={13} />
          </button>
        )}

        {view === "ops" ? (
          <>
            <div className="operational-grid">
              <section className="real-map" data-tour="map">
                <IncidentMap
                  workspace={workspace}
                  reports={visibleReports}
                  incidents={visibleIncidents}
                  selectedId={selected}
                  highlightedReportId={report?.id || ""}
                  highlightedSubmission={state.submissions.find(item => item.id === highlightedSubmissionId)}
                  layers={layers}
                  respondStatus={respondStatus}
                  focusedFacilityId={focusedFacilityId}
                  onSelectIncident={focusIncident}
                  onSelectReport={focusReport}
                  onSelectFacility={setFocusedFacilityId}
                  onRespond={() => setResponseOpen(true)}
                />
                <div className="map-top">
                  <MapSearch
                    incidents={visibleIncidents}
                    reports={visibleReports}
                    onIncident={focusIncident}
                    onReport={focusReport}
                    onSubmission={setReviewId}
                    onFacility={setFocusedFacilityId}
                    onAudit={entityId => {
                      if (state.incidents.some(i => i.id === entityId)) focusIncident(entityId);
                      else if (state.submissions.some(s => s.id === entityId)) setReviewId(entityId);
                    }}
                  />
                </div>
                <div className="map-key">
                  <span><i className="raw" />Report</span>
                  <span><i className="provisional" />Developing</span>
                  <span><i className="confirmed" />Confirmed</span>
                </div>
              </section>

              <div
                className="panel-resizer panel-resizer-horizontal"
                role="separator"
                tabIndex={0}
                aria-label="Resize report queue"
                aria-orientation="vertical"
                aria-valuemin={300}
                aria-valuemax={560}
                aria-valuenow={feedWidth}
                onPointerDown={event => startPanelResize("feed", event)}
                onKeyDown={event => resizeWithKeyboard("feed", event)}
              />

              <aside className="operations-feed">
                <nav className="feed-tabs" aria-label="Report queue" role="tablist">
                  <motion.span
                    className="feed-tab-indicator"
                    initial={false}
                    animate={{ x: `${feedTabs.findIndex(([id]) => id === feedTab) * 100}%` }}
                    transition={{ type: "spring", damping: 22, stiffness: 200 }}
                  />
                  {feedTabs.map(([id, label]) => (
                    <button
                      key={id}
                      data-tour={`queue-${id}`}
                      role="tab"
                      className={feedTab === id ? "active" : ""}
                      aria-selected={feedTab === id}
                      aria-controls={`feed-panel-${id}`}
                      onClick={() => setFeedTab(id)}
                    >
                      {label}
                      <span>
                        {id === "public" ? state.submissions.length : id === "review" ? submissionReviews.length + pending.length : visibleIncidents.length}
                      </span>
                    </button>
                  ))}
                </nav>

                {feedTab === "public" && (
                  <section id="feed-panel-public" className="public-report-list" role="tabpanel" aria-label="Public reports">
                    {state.submissions.map(item => (
                      <button key={item.id} onClick={() => item.status === "FUSED" && item.incidentId ? focusIncident(item.incidentId) : setReviewId(item.id)}>
                        <span className={`submission-state state-${item.status.toLowerCase()}`}>{submissionStatusLabels[item.status]}</span>
                        <div><small>{item.id} · {item.channel}</small><b>{item.extraction?.summary || item.rawText || "Media report awaiting analysis"}</b><em>{item.locationText || item.extraction?.location || "Location pending"}</em></div>
                        <ChevronRight />
                      </button>
                    ))}
                    {!state.submissions.length && <Empty text="New web and SMS reports will appear here" />}
                  </section>
                )}

                {feedTab === "review" && (
                  <section id="feed-panel-review" className="review-stack" role="tabpanel" aria-label="Needs review">
                    {visibleReviewCount > 0 && (
                      <p className="review-kbd-hint">
                        <kbd>j</kbd><kbd>k</kbd> select · <kbd>a</kbd> approve · <kbd>r</kbd> reject
                      </p>
                    )}
                    {submissionReviews.map((item, index) => (
                      <button
                        key={item.id}
                        className={index === reviewCursor ? "review-report active" : "review-report"}
                        onClick={() => { setReviewCursor(index); focusSubmissionReview(item); }}
                      >
                        <small>{submissionStatusLabels[item.status]} · {item.channel}</small>
                        <b>{item.extraction?.summary || item.rawText || item.error || "Manual correction required"}</b>
                        <p>{item.error || item.locationText || item.extraction?.location || "Open report to review extracted fields"}</p>
                      </button>
                    ))}
                    {pending.map(r => (
                      <article
                        key={r.id}
                        className={report?.id === r.id ? "review-match active" : "review-match"}
                        role="button"
                        tabIndex={0}
                        aria-label={`Show proposed match between ${r.id} and ${r.incidentId} on the map`}
                        onClick={() => focusReport(r)}
                        onKeyDown={event => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            focusReport(r);
                          }
                        }}
                      >
                        <small>{r.matchScore}% match · {r.source ?? "Operator"}</small>
                        <b>{r.translated}</b>
                        <p>Proposed link to {r.incidentId}</p>
                        <div>
                          <button disabled={busy} onClick={event => { event.stopPropagation(); void decide(r, true); }}><Check />Accept</button>
                          <button disabled={busy} onClick={event => { event.stopPropagation(); void decide(r, false); }}><Split />Separate</button>
                        </div>
                      </article>
                    ))}
                    {!submissionReviews.length && !pending.length && <Empty text="Reports needing operator decisions appear here" />}
                  </section>
                )}

                {feedTab === "incidents" && (
                  <section id="feed-panel-incidents" className="queue-list" role="tabpanel" aria-label="Incidents">
                    <div className="queue-status-filter" role="group" aria-label="Filter incident queue by status">
                      <button className={statusFilter === "ACTIVE" ? "active" : ""} aria-pressed={statusFilter === "ACTIVE"} onClick={() => setStatusFilter("ACTIVE")}>Active</button>
                      <button className={statusFilter === "RESOLVED" ? "active" : ""} aria-pressed={statusFilter === "RESOLVED"} onClick={() => setStatusFilter("RESOLVED")}>Resolved</button>
                      <button className={statusFilter === "ALL" ? "active" : ""} aria-pressed={statusFilter === "ALL"} onClick={() => setStatusFilter("ALL")}>All</button>
                    </div>
                    {visibleIncidents.map(i => {
                      const Icon = typeIcons[i.type];
                      const itemFormation = calculateIncidentFormationSummary(i, state.reports);
                      const opened = incidentOpenedAt(i.id, state.reports);
                      return (
                        <button key={i.id} className={selected === i.id ? "active" : ""} onClick={() => focusIncident(i.id)}>
                          <i style={{ background: i.color }} />
                          <span className="queue-icon" style={{ color: i.color }}><Icon /></span>
                          <span>
                            <small>{i.priority} · {i.id} · {incidentStatusLabels[i.status]}</small>
                            <b>{i.title} · {i.location}</b>
                            <em className={itemFormation.victimConflict ? "conflict" : ""}>
                              {i.status !== "RESOLVED" && opened ? `Open ${formatElapsed(Date.now() - opened)} · ` : ""}
                              {pluralize(itemFormation.reportCount, "report")} · {i.confidence}%{itemFormation.victimConflict ? " · victim counts conflict" : ""}
                            </em>
                          </span>
                          <ChevronRight />
                        </button>
                      );
                    })}
                    {!visibleIncidents.length && (
                      <Empty text={statusFilter === "RESOLVED" ? "No resolved incidents yet" : "No public incidents yet"} />
                    )}
                  </section>
                )}
              </aside>
            </div>

            <div
              className="panel-resizer panel-resizer-vertical"
              role="separator"
              tabIndex={0}
              aria-label="Resize incident detail panel"
              aria-orientation="horizontal"
              aria-valuemin={280}
              aria-valuemax={640}
              aria-valuenow={detailHeight}
              onPointerDown={event => startPanelResize("detail", event)}
              onKeyDown={event => resizeWithKeyboard("detail", event)}
            />

            <section className="real-detail" data-tour="detail-panel">
              {incident ? (
                <>
                  <header>
                    <div>
                      <span className="detail-icon" style={{ color: incident.color }}>
                        {(() => { const Icon = typeIcons[incident.type]; return <Icon />; })()}
                      </span>
                      <span>
                        {/* incident.title is always the human-readable form of incident.type — no need to print both */}
                        <small>{incident.id}</small>
                        <h2>{incident.title}</h2>
                      </span>
                    </div>
                    <div className="detail-place">
                      <MapPin />
                      <span>
                        <b>{incident.locationDetails?.facilityName || incident.location}</b>
                        <small>
                          {[incident.locationDetails?.floor && `Floor ${incident.locationDetails.floor}`, incident.locationDetails?.room && `Room ${incident.locationDetails.room}`].filter(Boolean).join(" · ") ||
                            `${incident.lat.toFixed(3)}°, ${incident.lon.toFixed(3)}° · ±${Math.round(incident.uncertainty / 1000)} km`}
                        </small>
                      </span>
                    </div>
                    <NearbyPanel incident={incident} onIncident={focusIncident} onReport={focusReport} />
                    {formation && <IncidentProvenance summary={formation} />}
                    <nav aria-label="Incident detail" role="tablist">
                      <motion.span
                        className="detail-tab-indicator"
                        initial={false}
                        animate={{ x: `${detailTabs.findIndex(([id]) => id === tab) * 100}%` }}
                        transition={{ type: "spring", damping: 22, stiffness: 200 }}
                      />
                      {detailTabs.map(([id, label]) => (
                        <button
                          key={id}
                          id={`incident-tab-${id}`}
                          role="tab"
                          className={tab === id ? "active" : ""}
                          aria-selected={tab === id}
                          aria-controls={`incident-panel-${id}`}
                          onClick={() => setTab(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </nav>
                  </header>
                  <div className="detail-toolbar">
                    <span className={`status-pill status-${incident.status.toLowerCase()}`}>{incidentStatusLabels[incident.status]}</span>
                    <span className="age-badge">
                      {incident.status === "RESOLVED" && incident.resolvedAt
                        ? `Resolved ${formatElapsed(Date.now() - new Date(incident.resolvedAt).getTime())} ago`
                        : (() => {
                            const opened = incidentOpenedAt(incident.id, state.reports);
                            return opened ? `Open ${formatElapsed(Date.now() - opened)}` : null;
                          })()}
                    </span>
                    <label className="priority-control">
                      <span>Priority</span>
                      <select
                        value={incident.priority}
                        disabled={busy || incident.status === "RESOLVED"}
                        onChange={event => setPriority(event.target.value as Incident["priority"])}
                      >
                        <option value="CRITICAL">CRITICAL</option>
                        <option value="HIGH">HIGH</option>
                        <option value="MEDIUM">MEDIUM</option>
                      </select>
                    </label>
                    {incident.status === "RESOLVED" ? (
                      <button className="reopen-button" disabled={busy} onClick={reopen}>
                        <RotateCcw size={13} />Reopen incident
                      </button>
                    ) : (
                      <button className="resolve-button" disabled={busy} onClick={resolve}>
                        <CheckCircle2 size={13} />Resolve incident
                      </button>
                    )}
                  </div>
                  <div className="detail-body">
                    <motion.div
                      key={tab}
                      id={`incident-panel-${tab}`}
                      className="detail-tab-panel"
                      role="tabpanel"
                      aria-labelledby={`incident-tab-${tab}`}
                      initial={{ opacity: 0.45 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.18, ease: [0.22, 0.08, 0.16, 1] }}
                    >
                      {tab === "evidence" && (
                        <EvidenceWorkspace
                          incident={incident}
                          evidence={evidence}
                          focused={report}
                          onFocus={setReport}
                          splitIds={splitIds}
                          setSplitIds={setSplitIds}
                          onSplit={split}
                          mergeTargets={mergeTargets}
                          onMerge={merge}
                          busy={busy}
                        />
                      )}
                      {tab === "audit" && <AuditWorkspace events={state.audit.filter(a => a.entityId === incident.id)} />}
                    </motion.div>
                  </div>
                </>
              ) : (
                <div className="empty-detail">
                  <CircleDot className={loaded ? "" : "pulsing"} />
                  <b>{loaded ? "Operational picture is clear" : "Connecting to live state…"}</b>
                  <p>{loaded ? "Sync live feeds or submit a report to begin incident formation." : "The command center is loading current incidents and evidence."}</p>
                </div>
              )}
            </section>
          </>
        ) : (
          <section className="module-view">
            {view === "evidence" && <EvidenceView reports={state.reports} loaded={loaded} connected={connected} onOpen={focusReport} />}
            {view === "resources" && <ResourcesView resources={state.resources} loaded={loaded} connected={connected} />}
            {view === "playbooks" && <PlaybooksView />}
            {view === "audit" && <AuditView events={state.audit} loaded={loaded} connected={connected} />}
          </section>
        )}
      </section>

      {view === "ops" && (
        // "Hide external layers" only means something with the map/feed panel on screen,
        // so this stays out of the way on the Evidence/Resources/Playbooks/Audit pages.
        <footer className="replay-dock">
          <div>
            <Radio />
            <span>
              <b>External feeds</b>
              <small>USGS · NASA EONET · NWS</small>
            </span>
          </div>
          <div className="sync-status">
            {state.lastSync
              ? <>Last sync {timeFormat.format(new Date(state.lastSync))}{syncSummary && ` · ${syncSummary}`}</>
              : "Not synced yet. Pull current hazard data when needed."}
          </div>
          <button className={showExternal ? "external-toggle active" : "external-toggle"} onClick={() => setShowExternal(value => !value)}>
            {showExternal ? "Hide external layers" : "Show external layers"}
          </button>
          <button data-tour="sync-feeds" className="play sync-button" onClick={sync} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync feeds"}
          </button>
        </footer>
      )}

      {intake && (
        <IntakeModal
          onClose={() => setIntake(false)}
          onCreated={async result => {
            setIntake(false);
            focusIncident(result.incident.id);
            await refresh();
          }}
        />
      )}
      {reviewId && state.submissions.find(item => item.id === reviewId) && (
        <SubmissionReview
          submission={state.submissions.find(item => item.id === reviewId)!}
          busy={busy}
          onClose={() => setReviewId("")}
          onRefresh={refresh}
          setBusy={setBusy}
          setError={setError}
          onFused={id => { setReviewId(""); focusIncident(id); }}
        />
      )}
      {responseOpen && incident && (
        <ResponsePlanModal
          incident={incident}
          card={card}
          resources={state.resources}
          busy={busy}
          onApprove={approve}
          onClose={() => setResponseOpen(false)}
        />
      )}

      {tourNudge && !tourOpen && (
        <div className="tour-nudge" role="status">
          <b><GraduationCap size={15} />New here?</b>
          <p>Take a two-minute guided tour of the command center — the map, review queue, playbooks, and everything in between.</p>
          <div className="tour-nudge-actions">
            <button className="dismiss" onClick={dismissNudge}>Not now</button>
            <button className="start" onClick={startTour}>Start tour</button>
          </div>
        </div>
      )}

      <ProductTour steps={tourSteps} active={tourOpen} stepIndex={tourStep} onStepChange={setTourStep} onClose={closeTour} />
    </main>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="feed-empty"><Radio />{text}</div>;
}

function IncidentProvenance({ summary }: { summary: IncidentFormationSummary }) {
  const reasons = [
    pluralize(summary.reportCount, "report"),
    summary.sharedPlace ? `Same landmark: ${summary.sharedPlace}` : "",
    summary.windowMinutes !== null ? formatMinutes(summary.windowMinutes) : "",
    summary.evidenceTypes.length > 1 ? pluralize(summary.evidenceTypes.length, "evidence type") : ""
  ].filter(Boolean);

  return (
    <div className="incident-provenance" aria-label="Incident formation reasoning">
      <p>{reasons.join(" · ")}</p>
      {summary.victimConflict && <span><AlertTriangle size={13} />Victim counts conflict</span>}
    </div>
  );
}

interface FederatedSearchResponse {
  source: "typesense" | "fallback";
  incidents: Incident[];
  reports: Report[];
  submissions: IntakeSubmission[];
  audit: AuditEvent[];
  facilities: FacilitySearchHit[];
}

interface FacilitySearchHit {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lon: number;
  category?: string;
  campusArea?: string;
}

function MapSearch({
  incidents,
  reports,
  onIncident,
  onReport,
  onSubmission,
  onFacility,
  onAudit
}: {
  incidents: Incident[];
  reports: Report[];
  onIncident: (id: string) => void;
  onReport: (r: Report) => void;
  onSubmission: (id: string) => void;
  onFacility: (id: string) => void;
  onAudit: (entityId: string) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<FederatedSearchResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const needle = query.trim().toLowerCase();

  const hits = useMemo(() => {
    if (needle.length < 2) return { incidents: [] as Incident[], reports: [] as Report[] };
    const has = (values: Array<string | undefined>) => values.some(v => v?.toLowerCase().includes(needle));
    return {
      incidents: incidents.filter(i => has([i.id, i.title, i.location, i.type])).slice(0, 4),
      reports: reports
        .filter(r => has([r.id, r.translated, r.original, r.location, r.landmark, r.source, r.measure]))
        .slice(0, 5)
    };
  }, [needle, incidents, reports]);

  // Federated Typesense search runs alongside the instant local filter above —
  // it never blocks typing, it only adds typo-tolerant matches (e.g. "eartquake")
  // and reaches into public submissions and the audit log, which the local
  // filter never covered.
  useEffect(() => {
    if (needle.length < 2) { setRemote(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
        .then(res => (res.ok ? res.json() : null))
        .then(data => { if (data) setRemote(data); })
        .catch(() => {});
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [needle, query]);

  const fuzzyIncidents = (remote?.incidents || []).filter(i => !hits.incidents.some(x => x.id === i.id)).slice(0, 3);
  const fuzzyReports = (remote?.reports || []).filter(r => !hits.reports.some(x => x.id === r.id)).slice(0, 3);
  const submissionHits = (remote?.submissions || []).slice(0, 4);
  const auditHits = (remote?.audit || []).slice(0, 4);
  const facilityHits = (remote?.facilities || []).slice(0, 8);
  const resultItems = [
    ...hits.incidents.map(i => {
      const Icon = typeIcons[i.type];
      return {
        key: `incident-${i.id}`,
        className: "",
        icon: <span className="hit-icon" style={{ color: i.color }}><Icon size={11} /></span>,
        title: `${i.title} · ${i.location}`,
        meta: `${i.id} · ${i.confidence}%`,
        select: () => onIncident(i.id)
      };
    }),
    ...hits.reports.map(r => {
      const Icon = kindIcons[r.kind];
      return {
        key: `report-${r.id}`,
        className: "",
        icon: <span className="hit-icon report"><Icon size={11} /></span>,
        title: r.translated,
        meta: `${r.source ?? r.kind} · ${r.location}`,
        select: () => onReport(r)
      };
    }),
    ...fuzzyIncidents.map(i => {
      const Icon = typeIcons[i.type];
      return {
        key: `fuzzy-incident-${i.id}`,
        className: "hit-fuzzy",
        icon: <span className="hit-icon" style={{ color: i.color }}><Icon size={11} /></span>,
        title: `${i.title} · ${i.location}`,
        meta: `Typo-tolerant match · ${i.id}`,
        select: () => onIncident(i.id)
      };
    }),
    ...fuzzyReports.map(r => {
      const Icon = kindIcons[r.kind];
      return {
        key: `fuzzy-report-${r.id}`,
        className: "hit-fuzzy",
        icon: <span className="hit-icon report"><Icon size={11} /></span>,
        title: r.translated,
        meta: `Typo-tolerant match · ${r.location}`,
        select: () => onReport(r)
      };
    }),
    ...facilityHits.map(facility => ({
      key: `facility-${facility.id}`,
      className: "hit-fuzzy",
      icon: <span className="hit-icon facility"><Building2 size={11} /></span>,
      title: facility.name,
      meta: [facility.code, facility.campusArea?.split("-").map(part => part[0]?.toUpperCase() + part.slice(1)).join(" ")].filter(Boolean).join(" · "),
      select: () => onFacility(facility.id)
    })),
    ...submissionHits.map(s => ({
      key: `submission-${s.id}`,
      className: "hit-fuzzy",
      icon: <span className="hit-icon submission"><MessageSquareText size={11} /></span>,
      title: s.extraction?.summary || s.rawText.slice(0, 60) || "Public submission",
      meta: `${s.channel} · ${s.status}`,
      select: () => onSubmission(s.id)
    })),
    ...auditHits.map(a => ({
      key: `audit-${a.id}`,
      className: "hit-fuzzy",
      icon: <span className="hit-icon audit"><History size={11} /></span>,
      title: a.detail,
      meta: `${a.eventType} · ${a.entityId}`,
      select: () => onAudit(a.entityId)
    }))
  ];
  const total = resultItems.length;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, total]);

  function choose(item: (typeof resultItems)[number]) {
    item.select();
    setQuery("");
    setOpen(false);
  }

  return (
    <div
      className="map-search-box"
      data-tour="map-search"
      onBlur={event => {
        const nextTarget = event.relatedTarget as Node | null;
        if (!nextTarget || !event.currentTarget.contains(nextTarget)) setOpen(false);
      }}
    >
      <Search size={14} aria-hidden="true" />
      <input
        aria-label="Search operational picture"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && needle.length >= 2}
        aria-controls={listId}
        aria-activedescendant={open && total ? `${listId}-option-${activeIndex}` : undefined}
        placeholder="Search incidents, reports, places…"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={e => {
          if (e.key === "Escape") {
            setQuery("");
            setOpen(false);
          } else if (e.key === "ArrowDown" && total) {
            e.preventDefault();
            setOpen(true);
            setActiveIndex(index => (index + 1) % total);
          } else if (e.key === "ArrowUp" && total) {
            e.preventDefault();
            setOpen(true);
            setActiveIndex(index => (index - 1 + total) % total);
          } else if (e.key === "Enter" && open && total) {
            e.preventDefault();
            choose(resultItems[activeIndex]);
          }
        }}
      />
      {open && needle.length >= 2 && (
        <div className="search-results" id={listId} role="listbox" aria-label="Search results">
          {resultItems.map((item, index) => (
            <button
              key={item.key}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={[item.className, index === activeIndex ? "active" : ""].filter(Boolean).join(" ")}
              onMouseDown={e => e.preventDefault()}
              onClick={() => choose(item)}
            >
              {item.icon}
              <span className="hit-copy"><b>{item.title}</b><small>{item.meta}</small></span>
            </button>
          ))}
          {!total && <p role="status">No matches for “{query.trim()}”</p>}
          {total > 0 && remote?.source === "typesense" && <p className="search-source-tag">Typo-tolerant search active</p>}
        </div>
      )}
    </div>
  );
}

function NearbyPanel({
  incident,
  onIncident,
  onReport
}: {
  incident: Incident;
  onIncident: (id: string) => void;
  onReport: (r: Report) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    source: "typesense" | "fallback";
    incidents: Array<Incident & { distanceMeters: number }>;
    reports: Array<Report & { distanceMeters: number }>;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetch(`/api/search?mode=nearby&lat=${incident.lat}&lon=${incident.lon}&radiusKm=25`)
      .then(res => (res.ok ? res.json() : null))
      .then(setResult)
      .catch(() => setResult(null))
      .finally(() => setLoading(false));
  }, [open, incident.id, incident.lat, incident.lon]);

  const others = (result?.incidents || []).filter(i => i.id !== incident.id);
  const nearbyReports = result?.reports || [];

  return (
    <div className="nearby-panel">
      <button className="nearby-toggle" onClick={() => setOpen(value => !value)} aria-expanded={open}>
        <MapPin size={12} /> Nearby within 25 km
        <ChevronDown size={12} style={{ transform: open ? "rotate(180deg)" : undefined }} />
      </button>
      {open && (
        <div className="nearby-results">
          {loading && <p>Searching nearby evidence…</p>}
          {!loading && !others.length && !nearbyReports.length && <p>Nothing else within 25 km.</p>}
          {others.map(i => (
            <button key={i.id} onClick={() => onIncident(i.id)}>
              <span className="hit-icon" style={{ color: i.color }}>{(() => { const Icon = typeIcons[i.type]; return <Icon size={11} />; })()}</span>
              <span className="hit-copy"><b>{i.title}</b><small>{(i.distanceMeters / 1000).toFixed(1)} km · {i.id}</small></span>
            </button>
          ))}
          {nearbyReports.map(r => (
            <button key={r.id} onClick={() => onReport(r)}>
              <span className="hit-icon report">{(() => { const Icon = kindIcons[r.kind]; return <Icon size={11} />; })()}</span>
              <span className="hit-copy"><b>{r.translated}</b><small>{(r.distanceMeters / 1000).toFixed(1)} km · {r.source ?? r.kind}</small></span>
            </button>
          ))}
          {!loading && (others.length > 0 || nearbyReports.length > 0) && (
            <p className="search-source-tag">{result?.source === "typesense" ? "Typesense geosearch" : "Local distance search"}</p>
          )}
        </div>
      )}
    </div>
  );
}

function LayersMenu({ layers, onChange, workspace }: { layers: MapLayers; onChange: (l: MapLayers) => void; workspace?: WorkspaceConfig }) {
  const [open, setOpen] = useState(false);
  const options: Array<[keyof MapLayers, string]> = [
    ["reports", "Report markers"],
    ["labels", "Incident labels"],
    ["radius", "Uncertainty radius"],
    ...(workspace?.directoryEnabled ? [
      ["facilities", "Campus facilities"],
      ["entrances", "Entrances"]
    ] as Array<[keyof MapLayers, string]> : [])
  ];
  return (
    <div className="layers-menu" data-tour="map-layers">
      <button aria-expanded={open} onClick={() => setOpen(v => !v)}>
        Layers <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="layers-pop">
          {options.map(([key, label]) => (
            <label key={key}>
              <input type="checkbox" checked={layers[key]} onChange={e => onChange({ ...layers, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function LocationDetailsCard({ details, title = "Location details" }: { details?: Incident["locationDetails"]; title?: string }) {
  if (!details) return null;
  const primary = [details.facilityName, details.floor && `Floor ${details.floor}`, details.room && `Room ${details.room}`].filter(Boolean).join(" · ");
  return (
    <section className="location-details-card">
      <small>{title}</small>
      <p><MapPin />{primary || details.rawText || "Location unresolved"}</p>
      {details.entranceName && <p><ChevronRight />{details.entranceName}{details.approachRoad ? ` · ${details.approachRoad}` : ""}</p>}
      {details.approachNote && <p><ShieldCheck />{details.approachNote}</p>}
      {details.accessProblems?.map(item => <p className="missing" key={item}><AlertTriangle />{item}</p>)}
      {details.warnings?.map(item => <p className="missing" key={item}><AlertTriangle />{item}</p>)}
      <em>{details.precision.toLowerCase()} · {details.resolutionSource?.toLowerCase() || "unknown"}</em>
    </section>
  );
}

function EvidenceWorkspace({
  incident,
  evidence,
  focused,
  onFocus,
  splitIds,
  setSplitIds,
  onSplit,
  mergeTargets,
  onMerge,
  busy
}: {
  incident: Incident;
  evidence: Report[];
  focused: Report | null;
  onFocus: (r: Report) => void;
  splitIds: string[];
  setSplitIds: (v: string[]) => void;
  onSplit: () => void;
  mergeTargets: Incident[];
  onMerge: (targetId: string) => void;
  busy: boolean;
}) {
  const [mergeTarget, setMergeTarget] = useState("");
  const current = focused && focused.incidentId === incident.id ? focused : evidence[evidence.length - 1];

  return (
    <div className="evidence-workspace">
      <div className="evidence-timeline">
        <header><b>Evidence timeline</b><span>{pluralize(evidence.length, "source")}</span></header>
        {evidence.map(r => {
          const Icon = kindIcons[r.kind];
          return (
            <button key={r.id} className={current?.id === r.id ? "active" : ""} onClick={() => onFocus(r)}>
              <time>{r.time}</time>
              <span className="timeline-dot"><Icon /></span>
              <span>
                <small>{r.source ?? r.kind}{r.measure ? ` · ${r.measure}` : ""}</small>
                <b>{r.translated}</b>
                <em>{r.fusionDecision?.replaceAll("_", " ")} · {r.matchScore ?? 0}% match</em>
              </span>
              <input
                aria-label={`Select ${r.id} for split`}
                type="checkbox"
                checked={splitIds.includes(r.id)}
                onClick={e => e.stopPropagation()}
                onChange={e => setSplitIds(e.target.checked ? [...splitIds, r.id] : splitIds.filter(id => id !== r.id))}
              />
            </button>
          );
        })}
        <button className="split-action" disabled={busy || incident.status === "RESOLVED" || !splitIds.length || splitIds.length === evidence.length} onClick={onSplit}>
          <Split />Split {pluralize(splitIds.length, "selected report")}
        </button>
        {mergeTargets.length > 0 && (
          <div className="merge-action">
            <select aria-label="Merge this incident into" value={mergeTarget} onChange={e => setMergeTarget(e.target.value)}>
              <option value="">Merge into...</option>
              {mergeTargets.map(t => (
                <option key={t.id} value={t.id}>{t.id} · {t.location}</option>
              ))}
            </select>
            <button disabled={busy || incident.status === "RESOLVED" || !mergeTarget} onClick={() => { onMerge(mergeTarget); setMergeTarget(""); }}>
              <GitMerge />Merge
            </button>
          </div>
        )}
      </div>
      {current ? (
        <div className="evidence-inspector">
          <header>
            <span><b>{current.id}</b><small>{current.kind} · {current.status}</small></span>
            {current.externalUrl && <a href={current.externalUrl} target="_blank" rel="noreferrer">View source</a>}
            {current.mediaUrl && <a href={current.mediaUrl} target="_blank" rel="noreferrer">Open media</a>}
          </header>
          {current.mediaUrl && current.mediaType?.startsWith("image") && (
            <img src={current.mediaUrl} alt="Uploaded evidence" width={480} height={90} />
          )}
          {current.mediaUrl && current.mediaType?.startsWith("audio") && <audio src={current.mediaUrl} controls />}
          <LocationDetailsCard details={current.locationDetails} />
          {importedFeedKinds.has(current.kind) ? (
            <section className="normalized">
              <small>Event{current.source ? ` · ${current.source}` : ""}</small>
              <p>{current.translated}</p>
            </section>
          ) : (
            <>
              <section>
                <small>Original{current.source ? ` · ${current.source}` : ""}</small>
                <p>{current.original}</p>
              </section>
              <section className="normalized">
                <small>Normalized</small>
                <p>{current.translated}</p>
              </section>
            </>
          )}
        </div>
      ) : (
        <Empty text="Select evidence" />
      )}
    </div>
  );
}

function ResponsePlanModal({
  incident,
  card,
  resources,
  busy,
  onApprove,
  onClose
}: {
  incident: Incident;
  card?: RuntimeActionCard;
  resources: RuntimeState["resources"];
  busy: boolean;
  onApprove: () => void;
  onClose: () => void;
}) {
  const dialogRef = useModalA11y<HTMLElement>(true, onClose);
  const Icon = typeIcons[incident.type];
  const resourceAvailability = useMemo(() => new Map(resources.map(resource => [
    resource.type,
    Math.max(0, resource.available)
  ])), [resources]);
  const hasLiveShortage = Boolean(card?.resources.some(request => (resourceAvailability.get(request.type) ?? 0) < request.quantity));
  return (
    <div className="intake-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section ref={dialogRef} tabIndex={-1} className="response-modal" role="dialog" aria-modal="true" aria-label={`Response plan for ${incident.id}`}>
        <header className="response-modal-summary">
          <span className="detail-icon" style={{ color: incident.color }}><Icon /></span>
          <span>
            <small>{incident.id} · {incident.priority}</small>
            <b>{incident.title}</b>
            <em>{incident.location}</em>
          </span>
          <span className={`status-pill status-${incident.status.toLowerCase()}`}>{incidentStatusLabels[incident.status]}</span>
          <button onClick={onClose} aria-label="Close response plan"><X /></button>
        </header>
        <div className="response-modal-body">
          {!card ? (
            <Empty text="No action card generated" />
          ) : (
            <>
              <section className="action-summary">
                <header>
                  <div>
                    <ShieldCheck />
                    <span><small>Deterministic action card</small><b>{incident.id}</b></span>
                  </div>
                  <em className={card.approvalStatus.toLowerCase()}>{actionStatusLabels[card.approvalStatus]}</em>
                </header>
                <div className="resource-table">
                  <div><span>Resource</span><span>Request</span><span>Available</span><span>Status</span></div>
                  {card.resources.map(r => (
                    <div key={r.type}>
                      <b>{r.type.replaceAll("_", " ")}</b>
                      <span>{r.quantity}</span>
                      <span>{resourceAvailability.get(r.type) ?? 0}</span>
                      <em className={(resourceAvailability.get(r.type) ?? 0) >= r.quantity ? "ok" : "bad"}>
                        {(resourceAvailability.get(r.type) ?? 0) >= r.quantity ? "Ready" : "Shortage"}
                      </em>
                    </div>
                  ))}
                </div>
                <button
                  disabled={busy || incident.status === "RESOLVED" || card.approvalStatus === "APPROVED" || hasLiveShortage}
                  onClick={onApprove}
                >
                  <CheckCircle2 />
                  {card.approvalStatus === "APPROVED" ? `Approved by ${card.approvedBy}` : "Approve and reserve resources"}
                </button>
              </section>
              <LocationDetailsCard details={incident.locationDetails} title="Location and access" />
              <div className="recommendation-panel">
                <section>
                  <small>Why this recommendation</small>
                  {card.explanation.map(x => <p key={x}><Check />{x}</p>)}
                </section>
                <section>
                  <small>Input facts used</small>
                  {(card.triggerFacts?.length ? card.triggerFacts : card.explanation).map(x => <p key={x}><CircleDot />{x}</p>)}
                </section>
                <section>
                  <small>Primary playbook citation</small>
                  {card.citations.map((x, index) => <p key={x}><BookOpen />{index === 0 ? x : `Supporting source: ${x}`}</p>)}
                </section>
                <section>
                  <small>Missing information</small>
                  {card.missingInformation.map(x => <p className="missing" key={x}><AlertTriangle />{x}</p>)}
                </section>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function AuditWorkspace({ events }: { events: RuntimeState["audit"] }) {
  return (
    <div className="audit-workspace">
      <header><span>TIME</span><span>EVENT</span><span>ACTOR</span></header>
      {[...events].reverse().map(e => (
        <div key={e.id}>
          <time>{timeFormat.format(new Date(e.time))}</time>
          <span><b>{e.eventType.replaceAll("_", " ")}</b><small>{e.detail}</small></span>
          <em>{e.actor}</em>
        </div>
      ))}
      {!events.length && <Empty text="No audit events" />}
    </div>
  );
}

function ModuleHead({ title, copy, meta }: { title: string; copy: string; meta?: string }) {
  return (
    <header className="module-head">
      <div>
        <h2>{title}</h2>
        <p>{copy}</p>
      </div>
      {meta && <span>{meta}</span>}
    </header>
  );
}

function ModuleSearch({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <label className="module-search">
      <span className="sr-only">{label}</span>
      <Search size={14} aria-hidden="true" />
      <input
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={e => onChange(e.target.value)}
      />
      {value && <button onClick={() => onChange("")} aria-label="Clear search"><X size={13} /></button>}
    </label>
  );
}

function EvidenceView({ reports, loaded, connected, onOpen }: { reports: Report[]; loaded: boolean; connected: boolean; onOpen: (r: Report) => void }) {
  const [query, setQuery] = useState("");
  const [decision, setDecision] = useState("ALL");
  const needle = query.trim().toLowerCase();

  const filtered = [...reports].reverse().filter(r => {
    if (decision !== "ALL" && (r.fusionDecision ?? "PENDING") !== decision) return false;
    if (!needle) return true;
    return [r.id, r.translated, r.original, r.location, r.source, r.incidentId]
      .some(v => v?.toLowerCase().includes(needle));
  });

  const decisions = ["ALL", "CREATED", "ATTACHED", "REVIEW_REQUIRED"] as const;

  return (
    <div className="module-inner">
      <ModuleHead
        title="Evidence ledger"
        copy="Every ingested report across all incidents. Select one to inspect it in the operations workspace."
        meta={`${filtered.length} of ${reports.length} reports`}
      />
      <div className="module-toolbar">
        <ModuleSearch value={query} onChange={setQuery} placeholder="Search reports, places, incidents…" label="Search evidence ledger" />
        <div className="filter-chips" role="group" aria-label="Filter by fusion decision">
          {decisions.map(d => (
            <button key={d} className={decision === d ? "active" : ""} aria-pressed={decision === d} onClick={() => setDecision(d)}>
              {d === "ALL" ? "All" : d.replaceAll("_", " ").toLowerCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="ledger">
        <header><span>Time</span><span>Source</span><span>Report</span><span>Incident</span><span>Decision</span></header>
        {filtered.map(r => {
          const Icon = kindIcons[r.kind];
          return (
            <button key={r.id} onClick={() => onOpen(r)}>
              <time>{r.time}</time>
              <span className="ledger-kind"><Icon size={11} />{r.source ?? r.kind}</span>
              <span className="ledger-text"><b>{r.translated}</b><small>{r.id} · {r.location}</small></span>
              <b>{r.incidentId}</b>
              <em className={r.fusionDecision === "REVIEW_REQUIRED" ? "warn" : ""}>
                {(r.fusionDecision ?? "PENDING").replaceAll("_", " ")} · {r.matchScore ?? 0}%
              </em>
            </button>
          );
        })}
        {!filtered.length && <Empty text={!connected ? "Evidence is temporarily unavailable" : !loaded ? "Loading evidence ledger" : reports.length ? "Nothing matches this filter" : "No reports ingested yet"} />}
      </div>
    </div>
  );
}

const resourceCatalog: Record<string, { label: string; category: string; detail: string }> = {
  usar_team: { label: "USAR team", category: "Field teams", detail: "Urban search and rescue, 6-person configuration" },
  ems_team: { label: "EMS team", category: "Field teams", detail: "Ambulance crew with advanced life support" },
  fire_crew: { label: "Fire crew", category: "Field teams", detail: "Engine company, 4-person crew" },
  swiftwater_team: { label: "Swiftwater team", category: "Field teams", detail: "Boat-capable water rescue unit" },
  hazmat_unit: { label: "HazMat unit", category: "Field teams", detail: "Containment and decontamination unit" },
  structural_engineer: { label: "Structural engineer", category: "Specialists", detail: "Rapid building safety assessment" },
  evac_coordinator: { label: "Evacuation coordinator", category: "Specialists", detail: "Zone routing and transport liaison" },
  shelter_liaison: { label: "Shelter liaison", category: "Specialists", detail: "Shelter capacity and intake coordination" },
  air_tanker: { label: "Air tanker", category: "Air & utility", detail: "Fixed-wing retardant drop" },
  air_quality_unit: { label: "Air quality unit", category: "Air & utility", detail: "Mobile plume and particulate monitoring" },
  utility_crew: { label: "Utility crew", category: "Air & utility", detail: "Power isolation and line clearance" },
  uwpd_patrol: { label: "UWPD Patrol Unit", category: "UW Campus", detail: "Campus scene control, access support, and safety coordination" },
  campus_safety_responder: { label: "Campus Safety Responder", category: "UW Campus", detail: "Non-police campus safety response and welfare checks" },
  uw_facilities_unit_2: { label: "UW Facilities Unit 2", category: "UW Campus", detail: "Facilities response for water, access, and building systems" },
  ehs_duty_officer: { label: "EH&S Duty Officer", category: "UW Campus", detail: "Environmental Health and Safety technical assessment" },
  atc20_structural_team: { label: "ATC-20 Assessment Team", category: "UW Campus", detail: "Rapid post-event building safety assessment" },
  emergency_management_coordinator: { label: "Emergency Management Coordinator", category: "UW Campus", detail: "Campus emergency coordination and incident support" },
  husky_assist: { label: "Husky Assist", category: "UW Campus", detail: "Mobile support for student welfare and non-emergency response" },
  safe_trip_unit: { label: "Husky SafeTrip Unit", category: "UW Campus", detail: "Campus transport and safe-movement support" },
  seattle_fire_ems_coordination: { label: "Seattle Fire/EMS Coordination", category: "UW Partners", detail: "External fire or EMS coordination request" },
  uw_alert_channel: { label: "UW Alert Channel", category: "UW Partners", detail: "Emergency public notification channel" },
  seattleu_public_safety_patrol: { label: "Seattle U Public Safety Patrol", category: "Seattle U training", detail: "24/7 patrol and campus scene support. Simulated inventory." },
  seattleu_dispatch: { label: "Seattle U Public Safety Dispatch", category: "Seattle U training", detail: "Campus dispatch coordination. Simulated inventory." },
  seattleu_first_aid_aed: { label: "Seattle U First Aid / AED", category: "Seattle U training", detail: "First aid and AED capability. Simulated inventory." },
  seattleu_facilities: { label: "Seattle U Facilities", category: "Seattle U training", detail: "Building systems, access, and facilities assessment. Simulated inventory." },
  seattleu_residence_life: { label: "Seattle U Residence Life", category: "Seattle U training", detail: "Residential student support. Simulated inventory." },
  seattleu_emergency_communications: { label: "Seattle U Emergency Communications", category: "Seattle U training", detail: "Campus notification coordination. Simulated inventory." },
  seattleu_fire_ems_coordination: { label: "Fire / EMS Coordination", category: "Seattle U training", detail: "External Fire and EMS coordination request. Simulated inventory." }
};

const coordinationDirectory = [
  { name: "Regional dispatch", role: "Primary dispatch and unit tasking", channel: "TAC-1" },
  { name: "Mutual aid desk", role: "Cross-jurisdiction team requests", channel: "TAC-3" },
  { name: "NWS forecast office", role: "Storm track and warning coordination", channel: "NWS-WX" },
  { name: "Utility operations", role: "Grid isolation and restoration", channel: "UTIL-OPS" },
  { name: "Red Cross liaison", role: "Shelter surge and family reunification", channel: "ARC-1" },
  { name: "State EOC", role: "Escalation beyond regional capacity", channel: "EOC-STATE" }
];

function ResourcesView({ resources, loaded, connected }: { resources: RuntimeState["resources"]; loaded: boolean; connected: boolean }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const enriched = resources.map(r => ({
    ...r,
    ...(resourceCatalog[r.type] ?? { label: r.type.replaceAll("_", " "), category: "Other", detail: "" })
  }));
  const filtered = enriched.filter(r =>
    !needle || r.label.toLowerCase().includes(needle) || r.category.toLowerCase().includes(needle) || r.detail.toLowerCase().includes(needle)
  );
  const categories = [...new Set(filtered.map(r => r.category))];

  return (
    <div className="module-inner">
      <ModuleHead
        title="Response resources"
        copy="Action cards validate authored quantities against this live inventory before approval. Reservations happen when an operator approves a plan."
        meta={`${resources.reduce((sum, r) => sum + Math.max(0, r.available), 0)} units ready`}
      />
      <div className="module-toolbar">
        <ModuleSearch value={query} onChange={setQuery} placeholder="Search teams, specialists, equipment…" label="Search response resources" />
      </div>
      {categories.map(category => (
        <section key={category} className="resource-category">
          <h3>{category}</h3>
          <div className="resource-cards">
            {filtered.filter(r => r.category === category).map(r => {
              const available = Math.max(0, r.available);
              const pct = r.total ? (available / r.total) * 100 : 0;
              return (
                <article key={r.type}>
                  <header>
                    <Box size={15} />
                    <em className={available === 0 ? "bad" : available < r.total ? "mid" : ""}>
                      {available === 0 ? "Exhausted" : available < r.total ? "Partially deployed" : "Ready"}
                    </em>
                  </header>
                  <h4>{r.label}</h4>
                  <p className="resource-detail">{r.detail}</p>
                  <b>{available}<small> / {r.total}</small></b>
                  <div className="inv-bar"><i style={{ width: `${pct}%` }} /></div>
                  <p>{r.total - available ? `${r.total - available} reserved by approved plans` : "Full strength available"}</p>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {!filtered.length && <Empty text={!connected ? "Inventory is temporarily unavailable" : !loaded ? "Loading response resources" : resources.length ? "Nothing matches this search" : "Inventory loads with runtime state"} />}

      <section className="contact-directory">
        <h3><Radio size={14} /> Coordination directory</h3>
        <div className="contact-grid">
          {coordinationDirectory.map(contact => (
            <article key={contact.name}>
              <b>{contact.name}</b>
              <p>{contact.role}</p>
              <span>{contact.channel}</span>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

interface Playbook {
  id: string;
  title: string;
  hazard: IncidentType;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  duration: string;
  citation: string;
  trigger: string;
  roles: string[];
  steps: string[];
}

/** Mirrors the deterministic rules in lib/server/engine.ts — same citations, same resources. */
const playbooks: Playbook[] = [
  {
    id: "PB-UW-01", title: "UW Campus Fire Coordination", hazard: "URBAN FIRE", severity: "CRITICAL", duration: "First 30 minutes",
    citation: "UW Campus Fire Coordination Playbook §1.0", trigger: "Smoke or fire report in a named UW facility",
    roles: ["UWPD Patrol", "UW Facilities Unit 2", "Seattle Fire/EMS Coordination"],
    steps: [
      "Resolve the building, floor, room, and nearest usable entrance",
      "Confirm evacuation status and blocked access reports",
      "Stage UWPD at the approach road for scene control",
      "Send Facilities to support building systems and access",
      "Coordinate Seattle Fire/EMS response through the approved action card"
    ]
  },
  {
    id: "PB-01", title: "Seismic response", hazard: "EARTHQUAKE", severity: "CRITICAL", duration: "First 4 hours",
    citation: "Seismic Response Playbook §2.1", trigger: "Corroborated urban seismic event",
    roles: ["USAR team ×1–2", "EMS team", "Structural engineer"],
    steps: [
      "Confirm shaking intensity at populated centers",
      "Corroborate structural damage from at least two sources",
      "Stage USAR teams — two when confidence reaches 80%",
      "Position EMS forward of the damage zone",
      "Complete structural assessment before any building re-entry",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-02", title: "Wildland fire", hazard: "WILDFIRE", severity: "HIGH", duration: "First 6 hours",
    citation: "Wildland Fire Playbook §1.4", trigger: "Confirmed detection with spread potential",
    roles: ["Fire crew ×2", "Air tanker", "Evacuation coordinator"],
    steps: [
      "Confirm fire perimeter and spread direction",
      "Estimate population inside the evacuation zone",
      "Dispatch two ground crews for initial attack",
      "Pair air tanker support with ground operations",
      "Open evacuation routing for exposed zones",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-03", title: "Severe weather", hazard: "SEVERE STORM", severity: "MEDIUM", duration: "First 3 hours",
    citation: "Severe Weather Playbook §3.2", trigger: "Warned storm track over populated areas",
    roles: ["EMS team", "Utility crew", "Shelter liaison"],
    steps: [
      "Confirm storm track against populated areas",
      "Stage utility crew for power isolation",
      "Open shelter intake ahead of peak impact",
      "Hold EMS on standby for wind and debris injuries",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-04", title: "Flood response", hazard: "FLOOD", severity: "HIGH", duration: "First 4 hours",
    citation: "Flood Response Playbook §2.3", trigger: "Rising water threatening access or structures",
    roles: ["Swiftwater team", "EMS team", "Shelter liaison"],
    steps: [
      "Confirm water depth and rate of rise",
      "Verify road access for responding teams",
      "Stage swiftwater capability before access is blocked",
      "Coordinate shelter intake for displaced residents",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-05", title: "Volcanic activity", hazard: "VOLCANO", severity: "CRITICAL", duration: "First 8 hours",
    citation: "Volcanic Activity Playbook §1.2", trigger: "Active vent with population exposure",
    roles: ["Evacuation coordinator", "Air quality unit", "Shelter liaison"],
    steps: [
      "Confirm the exclusion zone radius",
      "Obtain the ashfall forecast",
      "Lead with evacuation coordination for exposed zones",
      "Deploy mobile air monitoring downwind",
      "Coordinate shelter capacity outside the exclusion zone",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-06", title: "Hazardous materials", hazard: "HAZMAT", severity: "HIGH", duration: "First 5 hours",
    citation: "Hazardous Materials Playbook §4.1", trigger: "Unidentified substance release",
    roles: ["HazMat unit", "Fire crew", "EMS team"],
    steps: [
      "Confirm substance identification",
      "Confirm wind direction for plume modeling",
      "Establish containment before any remediation",
      "Stage fire crew and EMS at a safe perimeter",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-07", title: "Structural rescue", hazard: "STRUCTURAL COLLAPSE", severity: "CRITICAL", duration: "First 6 hours",
    citation: "Structural Rescue Playbook §2.2", trigger: "Collapse with possible entrapment",
    roles: ["USAR team", "EMS team", "Structural engineer"],
    steps: [
      "Confirm building occupancy at time of collapse",
      "Assess secondary collapse hazards",
      "Deploy USAR, EMS, and structural assessment together",
      "Establish victim location and communication",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-08", title: "Urban fire", hazard: "URBAN FIRE", severity: "HIGH", duration: "First 2 hours",
    citation: "Urban Fire Playbook §1.1", trigger: "Occupied structure fire",
    roles: ["Fire crew ×2", "EMS team"],
    steps: [
      "Confirm occupancy of the structure",
      "Verify hydrant access and exposure risk",
      "Pair suppression with search across two crews",
      "Stage EMS nearby for occupants and crews",
      "Approve the action card to reserve resources"
    ]
  },
  {
    id: "PB-09", title: "Technical rescue", hazard: "RESCUE", severity: "HIGH", duration: "First 3 hours",
    citation: "Technical Rescue Playbook §1.3", trigger: "People stranded or trapped",
    roles: ["USAR team", "EMS team"],
    steps: [
      "Confirm the rescue mechanism",
      "Verify safe team access to the site",
      "Deploy the rescue team with medical support",
      "Approve the action card to reserve resources"
    ]
  }
];

const PROGRESS_KEY = "mosaic-playbook-progress";

function readProgress(): Record<string, number[]> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
  } catch {
    return {};
  }
}

function PlaybooksView() {
  const [selectedId, setSelectedId] = useState(playbooks[0].id);
  const [progress, setProgress] = useState<Record<string, number[]>>({});

  useEffect(() => setProgress(readProgress()), []);

  const active = playbooks.find(p => p.id === selectedId) ?? playbooks[0];
  const done = progress[active.id] ?? [];

  function toggleStep(index: number) {
    const next = {
      ...progress,
      [active.id]: done.includes(index) ? done.filter(i => i !== index) : [...done, index]
    };
    setProgress(next);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  }

  function resetRun() {
    const next = { ...progress, [active.id]: [] };
    setProgress(next);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  }

  return (
    <div className="module-inner">
      <ModuleHead
        title="Response playbooks"
        copy="Deterministic, authored procedures. Resource quantities on action cards come from these rules — not model improvisation. Check off steps as your team works an incident."
        meta={`${playbooks.length} authored`}
      />
      <div className="playbook-layout">
        <nav className="playbook-index" aria-label="Playbooks">
          {playbooks.map(p => {
            const Icon = typeIcons[p.hazard];
            const checked = (progress[p.id] ?? []).length;
            const pct = Math.round((checked / p.steps.length) * 100);
            return (
              <button key={p.id} className={p.id === selectedId ? "active" : ""} onClick={() => setSelectedId(p.id)}>
                <span className={`pb-glyph sev-${p.severity.toLowerCase()}`}><Icon /></span>
                <span className="pb-copy">
                  <b>{p.title}</b>
                  <small>{p.id} · {checked ? `${pct}% complete` : p.trigger}</small>
                </span>
                {checked > 0 && <i className="pb-progress" style={{ width: `${pct}%` }} />}
                <ChevronRight />
              </button>
            );
          })}
        </nav>

        <article className="playbook-detail" key={active.id}>
          <header>
            <div>
              <small>{active.id} · {active.citation}</small>
              <h3>{active.title}</h3>
              <p>{active.trigger}</p>
            </div>
            <span className={`sev-badge sev-${active.severity.toLowerCase()}`}>{active.severity}</span>
          </header>
          <div className="playbook-meta">
            <span><Timer size={13} />{active.duration}</span>
            <span><Users size={13} />{active.roles.join(" · ")}</span>
            <span><CheckCircle2 size={13} />{done.length} of {active.steps.length} steps</span>
          </div>
          <div className="playbook-track"><i style={{ width: `${(done.length / active.steps.length) * 100}%` }} /></div>
          <ol className="playbook-steps">
            {active.steps.map((step, index) => (
              <li key={step}>
                <label>
                  <input type="checkbox" checked={done.includes(index)} onChange={() => toggleStep(index)} />
                  <span className="step-number">{String(index + 1).padStart(2, "0")}</span>
                  <span className={done.includes(index) ? "step-text done" : "step-text"}>{step}</span>
                </label>
              </li>
            ))}
          </ol>
          <footer>
            <button onClick={resetRun} disabled={!done.length}><RotateCcw size={13} />Reset checklist</button>
            <span>{done.length === active.steps.length ? "All steps complete" : "Progress is saved on this workstation"}</span>
          </footer>
        </article>
      </div>
    </div>
  );
}

function AuditView({ events, loaded, connected }: { events: RuntimeState["audit"]; loaded: boolean; connected: boolean }) {
  const [query, setQuery] = useState("");
  const [actor, setActor] = useState("ALL");
  const needle = query.trim().toLowerCase();

  const actors = ["ALL", ...new Set(events.map(e => e.actor))];
  const filtered = [...events].reverse().filter(e => {
    if (actor !== "ALL" && e.actor !== actor) return false;
    if (!needle) return true;
    return [e.entityId, e.eventType, e.detail, e.actor].some(v => v?.toLowerCase().includes(needle));
  });

  return (
    <div className="module-inner">
      <ModuleHead
        title="Audit trail"
        copy="Every automated fusion event and human decision, in order, across all incidents. Nothing here can be edited or deleted."
        meta={`${filtered.length} of ${events.length} events`}
      />
      <div className="module-toolbar">
        <ModuleSearch value={query} onChange={setQuery} placeholder="Search events, incidents, details…" label="Search audit trail" />
        <div className="filter-chips" role="group" aria-label="Filter by actor">
          {actors.map(a => (
            <button key={a} className={actor === a ? "active" : ""} aria-pressed={actor === a} onClick={() => setActor(a)}>
              {a === "ALL" ? "All actors" : a === "MOSAIC" ? "System" : a.toLowerCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="ledger audit-ledger">
        <header><span>Time</span><span>Entity</span><span>Event</span><span>Actor</span></header>
        {filtered.map(e => (
          <div key={e.id}>
            <time>{timeFormat.format(new Date(e.time))}</time>
            <b>{e.entityId}</b>
            <span className="ledger-text"><b>{e.eventType.replaceAll("_", " ")}</b><small>{e.detail}</small></span>
            <em className={e.actor === "MOSAIC" ? "system" : ""}><ShieldCheck size={11} />{e.actor}</em>
          </div>
        ))}
        {!filtered.length && <Empty text={!connected ? "Audit trail is temporarily unavailable" : !loaded ? "Loading audit trail" : events.length ? "Nothing matches this filter" : "Actions will be recorded here as they happen"} />}
      </div>
    </div>
  );
}

function SubmissionReview({
  submission, busy, onClose, onRefresh, setBusy, setError, onFused
}: {
  submission: IntakeSubmission;
  busy: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  setBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  onFused: (incidentId: string) => void;
}) {
  const extraction = submission.extraction;
  const locationDetails = submission.locationDetails || extraction?.locationDetails;
  const [rejectReason, setRejectReason] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNotice, setReplyNotice] = useState("");
  const [approving, setApproving] = useState(false);
  const dialogRef = useModalA11y<HTMLElement>(true, onClose);

  async function sendReply() {
    setReplyBusy(true);
    setReplyNotice("");
    setError("");
    try {
      const response = await fetch(`/api/intake-submissions/${submission.id}/reply`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: replyText.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Reply failed");
      setReplyText("");
      setReplyNotice(result.note || "Reply sent.");
      await onRefresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Reply failed");
    } finally { setReplyBusy(false); }
  }

  async function action(kind: "retry" | "reject", body: object = {}) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/intake-submissions/${submission.id}/${kind}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `${kind} failed`);
      await onRefresh();
      if (kind === "reject") onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Operation failed");
    } finally { setBusy(false); }
  }

  async function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setApproving(true);
    setError("");
    try {
      const form = new FormData(event.currentTarget);
      const list = (name: string) => String(form.get(name) || "").split("\n").map(value => value.trim()).filter(Boolean);
      const optionalNumber = (name: string) => String(form.get(name) || "").trim() === "" ? null : Number(form.get(name));
      const response = await fetch(`/api/intake-submissions/${submission.id}/approve`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incidentType: form.get("incidentType"), summary: form.get("summary"), translatedText: form.get("translatedText"),
          location: form.get("location"), landmark: form.get("landmark"), lat: Number(form.get("lat")), lon: Number(form.get("lon")),
          victimMin: optionalNumber("victimMin"), victimMax: optionalNumber("victimMax"), hazards: list("hazards"),
          accessProblems: list("accessProblems"), extractionNotes: list("extractionNotes"),
          facility: form.get("facility"), floor: form.get("floor"), room: form.get("room"), entrance: form.get("entrance")
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Approval failed");
      await onRefresh();
      onFused(result.incident.id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Approval failed");
    } finally {
      setApproving(false);
      setBusy(false);
    }
  }

  return (
    <div className="intake-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section ref={dialogRef} tabIndex={-1} className="submission-review" role="dialog" aria-modal="true" aria-label={`Review ${submission.id}`}>
        <header>
          <div><MessageSquareText /><span><small>PUBLIC REPORT · {submission.status.replace("_", " ")}</small><b>{submission.id}</b></span></div>
          <button onClick={onClose} aria-label="Close review"><X /></button>
        </header>
        <div className="review-scroll">
          <section className="source-evidence">
            <div><small>ORIGINAL REPORT</small><p>{submission.rawText || "No written report"}</p></div>
            {submission.transcript && <div><small>VOICE TRANSCRIPT</small><p>{submission.transcript}</p></div>}
            <dl>
              <div><dt>Received</dt><dd>{new Date(submission.createdAt).toLocaleString()}</dd></div>
              <div><dt>Channel</dt><dd>{submission.channel}</dd></div>
              <div><dt>Callback</dt><dd>{submission.contactPhone || "Not provided"}</dd></div>
              <div><dt>Location source</dt><dd>{submission.locationSource || "Unresolved"}</dd></div>
            </dl>
            <LocationDetailsCard details={locationDetails} />
            {submission.media.map(media => {
              const src = `/api/intake-media?submission=${encodeURIComponent(submission.id)}&slot=${media.slot}`;
              if (media.kind === "PHOTO") return <img key={media.slot} src={src} alt="Submitted scene evidence" />;
              return <audio key={media.slot} controls src={src} />;
            })}
            {submission.error && <div className="review-failure" role="alert"><AlertTriangle />{submission.error}</div>}
          </section>
          {extraction ? (
            <form id="submission-review-form" className="review-fields" onSubmit={approve}>
              <label className="wide"><span>SUMMARY</span><textarea name="summary" required defaultValue={extraction.summary} /></label>
              <label className="wide"><span>ENGLISH TRANSLATION</span><textarea name="translatedText" defaultValue={extraction.translatedText} /></label>
              <label><span>INCIDENT TYPE</span><select name="incidentType" defaultValue={extraction.incidentType}>{Object.keys(typeIcons).map(type => <option key={type}>{type}</option>)}</select></label>
              <label><span>LOCATION</span><input name="location" required defaultValue={extraction.location || submission.locationText} /></label>
              <label><span>LANDMARK</span><input name="landmark" defaultValue={extraction.landmark} /></label>
              <label><span>BUILDING</span><input name="facility" defaultValue={locationDetails?.facilityName || ""} placeholder="Campus building or code" /></label>
              <label><span>FLOOR</span><input name="floor" defaultValue={locationDetails?.floor || ""} /></label>
              <label><span>ROOM</span><input name="room" defaultValue={locationDetails?.room || ""} /></label>
              <label><span>ENTRANCE</span><input name="entrance" defaultValue={locationDetails?.entranceName || ""} /></label>
              <label><span>VICTIMS MIN</span><input name="victimMin" type="number" min="0" defaultValue={extraction.victims?.[0]} /></label>
              <label><span>VICTIMS MAX</span><input name="victimMax" type="number" min="0" defaultValue={extraction.victims?.[1]} /></label>
              <label><span>LATITUDE</span><input name="lat" type="number" step="any" required defaultValue={submission.lat} /></label>
              <label><span>LONGITUDE</span><input name="lon" type="number" step="any" required defaultValue={submission.lon} /></label>
              <label className="wide"><span>HAZARDS · ONE PER LINE</span><textarea name="hazards" defaultValue={extraction.hazards.join("\n")} /></label>
              <label className="wide"><span>ACCESS PROBLEMS · ONE PER LINE</span><textarea name="accessProblems" defaultValue={extraction.accessProblems.join("\n")} /></label>
              <label className="wide"><span>EXTRACTION NOTES</span><textarea name="extractionNotes" defaultValue={extraction.extractionNotes.join("\n")} /></label>
            </form>
          ) : <div className="processing-placeholder"><Radio /><b>{submission.status === "PROCESSING" ? "MOSAIC is analyzing this report" : "No structured extraction is available"}</b><p>Retry processing or reject the report with a reason.</p></div>}
          <section className="reporter-reply">
            <header><Languages /><b>Reply to reporter</b>{extraction?.sourceLanguage && extraction.sourceLanguage !== "English" && <small>Sent in {extraction.sourceLanguage}</small>}</header>
            {!submission.contactPhone && <p className="reply-disabled-note">No callback number was provided, so a reply cannot be sent.</p>}
            {(submission.replies || []).map(reply => (
              <div key={reply.id} className="reply-item">
                <small>{reply.actor} · {new Date(reply.time).toLocaleTimeString()}</small>
                <p>{reply.message}</p>
                {reply.translated !== reply.message && <p className="reply-translated">{reply.translated}</p>}
              </div>
            ))}
            {submission.contactPhone && (
              <div className="reply-compose">
                <textarea
                  value={replyText}
                  onChange={event => setReplyText(event.target.value)}
                  maxLength={500}
                  rows={2}
                  aria-label="Reply message to reporter"
                  placeholder="Type a message for the reporter — it will be translated automatically and sent by SMS."
                />
                <button type="button" disabled={replyBusy || !replyText.trim()} onClick={sendReply}><Send />{replyBusy ? "Sending…" : "Send"}</button>
              </div>
            )}
            {replyNotice && <p className="reply-notice" aria-live="polite">{replyNotice}</p>}
          </section>
        </div>
        <footer>
          <div className="reject-control">
            <label className="sr-only" htmlFor={`reject-${submission.id}`}>Reason for rejection</label>
            <input id={`reject-${submission.id}`} value={rejectReason} onChange={event => setRejectReason(event.target.value)} placeholder="Reason (min 3 characters)" />
            {rejectReason.trim().length > 0 && rejectReason.trim().length < 3 && <small className="reject-hint">Add a bit more detail to reject.</small>}
            <button disabled={busy || rejectReason.trim().length < 3} onClick={() => action("reject", { reason: rejectReason })}>Reject</button>
          </div>
          <button disabled={busy} onClick={() => action("retry")}>Retry processing</button>
          {extraction && (
            <button
              className="approve-fuse"
              disabled={busy || approving}
              type="submit"
              form="submission-review-form"
              aria-busy={approving}
            >
              {approving ? <span className="button-spinner" aria-hidden="true" /> : <Check />}
              <span>{approving ? "Approving…" : "Approve and fuse"}</span>
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function IntakeModal({
  onClose,
  onCreated
}: {
  onClose: () => void;
  onCreated: (v: { incident: Incident }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialogRef = useModalA11y<HTMLFormElement>(true, onClose);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const form = new FormData(e.currentTarget);
      let response: Response;
      if (file) {
        form.set("file", file);
        response = await fetch("/api/reports/media", { method: "POST", body: form });
      } else {
        const victims = String(form.get("victims") || "").split("-").map(Number);
        response = await fetch("/api/reports/text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: form.get("text"),
            translation: form.get("translation") || undefined,
            type: form.get("type"),
            kind: form.get("kind"),
            language: form.get("language"),
            location: form.get("location"),
            landmark: form.get("landmark"),
            victims: victims.length === 2 && victims.every(Number.isFinite) ? victims : undefined,
            lat: Number(form.get("lat")),
            lon: Number(form.get("lon"))
          })
        });
      }
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Report could not be ingested");
        return;
      }
      onCreated(data);
    } catch {
      setError("Backend unreachable — report was not ingested");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="intake-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form ref={dialogRef} tabIndex={-1} className="real-intake" onSubmit={submit} role="dialog" aria-modal="true" aria-label="New evidence report">
        <header>
          <div>
            <Upload />
            <span><small>LIVE INGESTION</small><b>New evidence report</b></span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close intake"><X /></button>
        </header>
        <div className="intake-fields">
          <label className="wide">
            <span>ORIGINAL REPORT *</span>
            <textarea name="text" required minLength={3} placeholder="Enter transcript, message, or responder observation…" data-autofocus />
          </label>
          <label className="wide">
            <span>ENGLISH TRANSLATION <em>optional</em></span>
            <textarea name="translation" placeholder="Provide when the original is not in English…" />
          </label>
          <label>
            <span>HAZARD TYPE *</span>
            <select name="type">
              <option>EARTHQUAKE</option><option>WILDFIRE</option><option>SEVERE STORM</option>
              <option>FLOOD</option><option>VOLCANO</option><option>HAZMAT</option>
              <option>STRUCTURAL COLLAPSE</option><option>URBAN FIRE</option><option>RESCUE</option><option>OTHER</option>
            </select>
          </label>
          <label>
            <span>SOURCE *</span>
            <select name="kind">
              <option>FIELD</option><option>SMS</option><option>911</option><option>VOICE</option><option>PHOTO</option>
            </select>
          </label>
          <label><span>LANGUAGE *</span><input name="language" defaultValue="English" required autoComplete="off" /></label>
          <label><span>LOCATION *</span><input name="location" required placeholder="City, region…" autoComplete="off" /></label>
          <label><span>LANDMARK</span><input name="landmark" placeholder="Nearby landmark…" autoComplete="off" /></label>
          <label><span>VICTIM RANGE</span><input name="victims" pattern="[0-9]+-[0-9]+" placeholder="8-12" autoComplete="off" /></label>
          <label><span>LATITUDE *</span><input name="lat" type="number" step="any" min="-90" max="90" placeholder="e.g. 47.6553" required /></label>
          <label><span>LONGITUDE *</span><input name="lon" type="number" step="any" min="-180" max="180" placeholder="e.g. -122.3035" required /></label>
          <label className="wide upload-field">
            <span>MEDIA EVIDENCE <em>optional · max 15&nbsp;MB</em></span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/mp4,application/pdf"
              onChange={e => setFile(e.target.files?.[0] || null)}
            />
            {file && <b>{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</b>}
          </label>
          {error && <div className="intake-error wide" role="alert"><AlertTriangle />{error}</div>}
        </div>
        <footer>
          <button type="button" onClick={onClose}>CANCEL</button>
          <button disabled={busy} type="submit"><Radio />{busy ? "INGESTING…" : "INGEST REPORT"}</button>
        </footer>
      </form>
    </div>
  );
}
