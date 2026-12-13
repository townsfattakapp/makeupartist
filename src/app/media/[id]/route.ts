import { readFile } from '@/lib/server/domain/files';
import { fileResponse } from '../file-response';

// Public website media (portfolio, services, hero). Only files explicitly marked public are served;
// client reference photos, receipts and documents are never reachable here.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const file = await readFile(id);
  if (!file || !file.isPublic) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  // A file's bytes never change for a given id, so browsers and CDNs may keep it.
  return fileResponse(req, file, { 'Cache-Control': 'public, max-age=31536000, immutable' });
}
