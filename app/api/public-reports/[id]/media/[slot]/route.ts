import { NextRequest, NextResponse } from "next/server";
import { readState, workspaceIdForSubmission } from "@/lib/server/store";
import { writeMedia } from "@/lib/server/media-storage";

export const runtime = "nodejs";

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string; slot: string }> }) {
  try {
    const { id, slot } = await params;
    const workspaceId = await workspaceIdForSubmission(id);
    const state = await readState(workspaceId);
    const submission = state.submissions.find(item => item.id === id && item.channel === "WEB");
    const media = submission?.media.find(item => item.slot === slot);
    if (!media) return NextResponse.json({ error: "Unknown upload target" }, { status: 404 });
    const contentType = request.headers.get("content-type") || "";
    if (contentType !== media.contentType) return NextResponse.json({ error: "Media type mismatch" }, { status: 415 });
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > 15 * 1024 * 1024 || bytes.length !== media.size) {
      return NextResponse.json({ error: "Media size mismatch" }, { status: 413 });
    }
    await writeMedia(media.path, bytes, contentType);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Upload failed" }, { status: 400 });
  }
}
