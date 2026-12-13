import { normalizePhone } from '@/lib/format';

// Links for quoting from a WhatsApp conversation: the booking and quotation pages carry the
// conversation's number (?chat=) so their back link returns to it, and ?send=1 opens the next step.

type Params = Record<string, string | undefined>;

/** The inbox with this person's conversation open. */
export const conversationHref = (phone: string) => `/admin/messages?tab=inbox&phone=${encodeURIComponent(phone)}`;

/** A valid ?chat= number, or null. */
export const chatPhone = (sp: Params): string | null => normalizePhone(sp.chat);

/** Back link to the conversation the page was opened from, if any. */
export function conversationBack(sp: Params): { href: string; label: string } | null {
  const phone = chatPhone(sp);
  return phone ? { href: conversationHref(phone), label: 'Conversation' } : null;
}

/** "?send=1&chat=…" for a quotation page, or "". */
export function quotationQuery(o: { send?: boolean; chat?: string | null } | Params): string {
  const q = new URLSearchParams();
  const send = 'send' in o && (o.send === true || o.send === '1');
  const chat = normalizePhone(typeof o.chat === 'string' ? o.chat : null);
  if (send) q.set('send', '1');
  if (chat) q.set('chat', chat);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** The quotation page of a booking or project, ready to make or send the quotation. */
export function quoteHref(target: { kind: 'BOOKING' | 'PROJECT'; id: string }, chat: string | null): string {
  return `/admin/${target.kind === 'BOOKING' ? 'bookings' : 'projects'}/${target.id}/quotation${quotationQuery({ send: true, chat })}`;
}
