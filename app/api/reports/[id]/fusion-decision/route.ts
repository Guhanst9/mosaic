import { NextRequest, NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { resolveFusionReview } from "@/lib/server/engine";
import { requireOperator } from "@/lib/server/auth";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const body = await request.json();
    if (typeof body.accept !== "boolean") throw new Error("accept must be boolean");
    return NextResponse.json(
      await mutateState(operator.workspace.id, state => resolveFusionReview(state, id, body.accept, operator.email))
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Review failed" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400 }
    );
  }
}
