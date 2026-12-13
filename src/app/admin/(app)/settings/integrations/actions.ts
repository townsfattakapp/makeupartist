'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { UserError } from '@/lib/server/errors';
import { audit } from '@/lib/server/security';
import { normalizePhone } from '@/lib/format';
import { optStr, reqStr } from '@/lib/server/validation';
import { sendTemplate, sendText, WhatsAppApiError } from '@/lib/server/whatsapp/cloud';
import { whatsappConfig } from '@/lib/server/whatsapp/config';
import { logIntegrationEvent } from '@/lib/server/whatsapp/events';
import { lastInboundAt, recordOutbound } from '@/lib/server/whatsapp/send';
import { insideServiceWindow } from '@/lib/whatsapp';

/**
 * Send one message to check the connection. "hello_world" is the template Meta creates for
 * every new WhatsApp Business account; plain text only reaches a number that wrote to the
 * studio in the last 24 hours.
 */
export const testSendAction = action(
  'settings.manage',
  z.object({
    to: reqStr('Phone number', 30),
    mode: z.enum(['hello_world', 'text']),
    body: optStr(1000),
  }),
  async ({ to, mode, body }, user) => {
    const cfg = whatsappConfig();
    if (!cfg.canSend) throw new UserError('Set WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the server first.');
    const phone = normalizePhone(to);
    if (!phone) throw new UserError('Enter a valid mobile number, with the country code if it is not Indian.');
    const text = (body ?? '').trim() || 'Test message from the studio admin. WhatsApp is connected.';
    if (mode === 'text' && !insideServiceWindow(await lastInboundAt(phone))) {
      throw new UserError('Plain text only reaches a number that messaged the studio in the last 24 hours. Send any message to the studio number first, or use the hello_world template.');
    }
    const shown = mode === 'text' ? text : 'Template hello_world (Meta’s sample message).';
    try {
      const res = mode === 'text' ? await sendText(phone, text) : await sendTemplate(phone, 'hello_world', 'en_US', []);
      await recordOutbound({ to: phone, body: shown, templateKey: null, messageType: mode === 'text' ? 'text' : 'template', status: 'SENT', providerMessageId: res.id, links: {}, userId: user.id });
      await logIntegrationEvent('test_send', `Test message accepted by WhatsApp (${mode === 'text' ? 'text' : 'hello_world'}).`);
      await audit(user, 'whatsapp.test_send', 'integration', null, `Sent a WhatsApp test message to +${phone}`);
      return { ok: true };
    } catch (err) {
      if (!(err instanceof WhatsAppApiError)) throw err;
      await recordOutbound({
        to: phone,
        body: shown,
        templateKey: null,
        messageType: mode === 'text' ? 'text' : 'template',
        status: 'FAILED',
        error: err.message,
        errorCode: err.code,
        links: {},
        userId: user.id,
      });
      await logIntegrationEvent('test_send', `Test message refused: ${err.message}`);
      throw new UserError(`WhatsApp refused the test message: ${err.message}`);
    }
  },
);
