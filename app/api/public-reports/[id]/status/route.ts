import { NextRequest, NextResponse } from "next/server";
import { readState, workspaceIdForSubmission } from "@/lib/server/store";
import { rateLimiter } from "@/lib/server/rate-limit";

const rateLimited = rateLimiter(30, 60 * 60 * 1000);

const statusCopy: Record<string, string> = {
  RECEIVED: "Received — waiting to be analyzed.",
  PROCESSING: "Being analyzed by the command center.",
  NEEDS_REVIEW: "An operator is reviewing this report.",
  FUSED: "Attached to an active incident.",
  REJECTED: "Not entered into the operational picture.",
  FAILED: "Automatic analysis failed — an operator will review it manually."
};

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many status checks from this connection. Try again later." }, { status: 429 });

  const { id } = await params;
  const workspaceId = await workspaceIdForSubmission(id);
  const state = await readState(workspaceId);
  const submission = state.submissions.find(item => item.id === id);
  if (!submission) return NextResponse.json({ error: "No report found for that receipt ID" }, { status: 404 });

  const incident = submission.incidentId ? state.incidents.find(item => item.id === submission.incidentId) : undefined;

  return NextResponse.json({
    submissionId: submission.id,
    workspaceId,
    channel: submission.channel,
    status: submission.status,
    statusCopy: statusCopy[submission.status] || "",
    createdAt: submission.createdAt,
    updatedAt: submission.updatedAt,
    rawText: submission.rawText,
    transcript: submission.transcript,
    locationText: submission.locationText,
    understood: submission.extraction
      ? { summary: submission.extraction.summary, incidentType: submission.extraction.incidentType, location: submission.extraction.location }
      : null,
    error: submission.status === "FAILED" || submission.status === "REJECTED" ? submission.error : undefined,
    incident: incident ? { id: incident.id, type: incident.type, priority: incident.priority, status: incident.status } : null,
    canFollowUp: !["REJECTED"].includes(submission.status),
    replies: (submission.replies || []).map(reply => ({ time: reply.time, message: reply.translated, language: reply.language })),
    followUps: (submission.followUps || []).map(item => ({ time: item.time, text: item.text }))
  });
}
