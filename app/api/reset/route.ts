import { NextResponse } from "next/server";
import { emptyState, writeState } from "@/lib/server/store";
import { requireOperator } from "@/lib/server/auth";

export async function POST() {
  try {
    await requireOperator();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const state = emptyState();
  await writeState(state);
  return NextResponse.json(state);
}
