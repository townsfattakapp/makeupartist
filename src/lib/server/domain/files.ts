import 'server-only';
import { createHash } from 'node:crypto';
import { exec, many, one } from '../db';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { UPLOAD_LIMIT_BYTES, UPLOAD_LIMIT_LABEL } from '@/lib/uploads';

export type FilePurpose = 'MEDIA' | 'REFERENCE' | 'RECEIPT' | 'DOCUMENT';

/** Detect type from the file's first bytes; never trust the browser's claimed type or extension. */
export function sniffMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (['avif', 'avis'].includes(brand)) return 'image/avif';
    if (['heic', 'heix', 'mif1'].includes(brand)) return 'image/heic';
    return 'video/mp4';
  }
  return null;
}

const ALLOWED: Record<FilePurpose, string[]> = {
  MEDIA: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4'],
  REFERENCE: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'],
  RECEIPT: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'],
  DOCUMENT: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
};

function imageSize(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (mime === 'image/webp') {
      // Resized PNG and WebP photos are saved as WebP by the browser (lib/client/prepare-upload.ts).
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      return null;
    }
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch {
    /* unknown size is fine */
  }
  return null;
}

export interface StoredFile {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  isPublic: boolean;
  createdAt: string;
}

export function fileUrl(id: string, isPublic: boolean): string {
  return isPublic ? `/media/${id}` : `/api/files/${id}`;
}

export async function storeFile(
  file: File,
  purpose: FilePurpose,
  opts: { user: SessionUser | null; isPublic?: boolean },
): Promise<StoredFile> {
  if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) throw new UserError('Choose a file to upload.');
  // The browser resizes photos and checks this before sending (lib/uploads.ts explains the limit).
  if (file.size > UPLOAD_LIMIT_BYTES) throw new UserError(`That file is too large (max ${UPLOAD_LIMIT_LABEL}).`);
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(buf);
  if (!mime || !ALLOWED[purpose].includes(mime)) {
    throw new UserError(`Unsupported file type. Allowed: ${ALLOWED[purpose].map((m) => m.split('/')[1].toUpperCase()).join(', ')}.`);
  }
  const size = imageSize(buf, mime);
  const safeName = (file.name || 'upload').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const isPublic = purpose === 'MEDIA' ? opts.isPublic ?? true : false; // client photos and receipts are never public
  const row = await one<{ id: string; created_at: Date }>(
    `INSERT INTO files (purpose, is_public, filename, mime_type, size_bytes, width, height, sha256, data, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, created_at`,
    [purpose, isPublic, safeName, mime, buf.length, size?.width ?? null, size?.height ?? null, createHash('sha256').update(buf).digest('hex'), buf, opts.user?.id ?? null],
  );
  return {
    id: row!.id,
    url: fileUrl(row!.id, isPublic),
    filename: safeName,
    mimeType: mime,
    sizeBytes: buf.length,
    width: size?.width ?? null,
    height: size?.height ?? null,
    isPublic,
    createdAt: new Date(row!.created_at).toISOString(),
  };
}

export async function readFile(id: string): Promise<{ data: Buffer; mimeType: string; filename: string; isPublic: boolean; sha256: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await one(`SELECT data, mime_type, filename, is_public, sha256 FROM files WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return r ? { data: r.data, mimeType: r.mime_type, filename: r.filename, isPublic: r.is_public, sha256: r.sha256 } : null;
}

export async function listMediaFiles(): Promise<StoredFile[]> {
  const rows = await many(
    `SELECT id, filename, mime_type, size_bytes, width, height, is_public, created_at FROM files
      WHERE purpose = 'MEDIA' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 500`,
  );
  return rows.map((r) => ({
    id: r.id,
    url: fileUrl(r.id, r.is_public),
    filename: r.filename,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    width: r.width,
    height: r.height,
    isPublic: r.is_public,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function deleteFile(id: string): Promise<void> {
  await exec(`UPDATE files SET deleted_at = now(), data = ''::bytea WHERE id = $1`, [id]);
}

export interface Attachment {
  id: string;
  fileId: string;
  label: string | null;
  filename: string;
  mimeType: string;
  url: string;
  createdAt: string;
}

export async function attachFile(
  fileId: string,
  links: { leadId?: string | null; customerId?: string | null; bookingId?: string | null; projectId?: string | null },
  label: string | null,
  user: SessionUser | null,
): Promise<void> {
  await exec(
    `INSERT INTO attachments (file_id, label, lead_id, customer_id, booking_id, project_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [fileId, label, links.leadId ?? null, links.customerId ?? null, links.bookingId ?? null, links.projectId ?? null, user?.id ?? null],
  );
}

export async function listAttachments(links: { leadId?: string | null; customerId?: string | null; bookingId?: string | null; projectId?: string | null }): Promise<Attachment[]> {
  const rows = await many(
    `SELECT a.id, a.file_id, a.label, a.created_at, f.filename, f.mime_type, f.is_public
       FROM attachments a JOIN files f ON f.id = a.file_id AND f.deleted_at IS NULL
      WHERE ($1::uuid IS NOT NULL AND a.lead_id = $1) OR ($2::uuid IS NOT NULL AND a.customer_id = $2)
         OR ($3::uuid IS NOT NULL AND a.booking_id = $3) OR ($4::uuid IS NOT NULL AND a.project_id = $4)
      ORDER BY a.created_at DESC`,
    [links.leadId ?? null, links.customerId ?? null, links.bookingId ?? null, links.projectId ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    fileId: r.file_id,
    label: r.label,
    filename: r.filename,
    mimeType: r.mime_type,
    url: fileUrl(r.file_id, r.is_public),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Delete a website media file. Private files (receipts, client photos) cannot be removed this way. */
export async function deleteMediaFile(id: string): Promise<boolean> {
  const n = await exec(`UPDATE files SET deleted_at = now(), data = ''::bytea WHERE id = $1 AND purpose = 'MEDIA' AND deleted_at IS NULL`, [id]);
  return n > 0;
}
