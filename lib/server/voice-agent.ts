import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { getOpenAI } from "./intake";
import type { VoiceTurn } from "./voice-session";

// Hard safety net, checked before the AI ever sees the transcript. Any match here escalates
// immediately and unconditionally — the AI's own judgment is a second layer underneath this,
// never a replacement for it.
const EMERGENCY_PATTERN = /\b(emergency|help|fire|gun|shooting|shot|weapon|knife|bleed(ing)?|unconscious|can'?t breathe|cant breathe|dying|attack(ed)?|assault(ed)?|drowning|trapped|choking|overdose|stabbed|911)\b/i;
const HUMAN_REQUEST_PATTERN = /\b(operator|person|human|representative)\b/i;

export function requiresHumanEscalation(text: string) {
  return HUMAN_REQUEST_PATTERN.test(text) || EMERGENCY_PATTERN.test(text);
}

/** Caps a single call's AI turns so an open-ended conversation can't run away in time or cost. */
export const MAX_VOICE_TURNS = 6;

const turnSchema = z.object({
  reply: z.string(),
  action: z.enum(["continue", "record_report", "escalate"])
});

export type VoiceAgentAction = z.infer<typeof turnSchema>["action"];

/** Fallback used whenever OpenAI is unavailable or returns nothing usable — always escalates, never guesses. */
const escalateFallback = { reply: "I'm not able to help with that right now. Connecting you to a person.", action: "escalate" as const };

export async function respondToCaller(history: VoiceTurn[]): Promise<{ reply: string; action: VoiceAgentAction }> {
  const client = getOpenAI();
  if (!client) return escalateFallback;

  // The voice webhook must answer within Twilio's ~15s window. Any error, timeout, or empty
  // parse escalates to a person rather than crashing the route and dropping the caller.
  try {
    const response = await client.responses.parse(
      {
        model: process.env.OPENAI_EXTRACTION_MODEL || "gpt-5.6-luna",
        instructions: [
          "You are MOSAIC's automated phone receptionist for a public disaster and hazard reporting line. This is not 911.",
          "Speak in one or two short plain sentences suitable for text-to-speech. No lists, no markdown, no special characters.",
          "If the caller describes anything sounding like an ongoing emergency, immediate danger, injury, or distress, set action to escalate and tell them you are connecting them to a person now. Never try to handle an emergency yourself.",
          "If the caller wants to file a new report about a hazard or incident that is not an immediate emergency, set action to record_report and tell them to describe it after the tone.",
          "If the caller wants to check an existing report, tell them to reply to their original text message or visit the MOSAIC status page with their receipt ID; action is continue unless they then ask for a person.",
          "If the caller explicitly asks for a person, operator, or human, set action to escalate.",
          "Default action is continue when none of the above apply."
        ].join(" "),
        input: history.map(turn => ({ role: turn.role === "caller" ? ("user" as const) : ("assistant" as const), content: turn.text })),
        text: { format: zodTextFormat(turnSchema, "voice_turn") }
      },
      { timeout: 8000, maxRetries: 0 }
    );

    return response.output_parsed || escalateFallback;
  } catch {
    return escalateFallback;
  }
}
