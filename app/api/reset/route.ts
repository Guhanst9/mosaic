import { NextResponse } from "next/server";
import { emptyState, writeState } from "@/lib/server/store";
import { requireOperator } from "@/lib/server/auth";

export async function POST() {
  let operator: Awaited<ReturnType<typeof requireOperator>>;
  try {
    operator = await requireOperator();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const state = emptyState(operator.workspace.id);
  await writeState(operator.workspace.id, state);
  return NextResponse.json(state);
}
