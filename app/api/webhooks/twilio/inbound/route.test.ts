import twilio from "twilio";
import { describe, expect, it } from "vitest";
import { validateTwilioSignature } from "../../../../../lib/server/twilio-signature";

describe("Twilio webhook signatures", () => {
  it("accepts the exact signed URL and rejects a modified signature", () => {
    const token = "test-auth-token";
    const url = "https://mosaic.example/api/webhooks/twilio/inbound";
    const params = { MessageSid: "SM123", From: "+15551234567", Body: "Flood at Cedar Bridge", NumMedia: "0" };
    const signature = twilio.getExpectedTwilioSignature(token, url, params);
    expect(validateTwilioSignature(token, signature, url, params)).toBe(true);
    expect(validateTwilioSignature(token, `${signature}x`, url, params)).toBe(false);
    expect(validateTwilioSignature(token, signature, "https://wrong.example/api/webhooks/twilio/inbound", params)).toBe(false);
  });
});
