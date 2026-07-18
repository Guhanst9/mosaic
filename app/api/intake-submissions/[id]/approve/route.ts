import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOperator } from "@/lib/server/auth";
import { promoteSubmission } from "@/lib/server/intake";
import { mutateState } from "@/lib/server/store";
import { incidentTypes } from "@/lib/validation";

const correctionSchema = z.object({
  incidentType: z.enum(incidentTypes),
  summary: z.string().trim().min(3).max(500),
  translatedText: z.string().trim().max(5000).default(""),
  location: z.string().trim().min(2).max(300),
  landmark: z.string().trim().max(200).default(""),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  victimMin: z.number().int().nonnegative().nullable().optional(),
  victimMax: z.number().int().nonnegative().nullable().optional(),
  hazards: z.array(z.string().trim().max(150)).max(20).default([]),
  accessProblems: z.array(z.string().trim().max(150)).max(20).default([]),
  extractionNotes: z.array(z.string().trim().max(250)).max(20).default([])
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requireOperator();
    const { id } = await params;
    const input = correctionSchema.parse(await request.json());
    await mutateState(state => {
      const item = state.submissions.find(submission => submission.id === id);
      if (!item) throw new Error("Submission not found");
      if (item.status === "REJECTED") throw new Error("Rejected reports must be retried before approval");
      const min = input.victimMin ?? undefined;
      const max = input.victimMax ?? undefined;
      item.extraction = {
        incidentType: input.incidentType,
        sourceLanguage: item.extraction?.sourceLanguage || "Unknown",
        translatedText: input.translatedText || input.summary,
        summary: input.summary,
        location: input.location,
        landmark: input.landmark,
        victims: min !== undefined && max !== undefined ? [Math.min(min, max), Math.max(min, max)] : undefined,
        hazards: input.hazards,
        accessProblems: input.accessProblems,
        extractionNotes: input.extractionNotes
      };
      item.lat = input.lat;
      item.lon = input.lon;
      item.locationText = input.location;
      item.locationSource = "OPERATOR";
      item.updatedAt = new Date().toISOString();
    });
    const incident = await promoteSubmission(id, operator.email);
    return NextResponse.json({ ok: true, incident });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Approval failed";
    return NextResponse.json({ error: message }, { status: message === "UNAUTHORIZED" ? 401 : 400 });
  }
}
