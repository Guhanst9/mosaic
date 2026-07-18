import { validateTwilioSignature } from "@/lib/server/twilio-signature";
import { escalateBlock, escapeXml, twimlResponse } from "@/lib/server/twiml";
import { MAX_VOICE_TURNS, requiresHumanEscalation, respondToCaller } from "@/lib/server/voice-agent";
import { clearVoiceHistory, getVoiceHistory, saveVoiceHistory, type VoiceTurn } from "@/lib/server/voice-session";

export const runtime = "nodejs";
export const maxDuration = 30;

function baseUrl(request: Request) {
  return (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

/**
 * Turn-based conversational IVR: the caller talks freely and MOSAIC's AI receptionist replies.
 * A deterministic keyword safety net runs on every turn BEFORE the AI ever sees the transcript —
 * clear danger or human-request language escalates immediately, bypassing the AI entirely. The AI
 * can also choose to escalate or hand off to the report recorder, but it never gets the final word
 * on "this is safe to keep automating" once the hard filter would have fired.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  const signature = request.headers.get("x-twilio-signature") || "";
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const publicUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/gather`;
  if (!authToken || !validateTwilioSignature(authToken, signature, publicUrl, params)) {
    return new Response("Invalid signature", { status: 403 });
  }

  const callSid = params.CallSid || "";
  const digits = params.Digits || "";
  const speech = params.SpeechResult || "";

  if (digits === "0" || requiresHumanEscalation(speech)) {
    if (callSid) await clearVoiceHistory(callSid).catch(() => undefined);
    return twimlResponse(`<Response>${escalateBlock()}</Response>`);
  }

  if (!speech.trim()) {
    // No usable input: fail open rather than loop silently.
    if (callSid) await clearVoiceHistory(callSid).catch(() => undefined);
    return twimlResponse(`<Response>${escalateBlock()}</Response>`);
  }

  const history: VoiceTurn[] = callSid ? await getVoiceHistory(callSid) : [];
  history.push({ role: "caller", text: speech });

  const callerTurns = history.filter(turn => turn.role === "caller").length;
  const { reply, action } = callerTurns > MAX_VOICE_TURNS
    ? { reply: "Let's connect you with a person to make sure this gets handled.", action: "escalate" as const }
    : await respondToCaller(history);

  history.push({ role: "assistant", text: reply });
  if (callSid) await saveVoiceHistory(callSid, history).catch(() => undefined);

  if (action === "escalate") {
    if (callSid) await clearVoiceHistory(callSid).catch(() => undefined);
    return twimlResponse(`<Response><Say>${escapeXml(reply)}</Say>${escalateBlock()}</Response>`);
  }

  if (action === "record_report") {
    const recordingUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/recording`;
    return twimlResponse(
      "<Response>" +
        `<Say>${escapeXml(reply)}</Say>` +
        `<Record action="${recordingUrl}" method="POST" maxLength="120" playBeep="true" trim="trim-silence"/>` +
        escalateBlock() +
      "</Response>"
    );
  }

  const gatherUrl = `${baseUrl(request)}/api/webhooks/twilio/voice/gather`;
  return twimlResponse(
    "<Response>" +
      `<Gather action="${gatherUrl}" method="POST" input="speech dtmf" numDigits="1" timeout="6" speechTimeout="auto">` +
        `<Say>${escapeXml(reply)}</Say>` +
      "</Gather>" +
      escalateBlock() +
    "</Response>"
  );
}
