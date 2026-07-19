import { after } from "next/server";
import type { IntakeSubmission } from "@/lib/server-types";
import { mutateState, readState } from "@/lib/server/store";
import { processSubmission } from "@/lib/server/intake";
import { writeMedia } from "@/lib/server/media-storage";
import { validateTwilioSignature } from "@/lib/server/twilio-signature";
import { twimlResponse } from "@/lib/server/twiml";
import { clearVoiceHistory } from "@/lib/server/voice-session";
import { DEFAULT_WORKSPACE_ID } from "@/lib/workspaces";

export const runtime = "nodejs";
export const maxDuration = 120;

function baseUrl(request: Request) {
  return (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

/**
 * Fires once the caller's voice report recording finishes (the AI receptionist in voice/gather
 * hands off here when action is "record_report"). The recording becomes a normal
 * IntakeSubmission (channel "VOICE") and goes through the same transcription + operator review
 * pipeline as an SMS voice note — nothing said on this call is ever acted on by the automated
 * line alone.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  const signature = request.headers.get("x-twilio-signature") || "";
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const publicUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/recording`;
  if (!authToken || !validateTwilioSignature(authToken, signature, publicUrl, params)) {
    return new Response("Invalid signature", { status: 403 });
  }

  const recordingSid = params.RecordingSid;
  const recordingUrl = params.RecordingUrl;
  if (!recordingSid || !recordingUrl) return new Response("Missing recording", { status: 400 });
  if (params.CallSid) await clearVoiceHistory(params.CallSid).catch(() => undefined);

  const externalId = `twilio:voice:${recordingSid}`;
  const workspaceId = DEFAULT_WORKSPACE_ID;
  const existingState = await readState(workspaceId);
  const duplicate = existingState.submissions.find(item => item.externalId === externalId);
  const id = duplicate?.id || `MR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const mediaPath = `${id}/audio-twilio-voice.mp3`;

  const submission: IntakeSubmission = {
    workspaceId,
    id, channel: "VOICE", status: "RECEIVED", createdAt: now, updatedAt: now,
    rawText: "", contactPhone: params.From,
    media: [{ slot: "audio", kind: "AUDIO", name: `twilio-voice-${recordingSid}.mp3`, contentType: "audio/mpeg", size: 0, path: mediaPath }],
    externalId
  };
  const created = duplicate ? false : await mutateState(workspaceId, state => {
    if (state.submissions.some(item => item.externalId === submission.externalId)) return false;
    state.submissions.unshift(submission);
    state.audit.push({
      id: crypto.randomUUID(), time: now, entityId: id, actor: "TWILIO",
      eventType: "PUBLIC_REPORT_RECEIVED", detail: `Voice message received via inbound call (${params.RecordingDuration || "unknown"}s)`
    });
    return true;
  });

  if (created) {
    after(async () => {
      try {
        const authorization = `Basic ${Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${authToken}`).toString("base64")}`;
        const response = await fetch(`${recordingUrl}.mp3`, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(`Twilio recording responded ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length > 15 * 1024 * 1024) throw new Error("Twilio recording exceeds 15 MB");
        await writeMedia(mediaPath, bytes, "audio/mpeg");
        await processSubmission(id, workspaceId);
      } catch (error) {
        await mutateState(workspaceId, state => {
          const current = state.submissions.find(item => item.id === id);
          if (!current) return;
          current.status = "FAILED";
          current.error = error instanceof Error ? error.message : "Voice call processing failed";
          current.updatedAt = new Date().toISOString();
        });
      }
    });
  }

  const gatherUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/gather`;
  return twimlResponse(
    "<Response>" +
      `<Say>Thank you. Your report has been received as ${id} and will be reviewed. If anyone is in immediate danger, please stay on the line to reach a person now, or hang up.</Say>` +
      `<Gather action="${gatherUrl}" method="POST" numDigits="1" timeout="4">` +
        "<Say>Press 0 to speak with a person now.</Say>" +
      "</Gather>" +
      "<Hangup/>" +
    "</Response>"
  );
}
