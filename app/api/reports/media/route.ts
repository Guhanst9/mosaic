import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { reportInputSchema } from "@/lib/validation";
import type { Report } from "@/lib/types";
import { mutateState } from "@/lib/server/store";
import { ingest } from "@/lib/server/engine";
import { requireOperator } from "@/lib/server/auth";
import { resolveLocationDetails } from "@/lib/workspaces";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const allowed = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "application/pdf"
]);

export async function POST(request: NextRequest) {
  try {
    const operator = await requireOperator();
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "file exceeds 15 MB limit" }, { status: 413 });
    }
    if (!allowed.has(file.type)) {
      return NextResponse.json({ error: `unsupported media type: ${file.type}` }, { status: 415 });
    }

    const victims = String(form.get("victims") || "").split("-").map(Number);
    const parsed = reportInputSchema.parse({
      text: String(form.get("text") || ""),
      translation: String(form.get("translation") || "") || undefined,
      type: form.get("type"),
      kind: form.get("kind"),
      language: String(form.get("language") || "English"),
      location: form.get("location"),
      landmark: String(form.get("landmark") || "") || undefined,
      victims: victims.length === 2 && victims.every(Number.isFinite) ? victims : undefined,
      lat: Number(form.get("lat")),
      lon: Number(form.get("lon"))
    });

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const stored = `${Date.now()}-${safeName}`;
    const uploadDir = path.join(process.cwd(), "data", "uploads");
    await fs.mkdir(uploadDir, { recursive: true });
    await fs.writeFile(path.join(uploadDir, stored), Buffer.from(await file.arrayBuffer()));

    const reportedAt = new Date().toISOString();
    const locationDetails = resolveLocationDetails({
      workspaceId: operator.workspace.id,
      text: [parsed.text, parsed.location, parsed.landmark].filter(Boolean).join(" "),
      locationText: parsed.location,
      lat: parsed.lat,
      lon: parsed.lon
    });
    const report: Report = {
      id: `R-OP-${Date.now().toString(36).toUpperCase()}`,
      reportedAt,
      time: new Intl.DateTimeFormat("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(reportedAt)),
      kind: parsed.kind,
      language: parsed.language,
      original: parsed.text,
      translated: parsed.translation || parsed.text,
      type: parsed.type,
      incidentId: "",
      location: locationDetails?.facilityName || parsed.location,
      landmark: locationDetails?.facilityName || parsed.landmark || parsed.location,
      victims: parsed.victims,
      lat: locationDetails?.lat ?? parsed.lat,
      lon: locationDetails?.lon ?? parsed.lon,
      confidence: 0,
      contribution: `Operator-submitted ${file.type} evidence.`,
      status: "unverified",
      mediaUrl: `/api/media/${encodeURIComponent(stored)}`,
      mediaType: file.type,
      locationDetails
    };
    return NextResponse.json(await mutateState(operator.workspace.id, state => ingest(state, report)), { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid upload" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400 }
    );
  }
}
