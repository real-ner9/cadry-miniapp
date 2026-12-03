-- Media moved behind the API: /s3/<bucket>/<key> -> /api/media/<key>
UPDATE "User" SET
  "videoNoteUrl"      = regexp_replace("videoNoteUrl",      '^/s3/[^/]+/', '/api/media/'),
  "videoNoteThumbUrl" = regexp_replace("videoNoteThumbUrl", '^/s3/[^/]+/', '/api/media/'),
  "thumbnailUrl"      = regexp_replace("thumbnailUrl",      '^/s3/[^/]+/', '/api/media/'),
  "resumeUrl"         = regexp_replace("resumeUrl",         '^/s3/[^/]+/', '/api/media/');
