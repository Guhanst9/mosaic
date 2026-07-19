import { after, NextResponse } from "next/server";
import { requireOperator } from "@/lib/server/auth";
import { processSubmission } from "@/lib/server/intake";
import { mutateState } from "@/lib/server/store";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    await mutateState(operator.workspace.id, state => {
      const item = state.submissions.find(submission => submission.id === id);
      if (!item) throw new Error("Submission not found");
      item.status = "RECEIVED";
      item.error = undefined;
      item.updatedAt = new Date().toISOString();
      state.audit.push({
        id: crypto.randomUUID(), time: item.updatedAt, entityId: id, actor: operator.email,
        eventType: "PUBLIC_REPORT_RETRY", detail: "Operator requested processing retry"
      });
    });
    after(() => processSubmission(id, operator.workspace.id));
    return NextResponse.json({ ok: true, status: "RECEIVED" }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Retry failed";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
