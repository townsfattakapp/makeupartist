import { ExternalLink } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { LinkButton, NoAccess, PageHeader } from '@/components/admin/primitives';
import { WebsiteNav } from './WebsiteNav';

export const metadata = { title: 'Website' };

export default async function WebsiteLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  if (!userCan(user, 'content.manage')) return <NoAccess what="website content" />;
  return (
    <>
      <PageHeader
        title="Website"
        description="Everything visitors see on the public site. Changes go live as soon as you save."
        actions={
          <LinkButton href="/" target="_blank" rel="noopener">
            <ExternalLink className="h-4 w-4" /> View site
          </LinkButton>
        }
      />
      <WebsiteNav />
      {children}
    </>
  );
}
