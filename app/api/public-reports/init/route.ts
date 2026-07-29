import { NextRequest, NextResponse } from "next/server";
import { publicReportInitSchema } from "@/lib/validation";
import { mutateState } from "@/lib/server/store";
import { createUploadTarget } from "@/lib/server/media-storage";
import { rateLimiter } from "@/lib/server/rate-limit";
import type { IntakeSubmission } from "@/lib/server-types";
import { inferWorkspaceForPublicReport, isCampusWorkspace, isOnCampus, resolveLocationDetails } from "@/lib/workspaces";

const rateLimited = rateLimiter(10, 60 * 60 * 1000);

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (rateLimited(ip)) return NextResponse.json({ error: "Too many reports from this connection. Try again later." }, { status: 429 });
    const input = publicReportInitSchema.parse(await request.json());
    const workspaceId = inferWorkspaceForPublicReport({
      workspaceSlug: input.workspaceSlug,
      text: input.text,
      locationText: input.locationText,
      lat: input.lat,
      lon: input.lon
    });
    const id = `MR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const kindBySlot = { photo: "PHOTO", audio: "AUDIO" } as const;
    const media = input.media.map(item => ({
      slot: item.slot,
      kind: kindBySlot[item.slot],
      name: item.name,
      contentType: item.contentType,
      size: item.size,
      path: `${workspaceId}/${id}/${item.slot}-${item.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    }));
    const locationDetails = resolveLocationDetails({
      workspaceId,
      facilityId: input.facilityId,
      text: input.text,
      locationText: input.locationText,
      lat: input.lat,
      lon: input.lon
    });
    const acceptedLat = locationDetails?.lat ?? (!isCampusWorkspace(workspaceId) || isOnCampus(workspaceId, input.lat, input.lon) ? input.lat : undefined);
    const acceptedLon = locationDetails?.lon ?? (!isCampusWorkspace(workspaceId) || isOnCampus(workspaceId, input.lat, input.lon) ? input.lon : undefined);
    const submission: IntakeSubmission = {
      workspaceId,
      id, channel: "WEB", status: "RECEIVED", createdAt: now, updatedAt: now,
      rawText: input.text, transcript: input.voiceTranscript, contactPhone: input.contactPhone, locationText: input.locationText,
      lat: acceptedLat, lon: acceptedLon,
      locationSource: locationDetails?.lat !== undefined ? "OPERATOR" : acceptedLat !== undefined ? "DEVICE" : undefined,
      media,
      locationDetails
    };
    await mutateState(workspaceId, state => {
      state.submissions.unshift(submission);
      state.audit.push({
        id: crypto.randomUUID(), time: now, entityId: id, actor: "PUBLIC",
        eventType: "PUBLIC_REPORT_RECEIVED", detail: `Web report received with ${media.length} media item(s)`
      });
    });
    const uploadTargets = await Promise.all(media.map(async item => ({
      slot: item.slot,
      ...(await createUploadTarget(item.path, `/api/public-reports/${encodeURIComponent(id)}/media/${item.slot}`))
    })));
    return NextResponse.json({ submissionId: id, receivedAt: now, status: "RECEIVED", uploadTargets }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Invalid report";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
