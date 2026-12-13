import 'server-only';

/**
 * Build a Response for stored file bytes, honouring single byte-range requests
 * (Safari needs them to play video) and ETag revalidation.
 */
export function fileResponse(
  req: Request,
  file: { data: Buffer; mimeType: string; sha256: string },
  headers: Record<string, string>,
): Response {
  const etag = `"${file.sha256}"`;
  const base: Record<string, string> = {
    'Content-Type': file.mimeType,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ETag: etag,
    ...headers,
  };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: base });

  const total = file.data.length;
  const range = req.headers.get('range');
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : total - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : total - 1;
    start = Math.max(0, start);
    end = Math.min(end, total - 1);
    if (start > end || start >= total) {
      return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${total}` } });
    }
    const chunk = file.data.subarray(start, end + 1);
    return new Response(new Uint8Array(chunk), {
      status: 206,
      headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(chunk.length) },
    });
  }
  return new Response(new Uint8Array(file.data), { status: 200, headers: { ...base, 'Content-Length': String(total) } });
}
