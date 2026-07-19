import { NextResponse } from "next/server";
import { readState } from "@/lib/server/store";
import { requireOperator } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const operator = await requireOperator();
    return NextResponse.json(await readState(operator.workspace.id), { headers:{"Cache-Control":"no-store"} });
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}
