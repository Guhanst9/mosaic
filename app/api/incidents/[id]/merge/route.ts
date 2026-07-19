import { NextRequest, NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { mergeIncidents } from "@/lib/server/engine";
import { requireOperator } from "@/lib/server/auth";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const body = await request.json();
    return NextResponse.json(
      await mutateState(operator.workspace.id, state => mergeIncidents(state, id, body.sourceId, operator.email))
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Merge failed" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400 }
    );
  }
}
