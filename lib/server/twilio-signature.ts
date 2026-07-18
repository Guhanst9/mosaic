import twilio from "twilio";

export function validateTwilioSignature(authToken: string, signature: string, url: string, params: Record<string, string>) {
  return twilio.validateRequest(authToken, signature, url, params);
}
