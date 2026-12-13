import { getSettings } from '@/lib/server/domain/settings';
import { listInstagramPosts } from '@/lib/server/domain/content';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { InstagramManager } from './InstagramManager';

export const metadata = { title: 'Instagram · Website' };

export default async function InstagramPage() {
  if (!(await contentEditor())) return null;
  const [posts, settings] = await Promise.all([listInstagramPosts(), getSettings()]);
  return (
    <>
      <SectionHeader
        title="Instagram"
        description={
          <>
            A hand-picked strip of posts on the home page, each linking to the original on Instagram
            {settings.instagramHandle ? ` (@${settings.instagramHandle})` : ''}. Upload the photo here; nothing is pulled from Instagram automatically.
          </>
        }
      />
      <InstagramManager posts={posts} />
    </>
  );
}
