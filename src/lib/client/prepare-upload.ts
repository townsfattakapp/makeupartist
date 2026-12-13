// Browser-side preparation of uploads: photos are resized before they leave the device, then each
// file is sent in its own request. Import only from client components.
import type { ActionResult } from '@/lib/action-result';
import { UPLOAD_LIMIT_BYTES, UPLOAD_LIMIT_LABEL } from '@/lib/uploads';

/** Longest side of an uploaded photo, in pixels: sharp on large screens, quick to load. */
const MAX_EDGE = 2560;
const QUALITY = 0.85;
/** A photo this small that is already within MAX_EDGE is sent as it is. */
const KEEP_BELOW_BYTES = 1024 * 1024;

/**
 * Resize and re-encode a photo in the browser. JPEG stays JPEG; PNG and WebP become WebP, which
 * keeps transparency (or JPEG on a white background where the browser cannot write WebP).
 * Anything the browser cannot decode (HEIC in most browsers, PDFs, videos) is returned unchanged,
 * and so is a photo that would not get smaller.
 */
export async function prepareUpload(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file;
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= KEEP_BELOW_BYTES) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    let type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    let blob = await toBlob(canvas, type);
    if (type === 'image/webp' && blob?.type !== 'image/webp') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      type = 'image/jpeg';
      blob = await toBlob(canvas, type);
    }
    if (!blob || blob.type !== type || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]*$/, '') || 'photo';
    return new File([blob], `${base}.${type === 'image/jpeg' ? 'jpg' : 'webp'}`, { type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/** A readable message when a file (after prepareUpload) is still over the upload limit, else null. */
export function uploadTooLarge(file: File): string | null {
  if (file.size <= UPLOAD_LIMIT_BYTES) return null;
  return `${file.name} is larger than ${UPLOAD_LIMIT_LABEL}, the upload limit.`;
}

/**
 * Prepare and upload files one per request, carrying on past a failed file so the rest still
 * arrive. `send` receives a FormData with a single `file` entry.
 */
export async function uploadEach<T>(
  files: File[],
  send: (fd: FormData) => Promise<ActionResult<T[]>>,
): Promise<{ uploaded: T[]; error: string | null }> {
  const uploaded: T[] = [];
  const errors: string[] = [];
  for (const original of files) {
    let res: ActionResult<T[]>;
    try {
      const file = await prepareUpload(original);
      const tooLarge = uploadTooLarge(file);
      if (tooLarge) {
        errors.push(tooLarge);
        continue;
      }
      const fd = new FormData();
      fd.append('file', file);
      res = await send(fd);
    } catch {
      res = { ok: false, error: `${original.name}: the upload did not go through. Check your connection and try again.` };
    }
    if (res.ok) uploaded.push(...res.data);
    else errors.push(res.error);
  }
  const error = errors.length === 0 ? null : errors.length === 1 ? errors[0] : `${errors.length} files were not uploaded. ${errors[0]}`;
  return { uploaded, error };
}
