'use client';

import * as React from 'react';
import { saveProfileAction } from '../actions';
import { Button, Field, FormError, Input, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { MediaPicker } from '@/components/admin/MediaPicker';
import { useScrollToError } from '../useScrollToError';

export interface ProfileInitial {
  studioName: string;
  tagline: string;
  artistName: string;
  experienceYears: number | null;
  aboutIntro: string;
  bio: string;
  philosophy: string;
  expertise: string[];
  achievements: string[];
  certifications: string[];
  artistPhotoUrl: string | null;
  heroImageUrl: string | null;
  contactEmail: string;
  phone: string;
  whatsapp: string;
  instagramHandle: string;
  facebookUrl: string | null;
  youtubeUrl: string | null;
  address: string | null;
  city: string | null;
  mapUrl: string | null;
  serviceAreas: string[];
  responseTimeHours: number;
  publicWhatsappMessage: string | null;
  seoTitle: string;
  seoDescription: string;
}

function Counter({ value, max }: { value: string; max: number }) {
  return (
    <span className={value.length > max ? 'text-bad' : undefined}>
      {value.length}/{max}
    </span>
  );
}

export function ProfileForm({ initial }: { initial: ProfileInitial }) {
  const [hero, setHero] = React.useState(initial.heroImageUrl);
  const [photo, setPhoto] = React.useState(initial.artistPhotoUrl);
  const [seoTitle, setSeoTitle] = React.useState(initial.seoTitle);
  const [seoDescription, setSeoDescription] = React.useState(initial.seoDescription);
  const { run, pending, error, fieldErrors } = useAction(saveProfileAction, { success: 'Profile saved. The website is updated.' });
  const fe = fieldErrors;
  useScrollToError(fe);

  return (
    <form
      className="space-y-5 pb-24"
      onSubmit={(e) => {
        e.preventDefault();
        run(formValues(e.currentTarget));
      }}
    >
      <Panel title="Identity">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Studio name" name="studioName" required error={fe.studioName}>
            <Input name="studioName" defaultValue={initial.studioName} required maxLength={120} />
          </Field>
          <Field label="Artist name" name="artistName" error={fe.artistName}>
            <Input name="artistName" defaultValue={initial.artistName} maxLength={120} />
          </Field>
          <Field label="Tagline" name="tagline" error={fe.tagline} hint="One short line under your name on the home page.">
            <Input name="tagline" defaultValue={initial.tagline} maxLength={160} />
          </Field>
          <Field label="Years of experience" name="experienceYears" error={fe.experienceYears} hint="Leave blank to hide it.">
            <Input name="experienceYears" type="number" min={0} max={80} defaultValue={initial.experienceYears ?? ''} />
          </Field>
        </div>
      </Panel>

      <Panel title="Home page and About" description="Use your own photographs. Images are chosen from the media library.">
        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Home page image" error={fe.heroImageUrl}>
            <MediaPicker name="heroImageUrl" value={hero} onChange={setHero} aspect="aspect-[4/5]" />
          </Field>
          <Field label="Portrait for the About page" error={fe.artistPhotoUrl}>
            <MediaPicker name="artistPhotoUrl" value={photo} onChange={setPhoto} aspect="aspect-[4/5]" />
          </Field>
        </div>
        <div className="mt-5 grid gap-4">
          <Field label="Introduction" name="aboutIntro" error={fe.aboutIntro} hint="Two or three sentences shown on the home page.">
            <Textarea name="aboutIntro" defaultValue={initial.aboutIntro} rows={3} maxLength={1200} />
          </Field>
          <Field label="Your story" name="bio" error={fe.bio} hint="Shown on the About page. Separate paragraphs with a blank line.">
            <Textarea name="bio" defaultValue={initial.bio} rows={7} maxLength={6000} />
          </Field>
          <Field label="Philosophy" name="philosophy" error={fe.philosophy}>
            <Textarea name="philosophy" defaultValue={initial.philosophy} rows={3} maxLength={3000} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Specialities" name="expertise" hint="One per line.">
              <Textarea name="expertise" defaultValue={initial.expertise.join('\n')} rows={4} />
            </Field>
            <Field label="Achievements" name="achievements" hint="One per line. Only list what you can show proof of.">
              <Textarea name="achievements" defaultValue={initial.achievements.join('\n')} rows={4} />
            </Field>
            <Field label="Training and certifications" name="certifications" hint="One per line.">
              <Textarea name="certifications" defaultValue={initial.certifications.join('\n')} rows={4} />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel title="Contact" description="Shown in the footer, on the contact page and used for WhatsApp buttons.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Phone" name="phone" error={fe.phone}>
            <Input name="phone" type="tel" defaultValue={initial.phone} maxLength={30} placeholder="+91" />
          </Field>
          <Field label="WhatsApp" name="whatsapp" error={fe.whatsapp} hint="With country code, e.g. +91 98…">
            <Input name="whatsapp" type="tel" defaultValue={initial.whatsapp} maxLength={30} placeholder="+91" />
          </Field>
          <Field label="Email" name="contactEmail" error={fe.contactEmail}>
            <Input name="contactEmail" type="email" defaultValue={initial.contactEmail} maxLength={200} />
          </Field>
          <Field label="Studio address" name="address" error={fe.address} className="sm:col-span-2">
            <Input name="address" defaultValue={initial.address ?? ''} maxLength={400} />
          </Field>
          <Field label="City" name="city" error={fe.city}>
            <Input name="city" defaultValue={initial.city ?? ''} maxLength={120} />
          </Field>
          <Field label="Google Maps link" name="mapUrl" error={fe.mapUrl} className="sm:col-span-2">
            <Input name="mapUrl" type="url" defaultValue={initial.mapUrl ?? ''} placeholder="https://maps.app.goo.gl/…" />
          </Field>
          <Field label="Usual reply time (hours)" name="responseTimeHours" error={fe.responseTimeHours} hint="Shown after someone sends a booking request.">
            <Input name="responseTimeHours" type="number" min={1} max={168} defaultValue={initial.responseTimeHours} />
          </Field>
          <Field label="Areas you travel to" name="serviceAreas" hint="One per line." className="sm:col-span-1">
            <Textarea name="serviceAreas" defaultValue={initial.serviceAreas.join('\n')} rows={4} />
          </Field>
          <Field label="WhatsApp greeting" name="publicWhatsappMessage" error={fe.publicWhatsappMessage} hint="Pre-filled when a visitor taps a WhatsApp button." className="sm:col-span-2">
            <Textarea name="publicWhatsappMessage" defaultValue={initial.publicWhatsappMessage ?? ''} rows={4} maxLength={500} />
          </Field>
        </div>
      </Panel>

      <Panel title="Social">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Instagram handle" name="instagramHandle" error={fe.instagramHandle}>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">@</span>
              <Input name="instagramHandle" defaultValue={initial.instagramHandle} className="pl-7" maxLength={31} autoComplete="off" />
            </div>
          </Field>
          <Field label="Facebook page" name="facebookUrl" error={fe.facebookUrl}>
            <Input name="facebookUrl" type="url" defaultValue={initial.facebookUrl ?? ''} placeholder="https://facebook.com/…" />
          </Field>
          <Field label="YouTube channel" name="youtubeUrl" error={fe.youtubeUrl}>
            <Input name="youtubeUrl" type="url" defaultValue={initial.youtubeUrl ?? ''} placeholder="https://youtube.com/@…" />
          </Field>
        </div>
      </Panel>

      <Panel title="Search engines" description="How the home page appears in Google results.">
        <div className="grid gap-4">
          <Field label="Page title" name="seoTitle" error={fe.seoTitle} hint={<Counter value={seoTitle} max={70} />}>
            <Input name="seoTitle" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
          </Field>
          <Field label="Description" name="seoDescription" error={fe.seoDescription} hint={<Counter value={seoDescription} max={170} />}>
            <Textarea name="seoDescription" value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} rows={3} />
          </Field>
        </div>
      </Panel>

      <div className="sticky bottom-16 z-20 flex items-center justify-end gap-3 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur lg:bottom-4">
        <div className="mr-auto min-w-0 flex-1">
          <FormError error={error} />
        </div>
        <Button type="submit" variant="primary" pending={pending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
