import 'server-only';
import { z } from 'zod';
import { publicAvailability } from '@/lib/availability';
import { EVENT_TYPES } from '@/lib/constants';
import { formatDate, money, todayISO } from '@/lib/format';
import { loadBlocks, loadHeld } from '@/lib/server/domain/bookings';
import { getPublicServices } from '@/lib/server/domain/content';
import { createLead } from '@/lib/server/domain/leads';
import { enqueueClientMessage } from '@/lib/server/domain/outbox';
import { getSettings } from '@/lib/server/domain/settings';
import { UserError } from '@/lib/server/errors';
import { rateLimit } from '@/lib/server/security';
import {
  HEARD_FROM_OPTIONS,
  MAX_PEOPLE,
  PHONE_HINT,
  UNSURE,
  computeEstimate,
  isValidPhone,
  timeLabel,
  timeSlots,
  type CatalogService,
} from '@/components/site/booking/shared';

// The website booking request, after the bot and rate-limit checks in actions.ts. Kept apart from
// the Server Action so it can be tested directly. It creates a LEAD only: it never creates a
// booking and never holds or blocks a date.

const text = (max: number) => z.string().trim().max(max, 'Too long.');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const bookingRequestSchema = z
  .object({
    serviceId: z.uuid('Choose a service.'),
    packageId: z.union([z.uuid(), z.literal(UNSURE)]).nullable(),
    addonIds: z.array(z.uuid()).max(20),
    eventType: z.enum(EVENT_TYPES as [string, ...string[]], { error: 'Choose the type of event.' }),
    peopleCount: z.number({ error: 'Enter how many people need makeup.' }).int().min(1, 'At least one person.').max(MAX_PEOPLE, `For more than ${MAX_PEOPLE} people, please write to us.`),
    date: z.string().regex(ISO_DATE, 'Choose a date.'),
    timeMode: z.enum(['READY_BY', 'START_AT']),
    time: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.')]),
    flexible: z.boolean(),
    locationType: z.enum(['STUDIO', 'ON_LOCATION'], { error: 'Tell us where the makeup will happen.' }),
    venue: text(200),
    area: text(120),
    name: z.string().trim().min(2, 'Enter your name.').max(120, 'Name is too long.'),
    phone: z.string().trim().refine(isValidPhone, PHONE_HINT),
    whatsappSame: z.boolean(),
    whatsapp: z.string().trim().max(30),
    email: z.union([z.literal(''), z.email('Enter a valid email address.').max(200)]),
    notes: text(2000),
    heardFrom: z.union([z.literal(''), z.enum(HEARD_FROM_OPTIONS as [string, ...string[]])]),
    consent: z.literal(true, { error: 'Please agree to the booking policy and terms so we can reply to your request.' }),
    whatsappUpdates: z.boolean().default(false),
    photoConsent: z.boolean().default(false),
    // Bot traps: a hidden field people never fill, and how long the form was open.
    website: z.string().max(200),
    startedAt: z.number(),
  })
  .superRefine((v, ctx) => {
    if (!v.time && !v.flexible) ctx.addIssue({ code: 'custom', path: ['time'], message: 'Choose a time, or tell us you are flexible.' });
    if (v.locationType === 'ON_LOCATION' && v.area.length < 2) ctx.addIssue({ code: 'custom', path: ['area'], message: 'Enter the area or city.' });
    if (!v.whatsappSame && v.whatsapp && !isValidPhone(v.whatsapp)) ctx.addIssue({ code: 'custom', path: ['whatsapp'], message: PHONE_HINT });
  });

export type BookingRequestInput = z.input<typeof bookingRequestSchema>;
export type BookingRequest = z.output<typeof bookingRequestSchema>;

/**
 * Check a parsed request against the live catalogue, settings and calendar, then record it as a
 * lead with what the client agreed to, and queue the "request received" message.
 * Throws UserError (with field errors) when something has changed since the form was filled in.
 */
export async function recordBookingRequest(v: BookingRequest): Promise<{ leadId: string; reference: string }> {
  const [settings, services] = await Promise.all([getSettings(), getPublicServices()]);
  const service = services.find((s) => s.id === v.serviceId);
  if (!service) throw new UserError('That service is no longer offered. Please choose another.', { serviceId: 'Choose a service.' });
  // With no packages on the website (the studio keeps them to itself), a package answer from an
  // older page is ignored: the team picks the package when they quote.
  if (!service.packages.length) v = { ...v, packageId: null };
  const pkg = v.packageId && v.packageId !== UNSURE ? service.packages.find((p) => p.id === v.packageId) : undefined;
  if (v.packageId && v.packageId !== UNSURE && !pkg) throw new UserError('That package is no longer offered. Please choose again.', { packageId: 'Choose a package.' });
  const addons = service.addons.filter((a) => v.addonIds.includes(a.id));
  if (addons.length !== new Set(v.addonIds).size) throw new UserError('An add-on you chose is no longer offered. Please review your add-ons.', { addonIds: 'Review your add-ons.' });

  if (v.time && !timeSlots(settings.earliestStart, settings.latestStart).includes(v.time)) {
    throw new UserError('Please choose one of the listed times.', { time: 'Choose one of the listed times.' });
  }
  if (v.locationType === 'STUDIO' && !settings.address) {
    throw new UserError('Please tell us where the makeup will happen.', { locationType: 'Choose a location.' });
  }

  // Live check: the date must still be open. A request never holds the date.
  const today = todayISO();
  const rules = {
    dailyCapacity: settings.dailyCapacity,
    travelBufferMinutes: settings.travelBufferMinutes,
    defaultSessionMinutes: settings.defaultSessionMinutes,
    workingDays: settings.workingDays,
    minNoticeDays: settings.minNoticeDays,
    bookingWindowMonths: settings.bookingWindowMonths,
  };
  const [held, blocks] = await Promise.all([loadHeld(v.date, v.date), loadBlocks(v.date, v.date)]);
  const state = publicAvailability(v.date, v.date, today, { rules, held, blocks })[v.date];
  if (state !== 'available' && state !== 'limited') {
    throw new UserError(`${formatDate(v.date, 'long')} is no longer available. Please choose another date.`, { date: 'This date has just been taken. Choose another.' });
  }

  // Counted only for complete, valid requests, so a taken date never locks anyone out.
  const phoneDigits = v.phone.replace(/\D/g, '').slice(-10);
  const byPhone = await rateLimit(`book:phone:${phoneDigits}`, 3, 86_400);
  if (!byPhone.ok) {
    throw new UserError('We already have requests from this number today. We will be in touch soon, or you can message us directly.');
  }

  const catalogService: CatalogService = {
    id: service.id,
    slug: service.slug,
    title: service.title,
    category: service.category,
    shortDescription: service.shortDescription,
    priceFrom: service.priceFrom,
    priceType: service.priceType,
    imageUrl: service.imageUrl,
    packages: service.packages.map((p) => ({ id: p.id, name: p.name, description: p.description, price: p.price, inclusions: p.inclusions })),
    addons: service.addons.map((a) => ({ id: a.id, name: a.name, description: a.description, price: a.price })),
  };
  const estimate = computeEstimate(catalogService, v);

  const location = v.locationType === 'STUDIO' ? 'At the studio' : [v.venue, v.area].filter(Boolean).join(', ');
  const whatsapp = v.whatsappSame ? v.phone : v.whatsapp || null;
  const message = [
    `Service: ${service.title}${pkg ? `, ${pkg.name} package` : v.packageId === UNSURE ? ' (not sure which package yet)' : ''}`,
    addons.length ? `Add-ons: ${addons.map((a) => a.name).join(', ')}` : null,
    `Time: ${timeLabel(v) || 'Not given'}`,
    `Where: ${location}`,
    v.heardFrom ? `Heard about us: ${v.heardFrom}` : null,
    estimate ? `Website estimate shown: from ${money(estimate.amount)}${v.peopleCount > 1 ? ' (one person)' : ''}` : null,
    v.notes ? `\nNotes from the client:\n${v.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const lead = await createLead(
    {
      name: v.name,
      phone: v.phone,
      whatsapp,
      email: v.email || null,
      source: 'WEBSITE',
      serviceId: service.id,
      packageId: pkg?.id ?? null,
      eventType: v.eventType,
      eventDate: v.date,
      preferredTime: timeLabel(v) || null,
      location,
      peopleCount: v.peopleCount,
      message,
    },
    null,
    {
      followUpInHours: Math.max(1, Math.min(settings.responseTimeHours, 4)),
      // The policy version the client read, and their own choices on WhatsApp and photos.
      consent: { termsVersion: settings.policiesVersion, whatsapp: v.whatsappUpdates, photos: v.photoConsent },
    },
  );
  await enqueueClientMessage({ event: 'LEAD_RECEIVED', dedupeKey: `LEAD_RECEIVED:${lead.id}`, links: { leadId: lead.id } });
  return { leadId: lead.id, reference: lead.reference };
}
