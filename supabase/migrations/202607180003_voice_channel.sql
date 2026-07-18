-- Allow inbound voice-call reports (see app/api/webhooks/twilio/voice/) alongside existing WEB/SMS intake.
alter table public.intake_submissions
  drop constraint intake_submissions_channel_check,
  add constraint intake_submissions_channel_check check (channel in ('WEB', 'SMS', 'VOICE'));
