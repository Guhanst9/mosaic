import { validateTwilioSignature } from "@/lib/server/twilio-signature";
import { escalateBlock, twimlResponse } from "@/lib/server/twiml";

export const runtime = "nodejs";
export const maxDuration = 30;

function baseUrl(request: Request) {
  return (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

/**
 * Inbound call entry point. Disclosure + a single deterministic escape (press 0, or a hard
 * keyword match) before any AI is involved; the open-ended conversation itself is handled turn
 * by turn in voice/gather, which runs a keyword safety net ahead of the AI on every turn.
 * Any timeout or unrecognized input here falls through to escalateBlock(), the fail-open default.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  const signature = request.headers.get("x-twilio-signature") || "";
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const publicUrl = `${baseUrl(request)}/api/webhooks/twilio/voice`;
  if (!authToken || !validateTwilioSignature(authToken, signature, publicUrl, params)) {
    return new Response("Invalid signature", { status: 403 });
  }

  const gatherUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/gather`;
  return twimlResponse(
    "<Response>" +
      `<Gather action="${gatherUrl}" method="POST" numDigits="1" timeout="6" input="dtmf speech" speechTimeout="auto" hints="report, status, operator, emergency, person">` +
        "<Say>This is MOSAIC's automated line. This is not 911. If you have an emergency, stay on the line to reach a person, or press 0 anytime. Otherwise, tell me what you need.</Say>" +
      "</Gather>" +
      escalateBlock() +
    "</Response>"
  );
}
