import { expect, test } from '@playwright/test';
import { archiveService, getPublicServices, listServices, saveService, type ServiceInput } from '@/lib/server/domain/content';
import { archiveCourse, getPublicCourses, saveBatch, saveCourse, setBatchStatus } from '@/lib/server/domain/academy';
import { loadSettings, updateSettings } from '@/lib/server/domain/settings';
import { addDays } from '@/lib/format';
import { dayFor, owner } from '../support/fixtures';

// Website → Services → "Prices on the website". Off: the public loaders hand the pages no amounts
// at all, so every page, the booking estimate and search-engine data say "on request". The admin
// keeps the real prices.

test.describe.configure({ mode: 'serial' });

let originalShowPrices: boolean;
let serviceId: string;
let courseId: string;
let batchId: string;

test.beforeAll(async () => {
  originalShowPrices = (await loadSettings()).showPrices;
  const me = await owner();
  const input: ServiceInput = {
    title: 'Price switch test service',
    category: 'Bridal',
    shortDescription: 'For the price switch test.',
    fullDescription: 'For the price switch test.',
    priceFrom: 15000,
    priceType: 'STARTING_AT',
    durationMinutes: 120,
    inclusions: [],
    galleryUrls: [],
    isFeatured: false,
    isActive: true,
    displayOrder: 999,
    packages: [
      { name: 'Classic', price: 18000, inclusions: [], isActive: true },
      { name: 'Signature', price: 25000, inclusions: [], isActive: true },
    ],
  };
  serviceId = await saveService(null, input, me);
  const c = await saveCourse(
    null,
    {
      title: 'Price switch test course',
      slug: null,
      level: 'BEGINNER',
      summary: 'For the price switch test.',
      curriculum: [],
      durationText: null,
      mode: 'IN_STUDIO',
      fee: 30000,
      kitIncluded: null,
      certificate: null,
      imageUrl: null,
      isPublished: true,
      displayOrder: 999,
    },
    me,
  );
  courseId = c.id;
  const b = await saveBatch(
    null,
    {
      courseId,
      label: 'Price switch batch',
      startDate: dayFor(70),
      endDate: addDays(dayFor(70), 5),
      classDays: [],
      startTime: '10:00',
      endTime: '13:00',
      seats: 5,
      feeOverride: 32000,
      teacherId: null,
      reserveCalendar: false,
      notes: null,
    },
    me,
  );
  batchId = b.id;
});

test.afterAll(async () => {
  await updateSettings({ showPrices: originalShowPrices });
  const me = await owner();
  await archiveService(serviceId, me);
  await setBatchStatus(batchId, 'CANCELLED', me);
  await archiveCourse(courseId, me);
});

test('prices hidden: services, packages, add-ons and courses reach the website without amounts', async () => {
  await updateSettings({ showPrices: false });
  const services = await getPublicServices();
  expect(services.length).toBeGreaterThan(0);
  for (const s of services) {
    expect(s).toMatchObject({ priceFrom: null, priceType: 'ON_REQUEST', storedPriceFrom: null });
    for (const p of s.packages) expect(p.price).toBeNull();
    for (const a of s.addons) expect(a.price).toBeNull();
  }
  const svc = services.find((s) => s.id === serviceId)!;
  expect(svc.packages.map((p) => p.name)).toEqual(['Classic', 'Signature']);

  const course = (await getPublicCourses()).find((c) => c.id === courseId)!;
  expect(course.fee).toBeNull();
  expect(course.batches.map((b) => b.fee)).toEqual([null]);

  // The admin still has the real prices.
  const admin = (await listServices()).find((s) => s.id === serviceId)!;
  expect(admin.priceFrom).toBe(18000);
  expect(admin.packages.map((p) => p.price)).toEqual([18000, 25000]);
});

test('prices shown: the website gets the prices as set', async () => {
  await updateSettings({ showPrices: true });
  const svc = (await getPublicServices()).find((s) => s.id === serviceId)!;
  expect(svc).toMatchObject({ priceFrom: 18000, priceType: 'STARTING_AT' });
  expect(svc.packages.map((p) => p.price)).toEqual([18000, 25000]);
  const course = (await getPublicCourses()).find((c) => c.id === courseId)!;
  expect(course.fee).toBe(30000);
  expect(course.batches.map((b) => b.fee)).toEqual([32000]);
});
