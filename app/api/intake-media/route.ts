import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/server/auth";
import { getSignedMediaUrl, readMedia } from "@/lib/server/media-storage";
import { readState } from "@/lib/server/store";
import { hasSupabase } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const operator = await requireOperator();
    const submissionId = request.nextUrl.searchParams.get("submission");
    const slot = request.nextUrl.searchParams.get("slot");
    const state = await readState(operator.workspace.id);
    const media = state.submissions.find(item => item.id === submissionId)?.media.find(item => item.slot === slot);
    if (!media) return NextResponse.json({ error: "Evidence not found" }, { status: 404 });
    if (hasSupabase()) return NextResponse.redirect(await getSignedMediaUrl(media.path));
    const bytes = await readMedia(media.path);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": media.contentType,
        "Content-Disposition": `inline; filename="${media.name.replace(/[\"\r\n]/g, "_")}"`,
        "Cache-Control": "private, max-age=60"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evidence unavailable";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 500 });
  }
}
