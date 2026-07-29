# MOSAIC

MOSAIC is an agency prototype for turning fragmented public disaster reports into operator-reviewed incidents. A person can submit text, a photo, a two-minute voice note, and a location at `/report`; the authenticated command center receives it immediately, keeps the original evidence visible, and either fuses a complete report deterministically or pauses it for review. Operators can also send a translated reply back to the reporter's phone, closing the language loop in both directions.

A reporter isn't done once the form is submitted: `/report/status` looks up a receipt ID to show what MOSAIC understood, any operator replies, and lets the reporter add an update — folded back into re-analysis if the report hasn't fused yet, or landed straight on the incident's audit trail if it has.

> MOSAIC is not 911 and does not dispatch emergency services.

## Local run

Requires Node.js 23+ because the local fallback uses Node SQLite.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

With no Supabase credentials, local development uses SQLite and `data/report-media`. The dashboard allows the local operator automatically outside production. Open:

- `http://localhost:3000/report` — public mobile reporter
- `http://localhost:3000/report/status` — check a report's status by receipt ID, or add an update
- `http://localhost:3000/dashboard` — operator command center

OpenAI is optional locally. Without a key, MOSAIC uses a limited deterministic keyword extraction fallback so the judging flow still works. Production refuses SQLite unless `MOSAIC_ALLOW_PRODUCTION_SQLITE=true` is deliberately set.

## Production setup

1. Create a Supabase project and run [`202607160001_grounded_intake.sql`](supabase/migrations/202607160001_grounded_intake.sql) through [`202607280006_seattleu_first_hill_workspace.sql`](supabase/migrations/202607280006_seattleu_first_hill_workspace.sql), in filename order. (An older `202607180001_video_evidence.sql` also ships in that folder from a since-removed video-upload slot — historical, not needed for a fresh setup.)
2. Create an email/password user in Supabase Auth, then allow the operator:

   ```sql
   insert into public.operator_profiles (user_id, email, display_name)
   select id, email, 'Demo operator' from auth.users where email = 'operator@example.com';
   ```

3. Copy the variables from [`.env.example`](.env.example) into the Vercel project. Keep `SUPABASE_SECRET_KEY` server-only. Legacy `SUPABASE_SERVICE_ROLE_KEY` is also supported.
4. Set `GEOCODER_USER_AGENT` to an identifying application name and real contact. The Nominatim adapter caches results and serializes requests to one per second.
5. Deploy. The `report-media` bucket is private; only operator-authenticated server routes return evidence.

## Twilio trial SMS/MMS

Twilio is optional; `/report` is the guaranteed demo path.

1. Create a trial number and verify any test destination/sender numbers required by the trial account.
2. In the Twilio phone number settings, configure **Messaging → A message comes in** as a webhook to `https://YOUR_DOMAIN/api/webhooks/twilio/inbound` using `POST`.
3. Set `NEXT_PUBLIC_APP_URL` to that exact HTTPS origin. Signature validation depends on the exact public webhook URL.
4. Add `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`. Set `TWILIO_SEND_ACK=true` only when the account is permitted to send the receipt reply.
5. For local testing, expose port 3000 through an HTTPS tunnel and use that tunnel origin for both the webhook and `NEXT_PUBLIC_APP_URL`.
6. Set `TWILIO_FROM_NUMBER` to enable the operator "Reply to reporter" action (see below). Without it, replies fail with a clear configuration error instead of silently no-oping.

Use the **Inbound** path for the MOSAIC demo: send an SMS from a verified personal phone to the Twilio trial number. Twilio's "Try out SMS" outbound console is only for sending Twilio's own test message and does not exercise MOSAIC's intake pipeline.

You can open `https://YOUR_DOMAIN/api/webhooks/twilio/inbound` in a browser to check whether the deployed route exists and whether required Twilio env vars are present. Actual reports still require Twilio to call the same URL with `POST` and a valid `X-Twilio-Signature`.

The webhook supports SMS and up to two supported MMS attachments (photo, audio), validates `X-Twilio-Signature`, and deduplicates `MessageSid`.

## Inbound voice calls

Callers reach a turn-based AI receptionist, not a fixed press-1/press-2 menu — they talk, MOSAIC's assistant replies, and the conversation continues until it resolves. A deterministic keyword safety net runs on every turn *before* the AI ever sees the transcript, so the AI is never the only thing standing between a real emergency and a person:

1. On answer, MOSAIC discloses it's automated, states this is not 911, and invites the caller to say what they need or press 0 for a person.
2. **Every turn**, the caller's transcript is checked against a hard-coded emergency/human-request keyword list (`lib/server/voice-agent.ts`) first. A match — "fire," "bleeding," "operator," pressing 0, etc. — escalates immediately, no AI call made at all.
3. Otherwise the transcript and conversation history go to OpenAI (`OPENAI_EXTRACTION_MODEL`, same key already used for report extraction) via structured output: a short spoken `reply` plus one of three actions the AI itself chooses — `continue` the conversation, `record_report`, or `escalate`. The AI's own "escalate" is a second layer underneath the keyword filter, not a replacement for it.
4. `record_report` starts a two-minute recording. It becomes a normal `IntakeSubmission` (`channel: "VOICE"`) and goes through the exact same transcription and operator-review pipeline as an SMS voice note (`lib/server/intake.ts`) — nothing said on the call is ever acted on by the automated line alone.
5. `escalate` (from either layer), a conversation timeout, an empty/no-speech turn, or hitting the 6-turn cap (`MAX_VOICE_TURNS`) all dial `TWILIO_VOICE_FORWARD_NUMBER`. If that's unset, the caller hears that no one is available right now and to call 911 for an emergency — never a silent dead end. Without `OPENAI_API_KEY` configured at all, every turn escalates immediately rather than attempting to fake a receptionist.

Per-call conversation history lives in its own `voice_sessions` table (`lib/server/voice-session.ts`), keyed by Twilio's `CallSid` — deliberately outside `RuntimeState`, since it's short-lived call scratch data, not an operator-reviewed entity, and shouldn't touch search indexing or the audit trail. It's cleared once a call escalates or a recording is captured.

Setup:

1. Set `TWILIO_VOICE_FORWARD_NUMBER` to the human operator line.
2. In the Twilio console, set the phone number's **Voice** webhook (separate from the SMS one above) to `https://YOUR_DOMAIN/api/webhooks/twilio/voice`, `POST`.
3. Run the migrations in [`supabase/migrations/202607180003_voice_channel.sql`](supabase/migrations/202607180003_voice_channel.sql) (widens `intake_submissions.channel` to allow `VOICE`) and [`202607180004_voice_sessions.sql`](supabase/migrations/202607180004_voice_sessions.sql) (adds the `voice_sessions` table).

All three voice routes (`voice`, `voice/gather`, `voice/recording`) validate `X-Twilio-Signature` independently, same as the SMS webhook.

## Translated replies

Operators can reply to a reporter directly from the submission review panel. The message is translated into the reporter's detected source language with the same OpenAI model used for extraction, then sent by SMS through Twilio — a bidirectional analogue to real-time call translation, adapted for the async public-report channel. Replies are recorded on the submission and appear in the audit trail as `OPERATOR_REPLY_SENT`.

## Processing flow

`RECEIVED → PROCESSING → FUSED` for complete reports. Missing location, `OTHER`, or incomplete extractions become `NEEDS_REVIEW`; errors become `FAILED` and remain retryable. Operators can edit structured fields and coordinates, reject a report, or approve and fuse it. No model-generated confidence percentage is used to decide whether a public submission enters fusion.

OpenAI uses `gpt-4o-mini-transcribe` for audio and the Responses API with structured Zod output for combined text/transcript/image extraction. The default extraction model is configurable through `OPENAI_EXTRACTION_MODEL`.

External USGS, NASA EONET, and NWS feeds remain available from the dashboard but are hidden by default.

## Operator search

The dashboard's search box and each incident's "Nearby" panel are backed by [Typesense](https://typesense.org) when `TYPESENSE_HOST` and `TYPESENSE_API_KEY` are set: typo-tolerant federated search across incidents, evidence, public submissions, and the audit log in one request, plus native geopoint radius search for "what else is near this incident" reusing the lat/lon every report already carries. Typesense is optional — without credentials, `/api/search` falls back to an in-memory substring filter and haversine-distance sort over the same data, so the feature degrades instead of breaking. Every mutation debounces a tenant-scoped reindex (`lib/server/search.ts`) so one workspace never deletes another workspace’s records.

## Campus workspaces

- `/report/uw` routes public reports to UW Seattle.
- `/report/seattleu` routes public reports to the Seattle University pilot workspace. It resolves all 48 official Seattle U and Cornish facilities to canonical campus locations.
- Create `admin-seattleu@mosaic.test` in **Supabase Authentication → Users**, set `app_metadata.mosaic_role` to `admin`, then run the Seattle U migration. The email membership is included in the migration; Supabase Auth users cannot be created by SQL migrations.

Seattle U’s workspace is a training/pilot configuration. Its campus inventory is visibly simulated, and facility entrance guidance remains pending campus validation.

Operators can also triage the "Needs review" queue by keyboard: `j`/`k` to move the selection, `a` to approve using MOSAIC's existing extraction as-is, `r` to reject with a logged reason. Approving falls back to a message asking the operator to open the full review panel if a field (usually location) still needs a manual fix.

## API

Public:

- `POST /api/public-reports/init`
- `PUT /api/public-reports/:id/media/:slot`
- `POST /api/public-reports/:id/complete`
- `GET /api/public-reports/:id/status` — receipt-ID lookup: status, what MOSAIC understood, operator replies, and past updates
- `POST /api/public-reports/:id/followup` — add an update to an existing report
- `POST /api/webhooks/twilio/inbound`

Operator-authenticated:

- `GET /api/state`
- `GET /api/search?q=` — federated search; `?mode=nearby&lat=&lon=&radiusKm=` for geosearch
- `GET /api/intake-media?submission=:id&slot=:slot`
- `POST /api/intake-submissions/:id/approve`
- `POST /api/intake-submissions/:id/retry`
- `POST /api/intake-submissions/:id/reject`
- `POST /api/intake-submissions/:id/reply` — translate and SMS a message to the reporter
- Existing incident fusion, split, merge, action approval, inventory, feed sync, and audit routes

## Quality checks

```bash
pnpm test
pnpm typecheck
pnpm build
```
