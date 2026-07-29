import { z } from "zod";

export const incidentTypes = [
  "EARTHQUAKE", "WILDFIRE", "SEVERE STORM", "FLOOD", "VOLCANO", "HAZMAT",
  "STRUCTURAL COLLAPSE", "URBAN FIRE", "RESCUE", "OTHER"
] as const;
export const sourceKinds = ["SENSOR", "SATELLITE", "ALERT", "FIELD", "SMS", "911", "VOICE", "PHOTO"] as const;

export const reportInputSchema = z
  .object({
    text: z.string().trim().min(3).max(5000),
    translation: z.string().trim().max(5000).optional(),
    type: z.enum(incidentTypes),
    kind: z.enum(sourceKinds).default("FIELD"),
    language: z.string().trim().min(2).max(40).default("English"),
    location: z.string().trim().min(2).max(200),
    landmark: z.string().trim().max(200).optional(),
    victims: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    reportedAt: z.string().datetime().optional()
  })
  .refine(value => !value.victims || value.victims[0] <= value.victims[1], {
    message: "victim range minimum must not exceed maximum",
    path: ["victims"]
  });

export const mediaDeclarationSchema = z.object({
  slot: z.enum(["photo", "audio"]),
  name: z.string().trim().min(1).max(180),
  contentType: z.string().trim().min(3).max(100),
  size: z.number().int().positive().max(15 * 1024 * 1024)
}).superRefine((value, context) => {
  const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  const audioTypes = new Set(["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/webm", "audio/ogg"]);
  const typesBySlot = { photo: photoTypes, audio: audioTypes } as const;
  if (!typesBySlot[value.slot].has(value.contentType)) {
    context.addIssue({ code: "custom", path: ["contentType"], message: `Unsupported ${value.slot} format` });
  }
});

export const publicReportInitSchema = z.object({
  workspaceSlug: z.enum(["uw-seattle", "seattleu-first-hill"]).optional(),
  facilityId: z.string().trim().min(2).max(120).optional(),
  text: z.string().trim().max(5000).default(""),
  voiceTranscript: z.string().trim().max(5000).optional(),
  locationText: z.string().trim().max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  contactPhone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional(),
  media: z.array(mediaDeclarationSchema).max(2).default([])
}).refine(value => value.text.length >= 3 || value.media.length > 0, {
  message: "Describe what happened or attach evidence",
  path: ["text"]
}).refine(value => (value.lat === undefined) === (value.lon === undefined), {
  message: "Latitude and longitude must be provided together",
  path: ["lat"]
}).refine(value => new Set(value.media.map(item => item.slot)).size === value.media.length, {
  message: "Only one photo and one audio file are allowed",
  path: ["media"]
});
