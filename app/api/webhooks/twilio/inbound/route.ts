import { after } from "next/server";
import type { IntakeSubmission } from "@/lib/server-types";
import { mutateState, readState } from "@/lib/server/store";
import { processSubmission } from "@/lib/server/intake";
import { writeMedia } from "@/lib/server/media-storage";
import { validateTwilioSignature } from "@/lib/server/twilio-signature";
import { inferWorkspaceForInboundSms, resolveLocationDetails } from "@/lib/workspaces";

export const runtime = "nodejs";
export const maxDuration = 120;

function xml(value: string) {
  return value.replace(/[<>&'\"]/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[char]!);
}

function inboundWebhookUrl(request: Request) {
  return `${(process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "")}/api/webhooks/twilio/inbound`;
}

export async function GET(request: Request) {
  return Response.json({
    ok: true,
    purpose: "Twilio SMS/MMS inbound webhook health check. Configure this URL in Twilio as POST; browser GET is only for setup verification.",
    webhookUrl: inboundWebhookUrl(request),
    method: "POST",
    configured: {
      accountSid: Boolean(process.env.TWILIO_ACCOUNT_SID),
      authToken: Boolean(process.env.TWILIO_AUTH_TOKEN),
      fromNumber: Boolean(process.env.TWILIO_FROM_NUMBER),
      acknowledgementSms: process.env.TWILIO_SEND_ACK === "true"
    }
  });
}

export async function POST(request: Request) {
  const form = await request.formData();
  const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  const signature = request.headers.get("x-twilio-signature") || "";
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const publicUrl = inboundWebhookUrl(request);
  if (!authToken || !validateTwilioSignature(authToken, signature, publicUrl, params)) {
    return new Response("Invalid signature", { status: 403 });
  }

  const sid = params.MessageSid || params.SmsMessageSid;
  if (!sid) return new Response("Missing MessageSid", { status: 400 });
  const workspaceId = inferWorkspaceForInboundSms({ to: params.To, text: params.Body || "" });
  const existingState = await readState(workspaceId);
  const duplicate = existingState.submissions.find(item => item.externalId === `twilio:${sid}`);
  const id = duplicate?.id || `MR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const count = Math.min(Number(params.NumMedia || 0), 2);
  const seenSlots = new Set<string>();
  const media = Array.from({ length: count }).flatMap((_, index) => {
    const contentType = params[`MediaContentType${index}`] || "application/octet-stream";
    const slot = contentType.startsWith("image/") ? "photo" as const
      : contentType.startsWith("audio/") ? "audio" as const
      : null;
    if (!slot || seenSlots.has(slot)) return [];
    seenSlots.add(slot);
    const kindBySlot = { photo: "PHOTO", audio: "AUDIO" } as const;
    const extension = contentType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
    return [{
      slot,
      kind: kindBySlot[slot],
      name: `twilio-${index}.${extension}`,
      contentType,
      size: 0,
      path: `${workspaceId}/${id}/${slot}-twilio-${index}.${extension}`,
      remoteUrl: params[`MediaUrl${index}`]
    }];
  });
  const locationDetails = resolveLocationDetails({ workspaceId, text: params.Body || "", locationText: params.Body || "" });
  const submission: IntakeSubmission = {
    workspaceId,
    id, channel: "SMS", status: "RECEIVED", createdAt: now, updatedAt: now,
    rawText: params.Body || "", contactPhone: params.From, media: media.map(({ remoteUrl: _, ...item }) => item),
    externalId: `twilio:${sid}`,
    locationDetails
  };
  const created = duplicate ? false : await mutateState(workspaceId, state => {
    if (state.submissions.some(item => item.externalId === submission.externalId)) return false;
    state.submissions.unshift(submission);
    state.audit.push({
      id: crypto.randomUUID(), time: now, entityId: id, actor: "TWILIO",
      eventType: "PUBLIC_REPORT_RECEIVED", detail: `SMS/MMS received with ${media.length} supported media item(s)`
    });
    return true;
  });

  if (created) {
    after(async () => {
      try {
        const authorization = `Basic ${Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${authToken}`).toString("base64")}`;
        for (const item of media) {
          if (!item.remoteUrl) continue;
          const response = await fetch(item.remoteUrl, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw new Error(`Twilio media responded ${response.status}`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > 15 * 1024 * 1024) throw new Error("Twilio media exceeds 15 MB");
          await writeMedia(item.path, bytes, item.contentType);
        }
        await processSubmission(id, workspaceId);
      } catch (error) {
        await mutateState(workspaceId, state => {
          const current = state.submissions.find(item => item.id === id);
          if (!current) return;
          current.status = "FAILED";
          current.error = error instanceof Error ? error.message : "SMS processing failed";
          current.updatedAt = new Date().toISOString();
        });
      }
    });
  }

  // Never answer an inbound emergency SMS with a silent <Response/>. The 911 safety line
  // always goes back; the descriptive receipt is opt-out for accounts that must stay quiet.
  const safety = "If anyone is in immediate danger, call 911.";
  const suppressReceipt = process.env.TWILIO_SUPPRESS_ACK === "true" || process.env.TWILIO_SEND_ACK === "false";
  const reply = suppressReceipt ? safety : `MOSAIC received report ${id}. ${safety}`;
  const body = `<Response><Message>${xml(reply)}</Message></Response>`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/xml" } });
}
