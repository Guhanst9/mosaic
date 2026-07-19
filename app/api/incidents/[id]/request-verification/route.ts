import { NextRequest, NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { requireOperator } from "@/lib/server/auth";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    await mutateState(operator.workspace.id, state =>
      state.audit.push({
        id: crypto.randomUUID(),
        time: new Date().toISOString(),
        entityId: id,
        actor: operator.email,
        eventType: "VERIFICATION_REQUESTED",
        detail: body.question || "Field verification requested for missing information"
      })
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: "Unauthorized" }, { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
