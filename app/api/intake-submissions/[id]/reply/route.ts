import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOperator } from "@/lib/server/auth";
import { translateReply } from "@/lib/server/intake";
import { mutateState } from "@/lib/server/store";
import { sendSms } from "@/lib/server/twilio-send";
import type { ReporterReply } from "@/lib/server-types";

const replySchema = z.object({ message: z.string().trim().min(1).max(500) });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const { message } = replySchema.parse(await request.json());

    const submission = await mutateState(operator.workspace.id, state => state.submissions.find(item => item.id === id));
    if (!submission) throw new Error("Submission not found");
    if (!submission.contactPhone) throw new Error("This report has no callback number to reply to");

    const language = submission.extraction?.sourceLanguage || "English";
    const { translated, note } = await translateReply(message, language);
    await sendSms(submission.contactPhone, translated);

    const reply: ReporterReply = {
      id: crypto.randomUUID(),
      time: new Date().toISOString(),
      actor: operator.email,
      message,
      translated,
      language
    };
    await mutateState(operator.workspace.id, state => {
      const current = state.submissions.find(item => item.id === id);
      if (!current) return;
      current.replies = [...(current.replies || []), reply];
      current.updatedAt = reply.time;
      state.audit.push({
        id: crypto.randomUUID(), time: reply.time, entityId: id, actor: operator.email,
        eventType: "OPERATOR_REPLY_SENT",
        detail: `Reply sent to ${current.contactPhone} in ${language}${note ? ` (${note})` : ""}`
      });
    });
    return NextResponse.json({ ok: true, reply, note });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reply failed";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
