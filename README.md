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

1. Create a Supabase project and run [`202607160001_grounded_intake.sql`](supabase/migrations/202607160001_grounded_intake.sql) from [`supabase/migrations/`](supabase/migrations). (An older `202607180001_video_evidence.sql` also ships in that folder from a since-removed video-upload slot — historical, not needed for a fresh setup.)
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
2. Set the number's incoming-message webhook to `https://YOUR_DOMAIN/api/webhooks/twilio/inbound` using `POST`.
3. Set `NEXT_PUBLIC_APP_URL` to that exact HTTPS origin. Signature validation depends on the exact public webhook URL.
4. Add `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`. Set `TWILIO_SEND_ACK=true` only when the account is permitted to send the receipt reply.
5. For local testing, expose port 3000 through an HTTPS tunnel and use that tunnel origin for both the webhook and `NEXT_PUBLIC_APP_URL`.
6. Set `TWILIO_FROM_NUMBER` to enable the operator "Reply to reporter" action (see below). Without it, replies fail with a clear configuration error instead of silently no-oping.

The webhook supports SMS and up to two supported MMS attachments (photo, audio), validates `X-Twilio-Signature`, and deduplicates `MessageSid`. Inbound voice calls are out of scope.

## Translated replies

Operators can reply to a reporter directly from the submission review panel. The message is translated into the reporter's detected source language with the same OpenAI model used for extraction, then sent by SMS through Twilio — a bidirectional analogue to real-time call translation, adapted for the async public-report channel. Replies are recorded on the submission and appear in the audit trail as `OPERATOR_REPLY_SENT`.

## Processing flow

`RECEIVED → PROCESSING → FUSED` for complete reports. Missing location, `OTHER`, or incomplete extractions become `NEEDS_REVIEW`; errors become `FAILED` and remain retryable. Operators can edit structured fields and coordinates, reject a report, or approve and fuse it. No model-generated confidence percentage is used to decide whether a public submission enters fusion.

OpenAI uses `gpt-4o-mini-transcribe` for audio and the Responses API with structured Zod output for combined text/transcript/image extraction. The default extraction model is configurable through `OPENAI_EXTRACTION_MODEL`.

External USGS, NASA EONET, and NWS feeds remain available from the dashboard but are hidden by default.

## Operator search

The dashboard's search box and each incident's "Nearby" panel are backed by [Typesense](https://typesense.org) when `TYPESENSE_HOST` and `TYPESENSE_API_KEY` are set: typo-tolerant federated search across incidents, evidence, public submissions, and the audit log in one request, plus native geopoint radius search for "what else is near this incident" reusing the lat/lon every report already carries. Typesense is optional — without credentials, `/api/search` falls back to an in-memory substring filter and haversine-distance sort over the same data, so the feature degrades instead of breaking. Every mutation debounces a full reindex (`lib/server/search.ts`) so Typesense never drifts from the SQLite/Supabase source of truth it's built from.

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
