/** Escalation is the default fail-open path: an unconfigured or ambiguous call always reaches a person or an explicit 911 pointer, never a dead end. */
export function escalateBlock() {
  const forward = process.env.TWILIO_VOICE_FORWARD_NUMBER;
  if (!forward) {
    return "<Say>No one is available to take this call right now. If this is an emergency, please hang up and call 911.</Say><Hangup/>";
  }
  return `<Dial>${forward}</Dial>`;
}

export function twimlResponse(xml: string) {
  return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml" } });
}

/** Escapes AI-generated or otherwise dynamic text before it's embedded in a <Say> element. */
export function escapeXml(value: string) {
  return value.replace(/[<>&'"]/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[char]!);
}
