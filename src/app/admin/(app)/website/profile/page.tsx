import { getSettings } from '@/lib/server/domain/settings';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { ProfileForm } from './ProfileForm';

export const metadata = { title: 'Studio profile · Website' };

export default async function ProfilePage() {
  if (!(await contentEditor())) return null;
  const s = await getSettings();
  return (
    <>
      <SectionHeader title="Studio profile" description="Your name, story and contact details as they appear on the public site. Booking rules and studio hours are under Settings." />
      <ProfileForm
        initial={{
          studioName: s.studioName,
          tagline: s.tagline,
          artistName: s.artistName,
          experienceYears: s.experienceYears,
          aboutIntro: s.aboutIntro,
          bio: s.bio,
          philosophy: s.philosophy,
          expertise: s.expertise,
          achievements: s.achievements,
          certifications: s.certifications,
          artistPhotoUrl: s.artistPhotoUrl,
          heroImageUrl: s.heroImageUrl,
          contactEmail: s.contactEmail,
          phone: s.phone,
          whatsapp: s.whatsapp,
          instagramHandle: s.instagramHandle,
          facebookUrl: s.facebookUrl,
          youtubeUrl: s.youtubeUrl,
          address: s.address,
          city: s.city,
          mapUrl: s.mapUrl,
          serviceAreas: s.serviceAreas,
          responseTimeHours: s.responseTimeHours,
          publicWhatsappMessage: s.publicWhatsappMessage,
          seoTitle: s.seoTitle,
          seoDescription: s.seoDescription,
        }}
      />
    </>
  );
}
