import OpenAI, { toFile } from "openai";

let transcriptionClient: OpenAI | null = null;

function client() {
  if (!process.env.OPENAI_API_KEY) return null;
  if (!transcriptionClient) {
    transcriptionClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 60_000, maxRetries: 1 });
  }
  return transcriptionClient;
}

export async function transcribeAudioBytes(bytes: Uint8Array, name: string, contentType: string) {
  const openai = client();
  if (!openai) throw new Error("Voice transcription requires OPENAI_API_KEY");
  const file = await toFile(bytes, name, { type: contentType });
  const result = await openai.audio.transcriptions.create({
    file,
    model: process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe"
  });
  return result.text.trim();
}

export async function translateTranscriptToEnglish(transcript: string) {
  const text = transcript.trim();
  if (!text) return "";
  const openai = client();
  if (!openai) throw new Error("Voice transcription requires OPENAI_API_KEY");
  const response = await openai.responses.create({
    model: process.env.OPENAI_EXTRACTION_MODEL || "gpt-5.6-luna",
    instructions: [
      "Translate this emergency-report transcript into clear English for display to a command-center reporter.",
      "If it is already English, lightly clean obvious transcription artifacts but preserve meaning.",
      "Do not add facts, urgency, locations, victim counts, or explanations.",
      "Return only the English transcript text."
    ].join(" "),
    input: [{ role: "user", content: text }]
  });
  return response.output_text?.trim() || text;
}
