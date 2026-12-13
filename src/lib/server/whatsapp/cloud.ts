import 'server-only';
import { whatsappConfig } from './config';

// Minimal WhatsApp Cloud API client: free text (inside the 24-hour window) and approved templates.
// Every failure becomes a WhatsAppApiError that says whether trying again later can help.

const TIMEOUT_MS = 12_000;

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    /** true: try again later (rate limits, Meta outages, network). false: will fail the same way. */
    readonly transient: boolean,
    readonly code: string | null = null,
    /** Meta says the client is outside the 24-hour window: only an approved template can reach them. */
    readonly needsTemplate = false,
  ) {
    super(message);
    this.name = 'WhatsAppApiError';
  }
}

// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const TRANSIENT_CODES = new Set(['1', '2', '4', '17', '341', '80007', '130429', '131000', '131016', '131048', '131056', '133004']);
const KNOWN: Record<string, string> = {
  '131047': 'More than 24 hours have passed since the client last messaged, so WhatsApp only allows an approved template.',
  '131026': 'WhatsApp could not deliver to this number. It may not be on WhatsApp, or the client has not accepted the latest terms.',
  '131050': 'The client has chosen not to receive messages of this kind from businesses.',
  '131049': 'WhatsApp held this message back to protect the client’s experience. Try again later or contact them another way.',
  '131021': 'The message was addressed to the studio’s own WhatsApp number.',
  '131051': 'WhatsApp does not support this kind of message.',
  '132000': 'The approved template expects a different number of details than this message has.',
  '132001': 'That template name or language is not approved on the WhatsApp account.',
  '132005': 'The filled-in template text is too long.',
  '132007': 'The template text breaks WhatsApp’s formatting rules.',
  '132012': 'A template detail is in the wrong format.',
  '132015': 'This template is paused by Meta because of low quality.',
  '132016': 'This template is disabled by Meta.',
  '190': 'The WhatsApp access token has expired or is invalid. Generate a new one in Meta Business settings.',
  '100': 'WhatsApp rejected the request (invalid parameter). Check the phone number ID and the message details.',
  '368': 'The WhatsApp account is temporarily blocked for policy reasons.',
  '131031': 'The WhatsApp business account is locked.',
  '130472': 'This number is part of a Meta experiment and did not receive the message.',
  '80007': 'WhatsApp rate limit reached. It will be tried again shortly.',
  '130429': 'WhatsApp rate limit reached. It will be tried again shortly.',
  '131056': 'Too many messages to this number in a short time. It will be tried again shortly.',
};

/** Plain-English meaning of a Meta error code, for delivery failures reported by the webhook. */
export function describeMetaError(code: string | number | null | undefined, fallback?: string | null): string {
  const c = code === null || code === undefined ? null : String(code);
  return (c && KNOWN[c]) || (fallback ?? '').toString().slice(0, 300) || 'WhatsApp could not deliver this message.';
}

export interface SendResult {
  /** WhatsApp message ID (wamid…), used to match delivery updates. */
  id: string;
}

async function post(payload: Record<string, unknown>): Promise<SendResult> {
  const cfg = whatsappConfig();
  if (!cfg.canSend) throw new WhatsAppApiError('The WhatsApp Business API is not connected.', false, 'NOT_CONFIGURED');
  const url = `${cfg.apiBase}/${cfg.graphVersion}/${encodeURIComponent(cfg.phoneNumberId!)}/messages`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new WhatsAppApiError(timedOut ? 'WhatsApp did not answer in time.' : 'Could not reach WhatsApp.', true, timedOut ? 'TIMEOUT' : 'NETWORK');
  }
  let json: { messages?: { id?: string }[]; error?: { code?: number | string; message?: string; error_data?: { details?: string } } } = {};
  try {
    json = await res.json();
  } catch {
    // Non-JSON answer (proxy error page and the like).
  }
  const id = json.messages?.[0]?.id;
  if (res.ok && id) return { id };

  const code = json.error?.code !== undefined ? String(json.error.code) : null;
  const transient = res.status >= 500 || res.status === 429 || (code !== null && TRANSIENT_CODES.has(code));
  const message =
    (code && KNOWN[code]) ||
    (json.error?.error_data?.details ?? json.error?.message ?? `WhatsApp answered ${res.status}.`).toString().slice(0, 300);
  throw new WhatsAppApiError(message, transient, code ?? `HTTP_${res.status}`, code === '131047' || code === '470');
}

/** Digits only, as WhatsApp expects (country code, no +). */
function recipient(to: string): string {
  return to.replace(/\D/g, '');
}

export function sendText(to: string, body: string): Promise<SendResult> {
  return post({ to: recipient(to), type: 'text', text: { preview_url: false, body: body.slice(0, 4096) } });
}

export function sendTemplate(to: string, name: string, language: string, params: string[]): Promise<SendResult> {
  return post({
    to: recipient(to),
    type: 'template',
    template: {
      name,
      language: { code: language || 'en' },
      ...(params.length
        ? { components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').slice(0, 1000) })) }] }
        : {}),
    },
  });
}
