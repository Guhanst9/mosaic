import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { processSubmission } from "@/lib/server/intake";
import { rateLimiter } from "@/lib/server/rate-limit";
import { mutateState, workspaceIdForSubmission } from "@/lib/server/store";

const bodySchema = z.object({ text: z.string().trim().min(3).max(2000) });
const rateLimitedByIp = rateLimiter(10, 60 * 60 * 1000);
const rateLimitedBySubmission = rateLimiter(5, 60 * 60 * 1000);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const { id } = await params;
    const workspaceId = await workspaceIdForSubmission(id);
    if (rateLimitedByIp(ip) || rateLimitedBySubmission(id)) {
      return NextResponse.json({ error: "Too many updates from this connection. Try again later." }, { status: 429 });
    }
    const { text } = bodySchema.parse(await request.json());
    const now = new Date().toISOString();

    const outcome = await mutateState(workspaceId, state => {
      const submission = state.submissions.find(item => item.id === id);
      if (!submission) throw new Error("No report found for that receipt ID");
      if (submission.status === "REJECTED") {
        throw new Error("This report was closed and can no longer be updated. Send a new report if the situation continues.");
      }

      submission.followUps = [...(submission.followUps || []), { id: crypto.randomUUID(), time: now, text }];
      submission.updatedAt = now;

      // Already fused — evidence already shaped the incident's confidence and
      // location, so don't silently rewrite it. Land the update on the
      // incident's audit trail instead, visible to the operator immediately.
      if (submission.status === "FUSED" && submission.incidentId) {
        state.audit.push({
          id: crypto.randomUUID(), time: now, entityId: submission.incidentId, actor: "PUBLIC",
          eventType: "PUBLIC_FOLLOWUP_RECEIVED", detail: `Reporter update on ${submission.id}: ${text.slice(0, 200)}`
        });
        return { reprocess: false };
      }

      // Not yet fused — fold the update into the raw text and re-run the full
      // extraction/fusion pipeline, same as a first-time submission.
      submission.rawText = [submission.rawText, `[Update ${now}] ${text}`].filter(Boolean).join("\n\n");
      submission.status = "RECEIVED";
      state.audit.push({
        id: crypto.randomUUID(), time: now, entityId: id, actor: "PUBLIC",
        eventType: "PUBLIC_FOLLOWUP_RECEIVED", detail: `Reporter update queued for re-analysis: ${text.slice(0, 200)}`
      });
      return { reprocess: true };
    });

    if (outcome.reprocess) after(() => processSubmission(id, workspaceId));
    return NextResponse.json({ ok: true, reprocessing: outcome.reprocess });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Update failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
