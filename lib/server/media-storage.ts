import { promises as fs } from "node:fs";
import path from "node:path";
import { getSupabaseAdmin, hasSupabase } from "./supabase";

export const REPORT_MEDIA_BUCKET = "report-media";

function localPath(objectPath: string) {
  const safe = objectPath.split("/").map(part => path.basename(part)).join("/");
  return path.join(process.cwd(), "data", "report-media", safe);
}

export async function createUploadTarget(objectPath: string, localUploadUrl?: string) {
  if (hasSupabase()) {
    const admin = getSupabaseAdmin()!;
    const { data, error } = await admin.storage.from(REPORT_MEDIA_BUCKET).createSignedUploadUrl(objectPath);
    if (error) throw error;
    return { mode: "supabase" as const, path: objectPath, token: data.token };
  }
  return { mode: "local" as const, path: objectPath, uploadUrl: localUploadUrl || `/api/public-reports/upload?path=${encodeURIComponent(objectPath)}` };
}

export async function writeMedia(objectPath: string, bytes: Uint8Array, contentType: string) {
  if (hasSupabase()) {
    const { error } = await getSupabaseAdmin()!.storage.from(REPORT_MEDIA_BUCKET).upload(objectPath, bytes, {
      contentType,
      upsert: true
    });
    if (error) throw error;
    return;
  }
  const filePath = localPath(objectPath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, bytes);
}

export async function readMedia(objectPath: string) {
  if (hasSupabase()) {
    const { data, error } = await getSupabaseAdmin()!.storage.from(REPORT_MEDIA_BUCKET).download(objectPath);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  }
  return new Uint8Array(await fs.readFile(localPath(objectPath)));
}

export async function mediaExists(objectPath: string) {
  try {
    await readMedia(objectPath);
    return true;
  } catch {
    return false;
  }
}

export async function getSignedMediaUrl(objectPath: string) {
  if (hasSupabase()) {
    const { data, error } = await getSupabaseAdmin()!.storage.from(REPORT_MEDIA_BUCKET).createSignedUrl(objectPath, 900);
    if (error) throw error;
    return data.signedUrl;
  }
  return `/api/intake-media?path=${encodeURIComponent(objectPath)}`;
}
