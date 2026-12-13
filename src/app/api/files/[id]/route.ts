import { getSessionUser } from '@/lib/server/auth/session';
import { readFile } from '@/lib/server/domain/files';
import { fileResponse } from '@/app/media/file-response';

// Private files (client reference photos, receipts, signed documents): signed-in staff only.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response('Sign in to view this file.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const { id } = await ctx.params;
  const file = await readFile(id);
  if (!file) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const safeName = file.filename.replace(/[^\w.\- ]+/g, '_').replace(/"/g, '').slice(0, 120) || 'file';
  return fileResponse(req, file, {
    'Cache-Control': 'private, no-store',
    'Content-Disposition': `inline; filename="${safeName}"`,
    // Images can never run script in the app's origin. (Chrome's PDF viewer refuses sandboxed
    // documents, so PDFs rely on magic-byte validation at upload plus nosniff.)
    ...(file.mimeType === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
  });
}
