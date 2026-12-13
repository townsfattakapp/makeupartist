// WhatsApp helpers with no server dependencies, shared by the admin UI, the server and tests.

/** WhatsApp lets a business send free text only within 24 hours of the client's last message. */
export const SERVICE_WINDOW_HOURS = 24;

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** Template variables in order of first appearance, without repeats. */
export function templateVariablesInOrder(body: string): string[] {
  const seen: string[] = [];
  for (const m of body.matchAll(VAR_RE)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/**
 * The template body as Meta expects it for approval: {{customer_name}} → {{1}}, {{event_date}} → {{2}}…
 * A variable used twice keeps its number. `order` is what each number stands for.
 */
export function toMetaTemplate(body: string): { text: string; order: string[] } {
  const order = templateVariablesInOrder(body);
  const text = body.replace(VAR_RE, (_, k: string) => `{{${order.indexOf(k) + 1}}}`);
  return { text, order };
}

/** Variables a template needs that have no value. */
export function missingVariables(body: string, vars: Record<string, string | null | undefined>): string[] {
  return templateVariablesInOrder(body).filter((k) => !(vars[k] ?? '').toString().trim());
}

/**
 * Variables a sentence can do without: when one has no value, the sentence that uses it is left
 * out of an editable message instead of showing "[valid until]". A quotation without an end date,
 * or a quick quotation sent from a lead (no link yet), reads as a normal message.
 */
export const OPTIONAL_VARIABLES = ['valid_until', 'quotation_link', 'quotation_number'] as const;

/** The template with every sentence (or line) that uses an empty optional variable removed. */
export function withoutEmptyOptional(body: string, vars: Record<string, string | null | undefined>, optional: readonly string[] = OPTIONAL_VARIABLES): string {
  const empty = optional.filter((k) => !(vars[k] ?? '').toString().trim());
  if (!empty.length) return body;
  const uses = (text: string) => [...text.matchAll(VAR_RE)].some((m) => empty.includes(m[1]));
  return body
    .split('\n')
    .map((line) => (uses(line) ? line.split(/(?<=[.!?])\s+/).filter((s) => !uses(s)).join(' ') : line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const STOP_WORDS = new Set(['STOP', 'STOP ALL', 'STOPALL', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT', 'OPT-OUT']);
const START_WORDS = new Set(['START', 'UNSTOP', 'SUBSCRIBE', 'OPT IN', 'OPTIN', 'OPT-IN']);

/**
 * An opt-out or opt-in keyword, only when it is the whole message ("stop", "STOP!", "Unsubscribe").
 * Words like "cancel" are deliberately not keywords: a client may mean their booking.
 */
export function consentKeyword(text: string | null | undefined): 'STOP' | 'START' | null {
  const t = (text ?? '')
    .trim()
    .toUpperCase()
    .replace(/[.!?,;:"'*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (STOP_WORDS.has(t)) return 'STOP';
  if (START_WORDS.has(t)) return 'START';
  return null;
}

/** Delivery progress. A status update may only move a message forward. */
export const STATUS_RANK: Record<string, number> = { PREPARED: 0, QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3 };

/** Whether a webhook status may replace the stored one (read stays read; failed only before delivery). */
export function statusMayAdvance(current: string, next: string): boolean {
  if (current === next) return false;
  if (current === 'FAILED' || current === 'RECEIVED') return false;
  if (next === 'FAILED') return (STATUS_RANK[current] ?? 0) <= STATUS_RANK.SENT;
  return (STATUS_RANK[next] ?? -1) > (STATUS_RANK[current] ?? 0);
}

/** Until when free text can be sent, given the client's last message time. */
export function serviceWindowEnds(lastInboundAt: string | Date | null | undefined): Date | null {
  if (!lastInboundAt) return null;
  return new Date(new Date(lastInboundAt).getTime() + SERVICE_WINDOW_HOURS * 3600_000);
}

export function insideServiceWindow(lastInboundAt: string | Date | null | undefined, now = new Date()): boolean {
  const ends = serviceWindowEnds(lastInboundAt);
  return !!ends && ends.getTime() > now.getTime();
}
