// One size limit for every upload, checked in the browser before sending and again on the server.
// Uploads go through Server Actions, and serverless hosts cap a single request at about 6 MB
// including encoding overhead (Netlify, AWS Lambda). So each file stays under 4 MB, the browser
// sends one file per request, and photos are resized in the browser first (see
// lib/client/prepare-upload.ts), which keeps them well under the limit.
export const UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
export const UPLOAD_LIMIT_LABEL = '4 MB';
