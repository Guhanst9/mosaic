import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { requireOperator } from "@/lib/server/auth";

export const runtime = "nodejs";

const contentTypes: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf"
};

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireOperator();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { name } = await params;
  // basename strips any path segments, so requests cannot escape the uploads directory.
  const safe = path.basename(name);
  const filePath = path.join(process.cwd(), "data", "uploads", safe);
  try {
    const bytes = await fs.readFile(filePath);
    const type = contentTypes[path.extname(safe).toLowerCase()] ?? "application/octet-stream";
    return new NextResponse(bytes, {
      headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" }
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
