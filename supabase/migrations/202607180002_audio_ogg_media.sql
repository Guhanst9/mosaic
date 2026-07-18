-- Keep browser-recorded Ogg/Opus voice notes aligned across validation, storage, and transcription.
update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/webm','audio/ogg','video/webm','video/mp4']
where id = 'report-media';
