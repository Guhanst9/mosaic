import { NextRequest, NextResponse } from "next/server";
import { transcribeAudioBytes, translateTranscriptToEnglish } from "@/lib/server/transcription";
import { getClientIp } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 120;

const allowedAudio = new Set(["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/webm", "audio/ogg"]);
const attempts = new Map<string, number[]>();

function rateLimited(ip: string) {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter(time => now - time < 60 * 60 * 1000);
  if (recent.length >= 12) return true;
  recent.push(now);
  attempts.set(ip, recent);
  return false;
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    if (rateLimited(ip)) return NextResponse.json({ error: "Too many transcription attempts. Try again later." }, { status: 429 });
    const form = await request.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File)) return NextResponse.json({ error: "A voice recording is required" }, { status: 400 });
    const contentType = audio.type.split(";")[0];
    if (!allowedAudio.has(contentType)) return NextResponse.json({ error: "This recording format is not supported" }, { status: 415 });
    if (!audio.size || audio.size > 15 * 1024 * 1024) return NextResponse.json({ error: "The voice note must be between 1 byte and 15 MB" }, { status: 413 });
    const originalTranscript = await transcribeAudioBytes(new Uint8Array(await audio.arrayBuffer()), audio.name, contentType);
    const englishTranscript = await translateTranscriptToEnglish(originalTranscript);
    // The reporter sees English, but the original-language transcript must remain
    // available to the operator as evidence.
    return NextResponse.json({ transcript: englishTranscript, originalTranscript });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Voice transcription failed";
    return NextResponse.json({ error: message }, { status: message.includes("OPENAI_API_KEY") ? 503 : 502 });
  }
}
