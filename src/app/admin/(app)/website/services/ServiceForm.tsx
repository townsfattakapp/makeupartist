'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { archiveServiceAction, saveServiceAction } from '../actions';
import { PRICE_TYPE_LABELS, SERVICE_CATEGORIES, type PriceType } from '@/lib/constants';
import { money } from '@/lib/format';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Segmented, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction } from '@/components/admin/overlay';
import { Panel } from '@/components/admin/primitives';
import { MediaListPicker, MediaPicker } from '@/components/admin/MediaPicker';
import type { PackageDraft } from './package-drafts';
import { useScrollToError } from '../useScrollToError';

export interface ServiceFormInitial {
  id: string | null;
  title: string;
  slug: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  priceFrom: number | null;
  priceType: PriceType;
  durationMinutes: number;
  inclusions: string[];
  preparationGuide: string | null;
  travelPolicy: string | null;
  imageUrl: string | null;
  galleryUrls: string[];
  isFeatured: boolean;
  isActive: boolean;
  displayOrder: number | null;
  packages: PackageDraft[];
}

let seq = 0;
const newKey = () => `new-${++seq}`;

export function ServiceForm({
  initial,
  pricesHidden = false,
  packagesHidden = false,
}: {
  initial: ServiceFormInitial;
  pricesHidden?: boolean;
  /** Packages are for the team only (not listed on the website). */
  packagesHidden?: boolean;
}) {
  const router = useRouter();
  const [priceType, setPriceType] = React.useState<PriceType>(initial.priceType);
  const [imageUrl, setImageUrl] = React.useState(initial.imageUrl);
  const [gallery, setGallery] = React.useState(initial.galleryUrls);
  const [packages, setPackages] = React.useState<PackageDraft[]>(initial.packages);
  const save = useAction(saveServiceAction, {
    success: 'Service saved.',
    onSuccess: (d) => {
      if (!initial.id) router.push(`/admin/website/services/${d.id}`);
    },
  });
  const fe = save.fieldErrors;
  useScrollToError(fe);

  const updatePkg = (key: string, patch: Partial<PackageDraft>) => setPackages((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const movePkg = (i: number, d: -1 | 1) =>
    setPackages((ps) => {
      const next = [...ps];
      const j = i + d;
      if (j < 0 || j >= next.length) return ps;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const pricedPackages = packages.filter((p) => p.isActive && p.price.trim() !== '');
  const cheapest = pricedPackages.length ? Math.min(...pricedPackages.map((p) => Number(p.price.replace(/[,₹\s]/g, '')) || 0)) : null;

  return (
    <form
      className="space-y-5 pb-24"
      onSubmit={(e) => {
        e.preventDefault();
        const v = formValues(e.currentTarget);
        save.run({
          ...v,
          id: initial.id,
          priceType,
          imageUrl,
          galleryUrls: gallery,
          displayOrder: initial.displayOrder,
          packages: packages.map((p) => ({
            id: p.id ?? null,
            name: p.name,
            description: p.description,
            price: p.price,
            durationMinutes: p.durationMinutes,
            inclusions: p.inclusions,
            isActive: p.isActive,
          })),
        });
      }}
    >
      <Panel title="About this service">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" name="title" required error={fe.title}>
            <Input name="title" required maxLength={200} defaultValue={initial.title} placeholder="Bridal makeup" />
          </Field>
          <Field label="Category" name="category" required error={fe.category}>
            <Select name="category" defaultValue={initial.category} placeholder="Choose…" options={SERVICE_CATEGORIES.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field label="Web address" name="slug" error={fe.slug} hint="Leave blank to use the title.">
            <div className="flex items-center rounded-lg border border-line bg-surface-2 pl-3 text-sm text-muted focus-within:border-ink">
              /services/
              <Input name="slug" defaultValue={initial.slug} maxLength={200} className="rounded-l-none border-0 bg-surface pl-1 focus:ring-0" />
            </div>
          </Field>
          <Field label="Typical duration (minutes)" name="durationMinutes" required error={fe.durationMinutes} hint="Used to plan the calendar when no package is chosen.">
            <Input name="durationMinutes" type="number" min={15} max={1440} step={15} required defaultValue={initial.durationMinutes} />
          </Field>
          <Field label="Short description" name="shortDescription" required error={fe.shortDescription} className="sm:col-span-2" hint="One or two sentences for service cards.">
            <Textarea name="shortDescription" rows={2} maxLength={400} defaultValue={initial.shortDescription} required />
          </Field>
          <Field label="Full description" name="fullDescription" required error={fe.fullDescription} className="sm:col-span-2" hint="Shown on the service page. Separate paragraphs with a blank line.">
            <Textarea name="fullDescription" rows={6} maxLength={8000} defaultValue={initial.fullDescription} required />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Price"
        description={
          pricesHidden
            ? 'Prices are hidden on the website, which says “Price on request” (change this under Website → Services). What you set here is for your own use.'
            : 'Prices are indicative; you confirm the final quote with each client.'
        }
      >
        <div className="space-y-4">
          <Segmented<PriceType>
            value={priceType}
            onChange={setPriceType}
            options={(Object.keys(PRICE_TYPE_LABELS) as PriceType[]).map((k) => ({ value: k, label: PRICE_TYPE_LABELS[k] }))}
          />
          {priceType !== 'ON_REQUEST' && (
            <Field label={priceType === 'FIXED' ? 'Price' : 'Starting price'} name="priceFrom" error={fe.priceFrom} hint={
                cheapest !== null && !pricesHidden && !packagesHidden
                  ? `Packages are priced, so the site shows “from ${money(cheapest)}”.`
                  : packagesHidden && !pricesHidden
                    ? 'The website shows this price. Package prices stay with your team.'
                    : undefined
              } className="max-w-xs">
              <MoneyInput name="priceFrom" defaultValue={initial.priceFrom ?? ''} />
            </Field>
          )}
          {priceType === 'ON_REQUEST' && !pricesHidden && <p className="text-sm text-muted">The site shows “Price on request” and invites the visitor to enquire.</p>}
        </div>
      </Panel>

      <Panel
        id="packages"
        className="scroll-mt-20"
        title="Packages"
        description={
          packagesHidden
            ? 'Your own tiers, such as Classic, Signature and Luxe. Only your team sees them: pick one on enquiries, bookings and quotations, and the client sees it in their quotation. The website does not list them (Website → Services).'
            : 'Optional tiers such as Classic, Signature and Luxe. Clients pick one when they book online, and you pick one on enquiries, bookings and quotations.'
        }
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => setPackages((ps) => [...ps, { key: newKey(), name: '', description: '', price: '', durationMinutes: '', inclusions: '', isActive: true }])}
            disabled={packages.length >= 12}
          >
            <Plus className="h-3.5 w-3.5" /> Add package
          </Button>
        }
      >
        {packages.length === 0 ? (
          <p className="text-sm text-muted">No packages yet. Without them, the service is booked and quoted as a single option.</p>
        ) : (
          <ol className="space-y-4">
            {packages.map((p, i) => (
              <li key={p.key} className="rounded-xl border border-line p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-muted">Package {i + 1}</span>
                  <div className="flex items-center">
                    <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-25" disabled={i === 0} onClick={() => movePkg(i, -1)} aria-label="Move package up">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-25" disabled={i === packages.length - 1} onClick={() => movePkg(i, 1)} aria-label="Move package down">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="rounded p-1.5 text-muted hover:bg-bad-bg hover:text-bad" onClick={() => setPackages((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Remove package">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                  <Field label="Name" name={`pkg-name-${p.key}`} required error={fe[`packages.${i}.name`]}>
                    <Input id={`pkg-name-${p.key}`} value={p.name} onChange={(e) => updatePkg(p.key, { name: e.target.value })} maxLength={120} placeholder="Signature" />
                  </Field>
                  <Field label="Price" name={`pkg-price-${p.key}`} error={fe[`packages.${i}.price`]} hint={packagesHidden ? 'Blank = set per booking' : 'Blank = on request'}>
                    <MoneyInput id={`pkg-price-${p.key}`} value={p.price} onChange={(e) => updatePkg(p.key, { price: e.target.value })} />
                  </Field>
                  <Field label="Minutes" name={`pkg-dur-${p.key}`} error={fe[`packages.${i}.durationMinutes`]}>
                    <Input id={`pkg-dur-${p.key}`} type="number" min={15} max={1440} step={15} value={p.durationMinutes} onChange={(e) => updatePkg(p.key, { durationMinutes: e.target.value })} />
                  </Field>
                  <Field label="Description" name={`pkg-desc-${p.key}`} className="sm:col-span-3">
                    <Input id={`pkg-desc-${p.key}`} value={p.description} onChange={(e) => updatePkg(p.key, { description: e.target.value })} maxLength={1000} />
                  </Field>
                  <Field label="What's included" name={`pkg-inc-${p.key}`} hint="One per line." className="sm:col-span-3">
                    <Textarea id={`pkg-inc-${p.key}`} rows={3} value={p.inclusions} onChange={(e) => updatePkg(p.key, { inclusions: e.target.value })} />
                  </Field>
                </div>
                <Checkbox className="mt-3" label="Offer this package" checked={p.isActive} onChange={(e) => updatePkg(p.key, { isActive: e.target.checked })} />
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel title="Details">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="What's included" name="inclusions" hint="One per line.">
            <Textarea name="inclusions" rows={6} defaultValue={initial.inclusions.join('\n')} />
          </Field>
          <Field label="How to prepare" name="preparationGuide" error={fe.preparationGuide}>
            <Textarea name="preparationGuide" rows={6} maxLength={4000} defaultValue={initial.preparationGuide ?? ''} />
          </Field>
          <Field label="Travel policy" name="travelPolicy" error={fe.travelPolicy}>
            <Textarea name="travelPolicy" rows={6} maxLength={4000} defaultValue={initial.travelPolicy ?? ''} />
          </Field>
        </div>
      </Panel>

      <Panel title="Images" description="Your own work only. Choose from the media library or upload new photos.">
        <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
          <Field label="Cover image" error={fe.imageUrl}>
            <MediaPicker value={imageUrl} onChange={setImageUrl} />
          </Field>
          <Field label="Gallery" error={fe.galleryUrls}>
            <MediaListPicker values={gallery} onChange={setGallery} />
          </Field>
        </div>
      </Panel>

      <Panel title="Visibility">
        <div className="space-y-3">
          <Checkbox name="isActive" defaultChecked={initial.isActive} label="Show on the website and allow online booking" />
          <Checkbox name="isFeatured" defaultChecked={initial.isFeatured} label="Feature on the home page" />
        </div>
      </Panel>

      <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur lg:bottom-4">
        {initial.id && (
          <ConfirmAction
            label="Archive"
            variant="ghost"
            className="mr-auto"
            title={`Archive ${initial.title}?`}
            description="It disappears from the website and from new bookings. Existing bookings keep their link to it."
            confirmLabel="Archive service"
            confirmVariant="danger"
            success="Service archived."
            action={() => archiveServiceAction({ id: initial.id! })}
            onDone={() => router.push('/admin/website/services')}
          />
        )}
        <div className="min-w-0 flex-1">
          <FormError error={save.error} />
        </div>
        <Button type="submit" variant="primary" pending={save.pending}>
          Save service
        </Button>
      </div>
    </form>
  );
}
