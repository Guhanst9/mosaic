import { NextRequest, NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { approveAction } from "@/lib/server/engine";
import { requireOperator } from "@/lib/server/auth";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await mutateState(operator.workspace.id, state => approveAction(state, id, operator.email)));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Approval failed" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 409 }
    );
  }
}
