import { after } from 'next/server';
import { handleVerification, handleWebhookPost } from '@/lib/server/whatsapp/webhook';
import { logIntegrationEvent } from '@/lib/server/whatsapp/events';

// WhatsApp Cloud API webhook. Register https://<site>/api/whatsapp/webhook in Meta's app
// dashboard with WHATSAPP_VERIFY_TOKEN, and subscribe to the "messages" field.
// Not covered by the site's same-origin rule (see src/proxy.ts): every POST must carry Meta's
// X-Hub-Signature-256, checked against WHATSAPP_APP_SECRET.

export async function GET(request: Request) {
  const { status, body } = handleVerification(new URL(request.url).searchParams);
  if (status === 200) {
    after(() => logIntegrationEvent('verified', 'Webhook verified by Meta.').catch(() => {}));
  }
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return Response.json({ ok: false, error: 'Payload too large.' }, { status: 413 });
  const { status, body } = await handleWebhookPost(raw, request.headers.get('x-hub-signature-256'), {
    defer: (fn) =>
      after(() =>
        fn().catch((err) => {
          console.error('WhatsApp webhook follow-up failed:', err instanceof Error ? err.message : err);
        }),
      ),
  });
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
