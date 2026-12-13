'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { listTemplates, logPreparedMessage, messageContext, renderTemplate, saveTemplate } from '@/lib/server/domain/messages';
import { normalizePhone, whatsappLink } from '@/lib/format';
import { UserError } from '@/lib/server/errors';
import { bool, optStr, optUuid, reqStr } from '@/lib/server/validation';
import { sendManual, whatsappReach } from '@/lib/server/whatsapp/send';
import { markConversationSeen, markReadyOpened, sendReadyViaApi, skipReady } from '@/lib/server/whatsapp/inbox';
import { skipQueuedForPhone } from '@/lib/server/whatsapp/dispatch';
import { recordWhatsappConsent } from '@/lib/server/domain/consent';
import { tx } from '@/lib/server/db';
import { assertQuotationSendable, noteQuotationMessage } from '@/lib/server/domain/quotations';
import { withoutEmptyOptional } from '@/lib/whatsapp';
import { audit } from '@/lib/server/security';

const links = {
  leadId: optUuid.optional(),
  customerId: optUuid.optional(),
  bookingId: optUuid.optional(),
  projectId: optUuid.optional(),
  // Sending from a quotation: fills its link and amounts, and records that it was sent.
  quotationId: optUuid.optional(),
};
const phoneDigits = z.string().regex(/^\d{8,15}$/, 'Invalid phone number.');

/** Templates rendered for a specific record, plus what the WhatsApp API can do for this client now. */
export const prepareMessagesAction = action('messages.send', z.object(links), async (l) => {
  const [templates, ctx] = await Promise.all([listTemplates(true), messageContext(l)]);
  const reach = await whatsappReach(ctx.to, { customerId: ctx.customerId, leadId: ctx.leadId });
  return {
    to: ctx.to,
    customerId: ctx.customerId,
    reach,
    templates: templates
      .filter((t) => t.channel === 'WHATSAPP')
      .map((t) => ({ key: t.key, name: t.name, body: renderTemplate(withoutEmptyOptional(t.body, ctx.vars, ctx.optional), ctx.vars), approved: !!t.waTemplateName })),
  };
});

/** Log the message and return the wa.me link to open. */
export const openWhatsAppAction = action(
  'messages.send',
  z.object({ ...links, to: reqStr('Phone number', 30), body: reqStr('Message', 2000), templateKey: optStr(60).optional() }),
  async ({ quotationId, ...input }, user) => {
    const url = whatsappLink(input.to, input.body);
    if (!url) throw new UserError('That phone number cannot be used for WhatsApp.');
    if (quotationId) await assertQuotationSendable(quotationId);
    await logPreparedMessage(input, user);
    if (quotationId) await noteQuotationMessage(quotationId, { body: input.body, templateKey: input.templateKey ?? null, via: 'WHATSAPP_LINK' }, user);
    return { url };
  },
);

/** Send through the WhatsApp Business API (text inside the 24-hour window, approved template outside it). */
export const sendWhatsAppAction = action(
  'messages.send',
  z.object({ ...links, to: reqStr('Phone number', 30), body: optStr(4000), templateKey: optStr(60).optional() }),
  async ({ to, body, templateKey, ...l }, user) => {
    if (l.quotationId) await assertQuotationSendable(l.quotationId);
    const res = await sendManual({ to, body: body ?? '', templateKey: templateKey ?? null, links: l }, user);
    if (l.quotationId) await noteQuotationMessage(l.quotationId, { body: body ?? '', templateKey: templateKey ?? null, via: 'WHATSAPP_API' }, user);
    return res;
  },
);

/** Reply in a conversation. Links follow the client record that owns the number. */
export const replyAction = action(
  'messages.send',
  z.object({ phone: phoneDigits, body: optStr(4000), templateKey: optStr(60).optional(), customerId: optUuid.optional(), leadId: optUuid.optional() }),
  async ({ phone, body, templateKey, customerId, leadId }, user) => {
    return sendManual({ to: phone, body: body ?? '', templateKey: templateKey ?? null, links: { customerId, leadId } }, user);
  },
);

export const markSeenAction = action('messages.send', z.object({ phone: phoneDigits }), async ({ phone }) => {
  const p = normalizePhone(phone);
  return p ? markConversationSeen(p) : 0;
});

export const readyOpenedAction = action('messages.send', z.object({ id: z.uuid(), body: optStr(4000) }), async ({ id, body }, user) => {
  await markReadyOpened(id, body ?? '', user);
  return null;
});

export const readySendAction = action('messages.send', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await sendReadyViaApi(id, user);
  return null;
});

export const readySkipAction = action('messages.send', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await skipReady(id, user);
  return null;
});

export const saveTemplateAction = action(
  'templates.manage',
  z.object({
    id: optUuid,
    key: z.string().regex(/^[a-z0-9_]{2,60}$/, 'Use lowercase letters, numbers and underscores.'),
    name: reqStr('Name', 120),
    channel: z.enum(['WHATSAPP', 'SMS', 'EMAIL']),
    subject: optStr(200),
    body: reqStr('Message', 2000),
    isActive: bool,
    waTemplateName: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() ? v.trim() : null),
      z.string().regex(/^[a-z0-9_]{1,512}$/, 'Meta template names use lowercase letters, numbers and underscores.').nullable(),
    ),
    waLanguage: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() ? v.trim() : 'en'),
      z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, 'Use a language code such as en, en_US or hi.'),
    ),
  }),
  async ({ id, ...t }, user) => {
    await saveTemplate(id, t, user);
    return null;
  },
);

/** A team member records the client's WhatsApp decision (agreed in person, by phone, or asked to stop). */
export const recordConsentAction = action(
  'messages.send',
  z.object({
    phone: phoneDigits,
    customerId: optUuid.optional(),
    leadId: optUuid.optional(),
    consent: z.enum(['OPTED_IN', 'OPTED_OUT']),
  }),
  async ({ phone, customerId, leadId, consent }, user) => {
    const p = normalizePhone(phone);
    if (!p) throw new UserError('Invalid phone number.');
    await tx(async (db) => {
      const r = await recordWhatsappConsent({ consent, source: 'STAFF', customerId, leadId, phoneNormalized: p }, user, db);
      if (consent === 'OPTED_OUT') await skipQueuedForPhone(p, `Opt-out recorded by ${user.name}.`, db, { customerId, leadId });
      await audit(
        user,
        consent === 'OPTED_IN' ? 'whatsapp.opt_in' : 'whatsapp.opt_out',
        r.customers[0] ? 'customer' : 'lead',
        r.customers[0] ?? r.leads[0] ?? null,
        `${consent === 'OPTED_IN' ? 'Recorded WhatsApp agreement' : 'Recorded WhatsApp opt-out'} for +${p}`,
        null,
        db,
      );
    });
    return null;
  },
);
