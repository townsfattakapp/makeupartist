'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { action, requireUser } from '@/lib/server/auth/guard';
import {
  archiveService,
  deleteAddon,
  deleteCategory,
  deleteFaq,
  deleteInstagramPost,
  deleteLook,
  deleteTestimonial,
  findMediaUsage,
  moveContent,
  nextDisplayOrder,
  saveAddon,
  saveCategory,
  saveFaq,
  saveInstagramPost,
  saveLook,
  saveService,
  saveTestimonial,
} from '@/lib/server/domain/content';
import { deleteMediaFile, listMediaFiles, storeFile, type StoredFile } from '@/lib/server/domain/files';
import { updateSettings, type StudioSettings } from '@/lib/server/domain/settings';
import { audit } from '@/lib/server/security';
import { UserError, toActionError } from '@/lib/server/errors';
import type { ActionResult } from '@/lib/action-result';
import { SERVICE_CATEGORIES } from '@/lib/constants';
import { bool, int, lines, optDate, optEmail, optInt, optMoney, optStr, optUuid, reqStr } from '@/lib/server/validation';

const PERMISSION = 'content.manage' as const;

/** Public pages read this content; refresh every cached page after a change. */
function refreshSite() {
  revalidatePath('/', 'layout');
}

// Images on the public site come from the media library (/media/<id>) or the bundled
// placeholders (/assets/<file>). External URLs are refused so the site never hot-links.
const MEDIA_RE = /^\/(media\/[0-9a-f-]{36}|assets\/[\w.-]+)$/i;
const mediaUrl = (label: string) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string({ error: `Choose ${label}.` }).regex(MEDIA_RE, `Choose ${label} from the media library.`));
const optMediaUrl = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null),
  z.string().regex(MEDIA_RE, 'Choose an image from the media library.').nullable(),
);
const mediaList = z.array(mediaUrl('an image')).max(30, 'Up to 30 images.').default([]);
const optHttps = (label: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null),
    z.url({ protocol: /^https$/, error: `${label} must be a full https:// link.` }).max(500).nullable(),
  );

// ---------------------------------------------------------------------------
// Prices on the website (one switch for services, packages, add-ons, courses and policy charges)
// ---------------------------------------------------------------------------

export const setShowPricesAction = action(PERMISSION, z.object({ showPrices: bool }), async ({ showPrices }, user) => {
  await updateSettings({ showPrices });
  await audit(user, 'update', 'settings', null, showPrices ? 'Prices shown on the website' : 'Prices hidden on the website (on request)');
  refreshSite();
  return null;
});

// Packages on the website (off: packages are the team's own pricing tiers, picked when quoting)
export const setShowPackagesAction = action(PERMISSION, z.object({ showPackages: bool }), async ({ showPackages }, user) => {
  await updateSettings({ showPackages });
  await audit(user, 'update', 'settings', null, showPackages ? 'Packages shown on the website' : 'Packages hidden on the website (team only)');
  refreshSite();
  return null;
});

// ---------------------------------------------------------------------------
// Studio profile (public-facing identity and contact details)
// ---------------------------------------------------------------------------

export const saveProfileAction = action(
  PERMISSION,
  z.object({
    studioName: reqStr('Studio name', 120),
    tagline: optStr(160),
    artistName: optStr(120),
    aboutIntro: optStr(1200),
    bio: optStr(6000),
    philosophy: optStr(3000),
    experienceYears: optInt(0, 80),
    expertise: lines,
    achievements: lines,
    certifications: lines,
    artistPhotoUrl: optMediaUrl,
    heroImageUrl: optMediaUrl,
    contactEmail: optEmail,
    phone: optStr(30),
    whatsapp: optStr(30),
    instagramHandle: z.preprocess((v) => (typeof v === 'string' ? v.trim().replace(/^@/, '') : v), z.string().regex(/^[\w.]{0,30}$/, 'Enter the handle without spaces, e.g. kumkumpatel.mua')),
    facebookUrl: optHttps('Facebook link'),
    youtubeUrl: optHttps('YouTube link'),
    address: optStr(400),
    city: optStr(120),
    mapUrl: optHttps('Map link'),
    serviceAreas: lines,
    responseTimeHours: int('Reply time', 1, 168),
    publicWhatsappMessage: optStr(500),
    seoTitle: optStr(70),
    seoDescription: optStr(170),
  }),
  async (input, user) => {
    const digits = (s: string | null) => (s ? s.replace(/\D/g, '').length : 0);
    if (input.phone && digits(input.phone) < 8) throw new UserError('Enter a valid phone number.', { phone: 'Enter a valid phone number.' });
    if (input.whatsapp && digits(input.whatsapp) < 8) throw new UserError('Enter a valid WhatsApp number.', { whatsapp: 'Enter a valid WhatsApp number.' });
    // Optional text columns are nullable; blank fields are stored as NULL (readers treat NULL as empty).
    await updateSettings(input as unknown as Partial<StudioSettings>);
    await audit(user, 'update', 'settings', null, 'Updated the website profile');
    refreshSite();
    return null;
  },
);

// ---------------------------------------------------------------------------
// Services, packages and add-ons
// ---------------------------------------------------------------------------

const packageSchema = z.object({
  id: optUuid.optional(),
  name: reqStr('Package name', 120),
  description: optStr(1000),
  price: optMoney,
  durationMinutes: optInt(15, 1440),
  inclusions: lines,
  isActive: bool,
});

export const saveServiceAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    title: reqStr('Title', 200),
    slug: optStr(200),
    category: z.enum(SERVICE_CATEGORIES as [string, ...string[]], { error: 'Choose a category.' }),
    shortDescription: reqStr('Short description', 400),
    fullDescription: reqStr('Full description', 8000),
    priceFrom: optMoney,
    priceType: z.enum(['FIXED', 'STARTING_AT', 'ON_REQUEST']),
    durationMinutes: int('Duration', 15, 1440),
    inclusions: lines,
    preparationGuide: optStr(4000),
    travelPolicy: optStr(4000),
    imageUrl: optMediaUrl,
    galleryUrls: mediaList,
    isFeatured: bool,
    isActive: bool,
    displayOrder: optInt(0, 100000),
    packages: z.array(packageSchema).max(12, 'Up to 12 packages per service.').default([]),
  }),
  async ({ id, displayOrder, ...input }, user) => {
    const savedId = await saveService(
      id ?? null,
      {
        ...input,
        slug: input.slug ?? undefined,
        displayOrder: displayOrder ?? (await nextDisplayOrder('services')),
        packages: input.packages.map((p) => ({ ...p, id: p.id ?? undefined })),
      },
      user,
    );
    refreshSite();
    return { id: savedId };
  },
);

export const archiveServiceAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveService(id, user);
  refreshSite();
  return null;
});

export const saveAddonAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    name: reqStr('Name', 120),
    description: optStr(500),
    price: optMoney,
    serviceId: optUuid,
    displayOrder: optInt(0, 100000),
    isActive: bool,
  }),
  async ({ id, displayOrder, ...input }, user) => {
    await saveAddon(id ?? null, { ...input, displayOrder: displayOrder ?? (await nextDisplayOrder('addons')) }, user);
    refreshSite();
    return null;
  },
);

export const deleteAddonAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteAddon(id, user);
  refreshSite();
  return null;
});

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

export const saveLookAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    title: reqStr('Title', 200),
    slug: optStr(200),
    categoryId: optUuid,
    excerpt: optStr(400),
    description: optStr(6000),
    primaryImageUrl: mediaUrl('a cover image'),
    galleryUrls: mediaList,
    beforeImageUrl: optMediaUrl,
    afterImageUrl: optMediaUrl,
    serviceId: optUuid,
    eventDate: optDate,
    productsUsed: lines,
    keyTechniques: lines,
    isFeatured: bool,
    status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
    displayOrder: optInt(0, 100000),
  }),
  async ({ id, displayOrder, ...input }, user) => {
    const savedId = await saveLook(
      id ?? null,
      {
        ...input,
        slug: input.slug ?? undefined,
        excerpt: input.excerpt ?? '',
        description: input.description ?? '',
        displayOrder: displayOrder ?? (await nextDisplayOrder('looks')),
      },
      user,
    );
    refreshSite();
    return { id: savedId };
  },
);

export const deleteLookAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteLook(id, user);
  refreshSite();
  return null;
});

export const saveCategoryAction = action(
  PERMISSION,
  z.object({ id: optUuid.optional(), name: reqStr('Name', 100), displayOrder: optInt(0, 100000) }),
  async ({ id, name, displayOrder }, user) => {
    await saveCategory(id ?? null, name, displayOrder ?? (await nextDisplayOrder('categories')), user);
    refreshSite();
    return null;
  },
);

export const deleteCategoryAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteCategory(id, user);
  refreshSite();
  return null;
});

// ---------------------------------------------------------------------------
// Reviews, FAQs, Instagram
// ---------------------------------------------------------------------------

export const saveTestimonialAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    clientName: reqStr('Client name', 120),
    eventType: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(1, 'Choose the occasion.').max(100)),
    quote: reqStr('Review', 2000),
    location: optStr(100),
    rating: optInt(1, 5),
    source: optStr(120),
    reviewDate: optDate,
    consentObtained: bool,
    isPublished: bool,
    isFeatured: bool,
    displayOrder: optInt(0, 100000),
  }),
  async ({ id, displayOrder, ...t }, user) => {
    if (t.isPublished && !t.consentObtained) {
      throw new UserError('Record the client’s consent before publishing their review.', { consentObtained: 'Required to publish' });
    }
    await saveTestimonial(id ?? null, { ...t, displayOrder: displayOrder ?? (await nextDisplayOrder('testimonials')) }, user);
    refreshSite();
    return null;
  },
);

export const deleteTestimonialAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteTestimonial(id, user);
  refreshSite();
  return null;
});

export const saveFaqAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    question: reqStr('Question', 500),
    answer: reqStr('Answer', 4000),
    category: reqStr('Topic', 100),
    isPublished: bool,
    displayOrder: optInt(0, 100000),
  }),
  async ({ id, displayOrder, ...f }, user) => {
    await saveFaq(id ?? null, { ...f, displayOrder: displayOrder ?? (await nextDisplayOrder('faqs')) }, user);
    refreshSite();
    return null;
  },
);

export const deleteFaqAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteFaq(id, user);
  refreshSite();
  return null;
});

export const saveInstagramPostAction = action(
  PERMISSION,
  z.object({
    id: optUuid.optional(),
    mediaUrl: mediaUrl('a photo or video'),
    mediaType: z.enum(['IMAGE', 'VIDEO']),
    caption: optStr(2200),
    permalink: z.preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null),
      z
        .url({ protocol: /^https$/, hostname: /^(www\.)?instagram\.com$/, error: 'Paste the post link from Instagram (https://www.instagram.com/p/…).' })
        .max(500)
        .nullable(),
    ),
    isFeatured: bool,
    consentObtained: bool,
    displayOrder: optInt(0, 100000),
  }),
  async ({ id, displayOrder, ...p }, user) => {
    await saveInstagramPost(id ?? null, { ...p, caption: p.caption ?? '', displayOrder: displayOrder ?? (await nextDisplayOrder('instagram')) }, user);
    refreshSite();
    return null;
  },
);

export const deleteInstagramPostAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteInstagramPost(id, user);
  refreshSite();
  return null;
});

export const moveContentAction = action(
  PERMISSION,
  z.object({
    kind: z.enum(['services', 'looks', 'categories', 'testimonials', 'faqs', 'instagram', 'addons']),
    id: z.uuid(),
    direction: z.enum(['up', 'down']),
  }),
  async ({ kind, id, direction }, user) => {
    await moveContent(kind, id, direction, user);
    refreshSite();
    return null;
  },
);

// ---------------------------------------------------------------------------
// Media library
// ---------------------------------------------------------------------------

export const listMediaAction = action(PERMISSION, z.object({}), async () => listMediaFiles());

/** Upload one or more public website images (JPG, PNG, WebP, AVIF) or short MP4 clips. */
export async function uploadMediaAction(fd: FormData): Promise<ActionResult<StoredFile[]>> {
  try {
    const user = await requireUser(PERMISSION);
    const files = fd.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return { ok: false, error: 'Choose at least one file.' };
    if (files.length > 12) return { ok: false, error: 'Upload up to 12 files at a time.' };
    const stored: StoredFile[] = [];
    for (const file of files) {
      try {
        stored.push(await storeFile(file, 'MEDIA', { user, isPublic: true }));
      } catch (err) {
        if (err instanceof UserError) throw new UserError(`${file.name}: ${err.message}`);
        throw err;
      }
    }
    await audit(user, 'upload', 'media', stored[0]?.id ?? null, `Uploaded ${stored.length} media file${stored.length === 1 ? '' : 's'}`);
    return { ok: true, data: stored };
  } catch (err) {
    return toActionError(err);
  }
}

export const deleteMediaAction = action(PERMISSION, z.object({ id: z.uuid() }), async ({ id }, user) => {
  const usage = await findMediaUsage(`/media/${id}`);
  if (usage.length) throw new UserError(`This file is still shown on the website (${usage.slice(0, 3).join(', ')}${usage.length > 3 ? '…' : ''}). Replace it there first.`);
  if (!(await deleteMediaFile(id))) throw new UserError('File not found.');
  await audit(user, 'delete', 'media', id, 'Deleted media file');
  return null;
});
