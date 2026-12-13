import 'server-only';
import { cache } from 'react';
import { exec, many, one, tx } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import type { PriceType } from '@/lib/constants';
import { slugify } from '@/lib/format';
import { withoutServicePrices } from '@/lib/public-prices';
import { getSettings } from './settings';

/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Services, packages, add-ons
// ---------------------------------------------------------------------------

export interface ServicePackage {
  id: string;
  serviceId: string;
  name: string;
  description: string | null;
  price: number | null;
  durationMinutes: number | null;
  inclusions: string[];
  displayOrder: number;
  isActive: boolean;
}

export interface Addon {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  serviceId: string | null;
  displayOrder: number;
  isActive: boolean;
}

export interface Service {
  id: string;
  title: string;
  slug: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  priceFrom: number | null;
  priceType: PriceType;
  /** As entered in the admin (priceFrom/priceType above follow the cheapest package). */
  storedPriceFrom: number | null;
  storedPriceType: PriceType;
  durationMinutes: number;
  inclusions: string[];
  preparationGuide: string | null;
  travelPolicy: string | null;
  imageUrl: string | null;
  galleryUrls: string[];
  isFeatured: boolean;
  isActive: boolean;
  displayOrder: number;
  packages: ServicePackage[];
  addons: Addon[];
}

function mapPackage(r: any): ServicePackage {
  return {
    id: r.id,
    serviceId: r.service_id,
    name: r.name,
    description: r.description,
    price: r.price,
    durationMinutes: r.duration_minutes,
    inclusions: r.inclusions ?? [],
    displayOrder: r.display_order,
    isActive: r.is_active,
  };
}

function mapAddon(r: any): Addon {
  return { id: r.id, name: r.name, description: r.description, price: r.price, serviceId: r.service_id, displayOrder: r.display_order, isActive: r.is_active };
}

export async function listServices(opts: { includeInactive?: boolean } = {}): Promise<Service[]> {
  const [rows, packages, addons] = await Promise.all([
    many(`SELECT * FROM services WHERE deleted_at IS NULL ${opts.includeInactive ? '' : 'AND is_active'} ORDER BY display_order, title`),
    many(`SELECT * FROM service_packages ${opts.includeInactive ? '' : 'WHERE is_active'} ORDER BY display_order, price NULLS LAST`),
    many(`SELECT * FROM service_addons ${opts.includeInactive ? '' : 'WHERE is_active'} ORDER BY display_order, name`),
  ]);
  return rows.map((r) => {
    const pk = packages.filter((p) => p.service_id === r.id).map(mapPackage);
    const prices = pk.map((p) => p.price).filter((p): p is number => p !== null);
    // A service's public "from" price follows its cheapest active package when packages exist.
    const priceFrom = prices.length ? Math.min(...prices) : r.price_from;
    return {
      id: r.id,
      title: r.title,
      slug: r.slug,
      category: r.category,
      shortDescription: r.short_description,
      fullDescription: r.full_description,
      priceFrom,
      priceType: (prices.length ? (pk.length > 1 ? 'STARTING_AT' : r.price_type === 'ON_REQUEST' ? 'STARTING_AT' : r.price_type) : r.price_type) as PriceType,
      storedPriceFrom: r.price_from,
      storedPriceType: (r.price_type ?? 'STARTING_AT') as PriceType,
      durationMinutes: r.duration_minutes,
      inclusions: r.inclusions ?? [],
      preparationGuide: r.preparation_guide,
      travelPolicy: r.travel_policy,
      imageUrl: r.image_url,
      galleryUrls: r.gallery_urls ?? [],
      isFeatured: r.is_featured,
      isActive: r.is_active,
      displayOrder: r.display_order,
      packages: pk,
      addons: addons.filter((a) => a.service_id === null || a.service_id === r.id).map(mapAddon),
    };
  });
}

/** Services as the website shows them: without any amounts when the studio hides its prices. */
export const getPublicServices = cache(async () => {
  const [services, settings] = await Promise.all([listServices(), getSettings()]);
  return settings.showPrices ? services : services.map(withoutServicePrices);
});

/** Admin lookup: includes inactive services and packages, excludes archived services. */
export async function getServiceForEdit(id: string): Promise<Service | null> {
  return (await listServices({ includeInactive: true })).find((s) => s.id === id) ?? null;
}

export async function getServiceBySlug(slug: string): Promise<Service | null> {
  return (await getPublicServices()).find((s) => s.slug === slug) ?? null;
}

export interface ServiceInput {
  title: string;
  slug?: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  priceFrom: number | null;
  priceType: PriceType;
  durationMinutes: number;
  inclusions: string[];
  preparationGuide?: string | null;
  travelPolicy?: string | null;
  imageUrl?: string | null;
  galleryUrls: string[];
  isFeatured: boolean;
  isActive: boolean;
  displayOrder: number;
  packages: { id?: string; name: string; description?: string | null; price: number | null; durationMinutes?: number | null; inclusions: string[]; isActive: boolean }[];
}

export async function saveService(id: string | null, input: ServiceInput, user: SessionUser): Promise<string> {
  if (input.priceType !== 'ON_REQUEST' && input.priceFrom === null && !input.packages.some((p) => p.price !== null)) {
    throw new UserError('Set a price, add a priced package, or choose “On request”.');
  }
  const slug = slugify(input.slug || input.title);
  return tx(async (client) => {
    const clash = await one(`SELECT id FROM services WHERE slug = $1 AND id <> COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000')`, [slug, id], client);
    if (clash) throw new UserError('Another service already uses this web address. Change the title or slug.', { slug: 'Already in use' });
    const values = [
      input.title, slug, input.category, input.shortDescription, input.fullDescription, input.priceFrom, input.priceType,
      input.durationMinutes, input.inclusions, input.preparationGuide ?? null, input.travelPolicy ?? null, input.imageUrl ?? null,
      input.galleryUrls, input.isFeatured, input.isActive, input.displayOrder,
    ];
    let serviceId = id;
    if (id) {
      await client.query(
        `UPDATE services SET title=$2, slug=$3, category=$4, short_description=$5, full_description=$6, price_from=$7, price_type=$8,
                duration_minutes=$9, inclusions=$10, preparation_guide=$11, travel_policy=$12, image_url=$13, gallery_urls=$14,
                is_featured=$15, is_active=$16, display_order=$17, updated_at=now() WHERE id=$1`,
        [id, ...values],
      );
    } else {
      const row = await one<{ id: string }>(
        `INSERT INTO services (title, slug, category, short_description, full_description, price_from, price_type, duration_minutes,
           inclusions, preparation_guide, travel_policy, image_url, gallery_urls, is_featured, is_active, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        values,
        client,
      );
      serviceId = row!.id;
    }
    const keep = input.packages.filter((p) => p.id).map((p) => p.id);
    // Packages already used by bookings or leads are retired (inactive), not deleted, so history keeps its link.
    const used = `(EXISTS (SELECT 1 FROM bookings b WHERE b.package_id = service_packages.id)
                   OR EXISTS (SELECT 1 FROM leads l WHERE l.package_id = service_packages.id))`;
    await client.query(
      `UPDATE service_packages SET is_active = false, updated_at = now() WHERE service_id = $1 AND NOT (id = ANY($2::uuid[])) AND ${used}`,
      [serviceId, keep],
    );
    await client.query(`DELETE FROM service_packages WHERE service_id = $1 AND NOT (id = ANY($2::uuid[])) AND NOT ${used}`, [serviceId, keep]);
    let order = 1;
    for (const p of input.packages) {
      if (p.id) {
        await client.query(
          `UPDATE service_packages SET name=$2, description=$3, price=$4, duration_minutes=$5, inclusions=$6, is_active=$7, display_order=$8, updated_at=now() WHERE id=$1 AND service_id=$9`,
          [p.id, p.name, p.description ?? null, p.price, p.durationMinutes ?? null, p.inclusions, p.isActive, order++, serviceId],
        );
      } else {
        await client.query(
          `INSERT INTO service_packages (service_id, name, description, price, duration_minutes, inclusions, is_active, display_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [serviceId, p.name, p.description ?? null, p.price, p.durationMinutes ?? null, p.inclusions, p.isActive, order++],
        );
      }
    }
    await audit(user, id ? 'update' : 'create', 'service', serviceId, `Saved service ${input.title}`, null, client);
    return serviceId!;
  });
}

export async function archiveService(id: string, user: SessionUser): Promise<void> {
  await exec(`UPDATE services SET deleted_at = now(), is_active = false WHERE id = $1`, [id]);
  await audit(user, 'archive', 'service', id, 'Archived service');
}

export async function listAddons(): Promise<Addon[]> {
  return (await many(`SELECT * FROM service_addons ORDER BY display_order, name`)).map(mapAddon);
}

export async function saveAddon(id: string | null, input: Omit<Addon, 'id'>, user: SessionUser): Promise<void> {
  const values = [input.name, input.description ?? null, input.price, input.serviceId ?? null, input.displayOrder, input.isActive];
  if (id) await exec(`UPDATE service_addons SET name=$2, description=$3, price=$4, service_id=$5, display_order=$6, is_active=$7 WHERE id=$1`, [id, ...values]);
  else await exec(`INSERT INTO service_addons (name, description, price, service_id, display_order, is_active) VALUES ($1,$2,$3,$4,$5,$6)`, values);
  await audit(user, id ? 'update' : 'create', 'addon', id, `Saved add-on ${input.name}`);
}

export async function deleteAddon(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM service_addons WHERE id = $1`, [id]);
  await audit(user, 'delete', 'addon', id, 'Deleted add-on');
}

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

export interface PortfolioCategory {
  id: string;
  name: string;
  slug: string;
  displayOrder: number;
}

export interface Look {
  id: string;
  title: string;
  slug: string;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  excerpt: string;
  description: string;
  primaryImageUrl: string;
  galleryUrls: string[];
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  serviceId: string | null;
  serviceTitle: string | null;
  serviceSlug: string | null;
  eventDate: string | null;
  productsUsed: string[];
  keyTechniques: string[];
  isFeatured: boolean;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  displayOrder: number;
}

function mapLook(r: any): Look {
  return {
    id: r.id,
    title: r.title,
    slug: r.slug,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categorySlug: r.category_slug,
    excerpt: r.excerpt ?? '',
    description: r.description ?? '',
    primaryImageUrl: r.primary_image_url,
    galleryUrls: r.gallery_urls ?? [],
    beforeImageUrl: r.before_image_url,
    afterImageUrl: r.after_image_url,
    serviceId: r.service_id,
    serviceTitle: r.service_title,
    serviceSlug: r.service_slug,
    eventDate: r.event_date,
    productsUsed: r.products_used ?? [],
    keyTechniques: r.key_techniques ?? [],
    isFeatured: r.is_featured,
    status: r.status,
    displayOrder: r.display_order,
  };
}

const LOOK_SELECT = `
  SELECT l.*, c.name AS category_name, c.slug AS category_slug, s.title AS service_title, s.slug AS service_slug
    FROM portfolio_looks l
    LEFT JOIN portfolio_categories c ON c.id = l.category_id
    LEFT JOIN services s ON s.id = l.service_id`;

export const getCategories = cache(async (): Promise<PortfolioCategory[]> => {
  const rows = await many(`SELECT * FROM portfolio_categories ORDER BY display_order, name`);
  return rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, displayOrder: r.display_order }));
});

export async function listLooks(opts: { status?: 'PUBLISHED' | 'ALL'; categorySlug?: string } = {}): Promise<Look[]> {
  const params: unknown[] = [];
  const where = ['1=1'];
  if ((opts.status ?? 'PUBLISHED') === 'PUBLISHED') where.push(`l.status = 'PUBLISHED'`);
  if (opts.categorySlug) {
    params.push(opts.categorySlug);
    where.push(`c.slug = $${params.length}`);
  }
  const rows = await many(`${LOOK_SELECT} WHERE ${where.join(' AND ')} ORDER BY l.display_order, l.created_at DESC`, params);
  return rows.map(mapLook);
}

export const getPublishedLooks = cache(() => listLooks());

export async function getLookById(id: string): Promise<Look | null> {
  const r = await one(`${LOOK_SELECT} WHERE l.id = $1`, [id]);
  return r ? mapLook(r) : null;
}

export async function getLookBySlug(slug: string, includeDrafts = false): Promise<Look | null> {
  const r = await one(`${LOOK_SELECT} WHERE l.slug = $1 ${includeDrafts ? '' : `AND l.status = 'PUBLISHED'`}`, [slug]);
  return r ? mapLook(r) : null;
}

export type LookInput = Omit<Look, 'id' | 'categoryName' | 'categorySlug' | 'serviceTitle' | 'serviceSlug' | 'slug'> & { slug?: string };

export async function saveLook(id: string | null, input: LookInput, user: SessionUser): Promise<string> {
  if ((input.beforeImageUrl && !input.afterImageUrl) || (!input.beforeImageUrl && input.afterImageUrl)) {
    throw new UserError('A before/after comparison needs both images of the same client.');
  }
  const slug = slugify(input.slug || input.title);
  const clash = await one(`SELECT id FROM portfolio_looks WHERE slug = $1 AND id <> COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000')`, [slug, id]);
  if (clash) throw new UserError('Another look already uses this web address.', { slug: 'Already in use' });
  const values = [
    input.title, slug, input.categoryId, input.excerpt, input.description, input.primaryImageUrl,
    input.galleryUrls.length ? input.galleryUrls : [input.primaryImageUrl], input.beforeImageUrl, input.afterImageUrl,
    input.serviceId, input.eventDate, input.productsUsed, input.keyTechniques, input.isFeatured, input.status, input.displayOrder,
  ];
  let lookId = id;
  if (id) {
    await exec(
      `UPDATE portfolio_looks SET title=$2, slug=$3, category_id=$4, excerpt=$5, description=$6, primary_image_url=$7, gallery_urls=$8,
              before_image_url=$9, after_image_url=$10, service_id=$11, event_date=$12, products_used=$13, key_techniques=$14,
              is_featured=$15, status=$16, display_order=$17, updated_at=now() WHERE id=$1`,
      [id, ...values],
    );
  } else {
    const row = await one<{ id: string }>(
      `INSERT INTO portfolio_looks (title, slug, category_id, excerpt, description, primary_image_url, gallery_urls, before_image_url,
         after_image_url, service_id, event_date, products_used, key_techniques, is_featured, status, display_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      values,
    );
    lookId = row!.id;
  }
  await audit(user, id ? 'update' : 'create', 'look', lookId, `Saved portfolio look ${input.title}`);
  return lookId!;
}

export async function deleteLook(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM portfolio_looks WHERE id = $1`, [id]);
  await audit(user, 'delete', 'look', id, 'Deleted portfolio look');
}

export async function saveCategory(id: string | null, name: string, displayOrder: number, user: SessionUser): Promise<void> {
  const slug = slugify(name);
  if (id) await exec(`UPDATE portfolio_categories SET name=$2, slug=$3, display_order=$4 WHERE id=$1`, [id, name, slug, displayOrder]);
  else await exec(`INSERT INTO portfolio_categories (name, slug, display_order) VALUES ($1,$2,$3)`, [name, slug, displayOrder]);
  await audit(user, 'save', 'portfolio_category', id, `Saved category ${name}`);
}

export async function deleteCategory(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM portfolio_categories WHERE id = $1`, [id]);
  await audit(user, 'delete', 'portfolio_category', id, 'Deleted category');
}

// ---------------------------------------------------------------------------
// Testimonials, FAQs, Instagram
// ---------------------------------------------------------------------------

export interface Testimonial {
  id: string;
  clientName: string;
  eventType: string;
  quote: string;
  location: string | null;
  rating: number | null;
  source: string | null;
  reviewDate: string | null;
  consentObtained: boolean;
  isPublished: boolean;
  isFeatured: boolean;
  displayOrder: number;
}

function mapTestimonial(r: any): Testimonial {
  return {
    id: r.id,
    clientName: r.client_name,
    eventType: r.event_type,
    quote: r.quote,
    location: r.location,
    rating: r.rating,
    source: r.source,
    reviewDate: r.review_date,
    consentObtained: r.consent_obtained,
    isPublished: r.is_published,
    isFeatured: r.is_featured,
    displayOrder: r.display_order,
  };
}

/** Only genuine reviews with recorded consent are ever shown publicly. */
export const getPublicTestimonials = cache(async (): Promise<Testimonial[]> =>
  (await many(`SELECT * FROM testimonials WHERE is_published AND consent_obtained ORDER BY display_order, created_at DESC`)).map(mapTestimonial),
);

export async function listTestimonials(): Promise<Testimonial[]> {
  return (await many(`SELECT * FROM testimonials ORDER BY display_order, created_at DESC`)).map(mapTestimonial);
}

export async function saveTestimonial(id: string | null, t: Omit<Testimonial, 'id'>, user: SessionUser): Promise<void> {
  if (t.isPublished && !t.consentObtained) throw new UserError('Record the client’s consent before publishing their review.');
  const values = [t.clientName, t.eventType, t.quote, t.location, t.rating, t.source, t.reviewDate, t.consentObtained, t.isPublished, t.isFeatured, t.displayOrder];
  if (id) {
    await exec(
      `UPDATE testimonials SET client_name=$2, event_type=$3, quote=$4, location=$5, rating=$6, source=$7, review_date=$8,
              consent_obtained=$9, is_published=$10, is_featured=$11, display_order=$12 WHERE id=$1`,
      [id, ...values],
    );
  } else {
    await exec(
      `INSERT INTO testimonials (client_name, event_type, quote, location, rating, source, review_date, consent_obtained, is_published, is_featured, display_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      values,
    );
  }
  await audit(user, id ? 'update' : 'create', 'testimonial', id, `Saved review from ${t.clientName}`);
}

export async function deleteTestimonial(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM testimonials WHERE id = $1`, [id]);
  await audit(user, 'delete', 'testimonial', id, 'Deleted review');
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
  category: string;
  displayOrder: number;
  isPublished: boolean;
}

export const getPublicFaqs = cache(async (): Promise<Faq[]> =>
  (await many(`SELECT * FROM faqs WHERE is_published ORDER BY display_order`)).map((r) => ({
    id: r.id, question: r.question, answer: r.answer, category: r.category, displayOrder: r.display_order, isPublished: r.is_published,
  })),
);

export async function listFaqs(): Promise<Faq[]> {
  return (await many(`SELECT * FROM faqs ORDER BY display_order`)).map((r) => ({
    id: r.id, question: r.question, answer: r.answer, category: r.category, displayOrder: r.display_order, isPublished: r.is_published,
  }));
}

export async function saveFaq(id: string | null, f: Omit<Faq, 'id'>, user: SessionUser): Promise<void> {
  if (id) await exec(`UPDATE faqs SET question=$2, answer=$3, category=$4, display_order=$5, is_published=$6 WHERE id=$1`, [id, f.question, f.answer, f.category, f.displayOrder, f.isPublished]);
  else await exec(`INSERT INTO faqs (question, answer, category, display_order, is_published) VALUES ($1,$2,$3,$4,$5)`, [f.question, f.answer, f.category, f.displayOrder, f.isPublished]);
  await audit(user, id ? 'update' : 'create', 'faq', id, `Saved FAQ`);
}

export async function deleteFaq(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM faqs WHERE id = $1`, [id]);
  await audit(user, 'delete', 'faq', id, 'Deleted FAQ');
}

export interface InstagramPost {
  id: string;
  mediaUrl: string;
  mediaType: 'IMAGE' | 'VIDEO';
  caption: string;
  permalink: string | null;
  isFeatured: boolean;
  consentObtained: boolean;
  displayOrder: number;
}

function mapPost(r: any): InstagramPost {
  return {
    id: r.id, mediaUrl: r.media_url, mediaType: r.media_type, caption: r.caption ?? '', permalink: r.permalink,
    isFeatured: r.is_featured, consentObtained: r.consent_obtained, displayOrder: r.display_order,
  };
}

export const getPublicInstagramPosts = cache(async (): Promise<InstagramPost[]> =>
  (await many(`SELECT * FROM instagram_posts WHERE is_featured AND consent_obtained ORDER BY display_order LIMIT 8`)).map(mapPost),
);

export async function listInstagramPosts(): Promise<InstagramPost[]> {
  return (await many(`SELECT * FROM instagram_posts ORDER BY display_order`)).map(mapPost);
}

export async function saveInstagramPost(id: string | null, p: Omit<InstagramPost, 'id'>, user: SessionUser): Promise<void> {
  const values = [p.mediaUrl, p.mediaType, p.caption, p.permalink, p.isFeatured, p.consentObtained, p.displayOrder];
  if (id) await exec(`UPDATE instagram_posts SET media_url=$2, media_type=$3, caption=$4, permalink=$5, is_featured=$6, consent_obtained=$7, display_order=$8 WHERE id=$1`, [id, ...values]);
  else await exec(`INSERT INTO instagram_posts (media_url, media_type, caption, permalink, is_featured, consent_obtained, display_order) VALUES ($1,$2,$3,$4,$5,$6,$7)`, values);
  await audit(user, id ? 'update' : 'create', 'instagram_post', id, 'Saved Instagram post');
}

export async function deleteInstagramPost(id: string, user: SessionUser): Promise<void> {
  await exec(`DELETE FROM instagram_posts WHERE id = $1`, [id]);
  await audit(user, 'delete', 'instagram_post', id, 'Deleted Instagram post');
}

// ---------------------------------------------------------------------------
// Media usage (so a library image is never deleted while the site still shows it)
// ---------------------------------------------------------------------------

export async function findMediaUsage(url: string): Promise<string[]> {
  const rows = await many<{ label: string }>(
    `SELECT 'Service: ' || title AS label FROM services WHERE deleted_at IS NULL AND (image_url = $1 OR $1 = ANY(gallery_urls))
     UNION ALL
     SELECT 'Portfolio: ' || title FROM portfolio_looks
      WHERE primary_image_url = $1 OR before_image_url = $1 OR after_image_url = $1 OR $1 = ANY(gallery_urls)
     UNION ALL
     SELECT 'Studio profile' FROM site_settings WHERE hero_image_url = $1 OR hero_video_url = $1 OR artist_photo_url = $1
     UNION ALL
     SELECT 'Instagram post' FROM instagram_posts WHERE media_url = $1`,
    [url],
  );
  return rows.map((r) => r.label);
}

// ---------------------------------------------------------------------------
// Ordering: move an item one place up or down within its list
// ---------------------------------------------------------------------------

const ORDERABLE = {
  services: { table: 'services', where: 'deleted_at IS NULL', tiebreak: 'title' },
  looks: { table: 'portfolio_looks', where: 'TRUE', tiebreak: 'created_at DESC' },
  categories: { table: 'portfolio_categories', where: 'TRUE', tiebreak: 'name' },
  testimonials: { table: 'testimonials', where: 'TRUE', tiebreak: 'created_at DESC' },
  faqs: { table: 'faqs', where: 'TRUE', tiebreak: 'created_at' },
  instagram: { table: 'instagram_posts', where: 'TRUE', tiebreak: 'created_at' },
  addons: { table: 'service_addons', where: 'TRUE', tiebreak: 'name' },
} as const;
export type OrderableKind = keyof typeof ORDERABLE;

/** Renumber the list 1..n in its current order, with the chosen item swapped with its neighbour. */
export async function moveContent(kind: OrderableKind, id: string, direction: 'up' | 'down', user: SessionUser): Promise<void> {
  const o = ORDERABLE[kind];
  await tx(async (client) => {
    await client.query(`LOCK TABLE ${o.table} IN SHARE ROW EXCLUSIVE MODE`);
    const ids = (await many<{ id: string }>(`SELECT id FROM ${o.table} WHERE ${o.where} ORDER BY display_order, ${o.tiebreak}`, [], client)).map((r) => r.id);
    const i = ids.indexOf(id);
    if (i < 0) throw new UserError('Item not found.');
    const j = direction === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await client.query(
      `UPDATE ${o.table} t SET display_order = v.ord FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord) WHERE t.id = v.id`,
      [ids],
    );
  });
  await audit(user, 'reorder', kind, id, `Moved ${direction}`);
}

/** Display order for a new item: after everything already in the list. */
export async function nextDisplayOrder(kind: OrderableKind): Promise<number> {
  const o = ORDERABLE[kind];
  const r = await one<{ n: number }>(`SELECT COALESCE(max(display_order), 0) + 1 AS n FROM ${o.table} WHERE ${o.where}`);
  return r?.n ?? 1;
}

/** Every media URL the public site currently references (for "in use" markers in the library). */
export async function listUsedMediaUrls(): Promise<Set<string>> {
  const rows = await many<{ url: string }>(
    `SELECT image_url AS url FROM services WHERE deleted_at IS NULL AND image_url IS NOT NULL
     UNION SELECT unnest(gallery_urls) FROM services WHERE deleted_at IS NULL
     UNION SELECT primary_image_url FROM portfolio_looks
     UNION SELECT unnest(gallery_urls) FROM portfolio_looks
     UNION SELECT before_image_url FROM portfolio_looks WHERE before_image_url IS NOT NULL
     UNION SELECT after_image_url FROM portfolio_looks WHERE after_image_url IS NOT NULL
     UNION SELECT unnest(ARRAY[hero_image_url, hero_video_url, artist_photo_url]) FROM site_settings
     UNION SELECT media_url FROM instagram_posts`,
  );
  return new Set(rows.map((r) => r.url).filter(Boolean));
}
