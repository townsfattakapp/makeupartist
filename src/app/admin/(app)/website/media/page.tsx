import { listUsedMediaUrls } from '@/lib/server/domain/content';
import { listMediaFiles } from '@/lib/server/domain/files';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { MediaLibrary } from './MediaLibrary';

export const metadata = { title: 'Media library · Website' };

export default async function MediaPage() {
  if (!(await contentEditor())) return null;
  const [files, used] = await Promise.all([listMediaFiles(), listUsedMediaUrls()]);
  return (
    <>
      <SectionHeader
        title="Media library"
        description="Photos and short clips for the public website. Everything here is publicly viewable once used on a page. Client reference photos and receipts are stored privately elsewhere."
      />
      <MediaLibrary files={files.map((f) => ({ ...f, inUse: used.has(f.url) }))} />
    </>
  );
}
