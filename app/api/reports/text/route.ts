import { NextRequest, NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { ingest } from "@/lib/server/engine";
import type { Report } from "@/lib/types";
import { reportInputSchema } from "@/lib/validation";
import { requireOperator } from "@/lib/server/auth";
import { resolveLocationDetails } from "@/lib/workspaces";

export async function POST(request: NextRequest) {
  try {
    const operator = await requireOperator();
    const body = reportInputSchema.parse(await request.json());
    const reportedAt = body.reportedAt ?? new Date().toISOString();
    const locationDetails = resolveLocationDetails({
      workspaceId: operator.workspace.id,
      text: [body.text, body.location, body.landmark].filter(Boolean).join(" "),
      locationText: body.location,
      lat: body.lat,
      lon: body.lon
    });
    const report: Report = {
      id: `R-OP-${Date.now().toString(36).toUpperCase()}`,
      reportedAt,
      time: new Intl.DateTimeFormat("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(reportedAt)),
      kind: body.kind,
      language: body.language || "English",
      original: body.text,
      translated: body.translation || body.text,
      type: body.type,
      incidentId: "",
      location: locationDetails?.facilityName || body.location,
      landmark: locationDetails?.facilityName || body.landmark || body.location,
      victims: body.victims,
      lat: locationDetails?.lat ?? body.lat,
      lon: locationDetails?.lon ?? body.lon,
      confidence: 0,
      contribution: "Submitted by an operator through live intake.",
      status: "unverified",
      locationDetails
    };
    return NextResponse.json(await mutateState(operator.workspace.id, state => ingest(state, report)), { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid request" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400 }
    );
  }
}
