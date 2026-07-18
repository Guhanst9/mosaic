-- Adds video as a supported evidence slot alongside photo and audio.
alter table public.submission_media drop constraint submission_media_slot_check;
alter table public.submission_media add constraint submission_media_slot_check check (slot in ('photo', 'audio', 'video'));

alter table public.submission_media drop constraint submission_media_kind_check;
alter table public.submission_media add constraint submission_media_kind_check check (kind in ('PHOTO', 'AUDIO', 'VIDEO'));

update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/webm','video/webm','video/mp4']
where id = 'report-media';
