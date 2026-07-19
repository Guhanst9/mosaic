import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOperator } from "@/lib/server/auth";
import { mutateState } from "@/lib/server/store";

const schema = z.object({ reason: z.string().trim().min(3).max(500) });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const { reason } = schema.parse(await request.json());
    await mutateState(operator.workspace.id, state => {
      const item = state.submissions.find(submission => submission.id === id);
      if (!item) throw new Error("Submission not found");
      item.status = "REJECTED";
      item.error = reason;
      item.updatedAt = new Date().toISOString();
      state.audit.push({
        id: crypto.randomUUID(), time: item.updatedAt, entityId: id, actor: operator.email,
        eventType: "PUBLIC_REPORT_REJECTED", detail: reason
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Rejection failed";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
