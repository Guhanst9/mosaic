import { NextResponse } from "next/server";
import { mutateState } from "@/lib/server/store";
import { syncFeeds } from "@/lib/server/feeds";
import { requireOperator } from "@/lib/server/auth";

export const runtime = "nodejs";

export async function POST() {
  try {
    const operator = await requireOperator();
    const result = await mutateState(operator.workspace.id, async state => {
      const summary = await syncFeeds(state);
      return { ...summary, state };
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Feed sync failed" },
      { status: error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 502 }
    );
  }
}
