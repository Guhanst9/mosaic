import { NextRequest, NextResponse } from "next/server";
import { readState } from "@/lib/server/store";
import { writeMedia } from "@/lib/server/media-storage";
import { normalizeWorkspaceId } from "@/lib/workspaces";

export const runtime = "nodejs";

export async function PUT(request: NextRequest) {
  try {
    const objectPath = request.nextUrl.searchParams.get("path") || "";
    const workspaceId = normalizeWorkspaceId(objectPath.split("/")[0]);
    const state = await readState(workspaceId);
    const media = state.submissions.flatMap(item => item.media).find(item => item.path === objectPath);
    if (!media) return NextResponse.json({ error: "Unknown upload target" }, { status: 404 });
    const contentType = request.headers.get("content-type") || "";
    if (contentType !== media.contentType) return NextResponse.json({ error: "Media type mismatch" }, { status: 415 });
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > 15 * 1024 * 1024 || bytes.length !== media.size) {
      return NextResponse.json({ error: "Media size mismatch" }, { status: 413 });
    }
    await writeMedia(objectPath, bytes, contentType);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Upload failed" }, { status: 400 });
  }
}
