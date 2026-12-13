'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { saveAutomation } from '@/lib/server/whatsapp/automations';
import { CLIENT_EVENTS, type ClientEvent } from '@/lib/constants';

const EVENTS = Object.keys(CLIENT_EVENTS) as [ClientEvent, ...ClientEvent[]];

export const saveAutomationAction = action(
  'settings.manage',
  z.object({
    event: z.enum(EVENTS),
    enabled: z.boolean(),
    templateKey: z.string().regex(/^[a-z0-9_]{2,60}$/, 'Choose a template.'),
    offsetHours: z.number().int().min(-720).max(720).nullable(),
  }),
  async ({ event, ...input }, user) => {
    await saveAutomation(event, input, user);
    return null;
  },
);
