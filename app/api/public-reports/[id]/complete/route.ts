import { after, NextResponse } from "next/server";
import { readState, workspaceIdForSubmission } from "@/lib/server/store";
import { mediaExists } from "@/lib/server/media-storage";
import { processSubmission } from "@/lib/server/intake";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const workspaceId = await workspaceIdForSubmission(id);
    const state = await readState(workspaceId);
    const submission = state.submissions.find(item => item.id === id && item.channel === "WEB");
    if (!submission) return NextResponse.json({ error: "Report not found" }, { status: 404 });
    if (["PROCESSING", "FUSED"].includes(submission.status)) {
      return NextResponse.json({ submissionId: id, receivedAt: submission.createdAt, status: submission.status }, { status: 202 });
    }
    const checks = await Promise.all(submission.media.map(item => mediaExists(item.path)));
    if (checks.some(exists => !exists)) return NextResponse.json({ error: "Finish uploading evidence before submission" }, { status: 409 });
    after(() => processSubmission(id, workspaceId));
    return NextResponse.json({ submissionId: id, receivedAt: submission.createdAt, status: "RECEIVED" }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not complete report" }, { status: 400 });
  }
}
