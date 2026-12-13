import Link from 'next/link';
import { Plus } from 'lucide-react';
import { getCategories, listLooks } from '@/lib/server/domain/content';
import { cn } from '@/lib/cn';
import { Badge, EmptyState, LinkButton, Panel } from '@/components/admin/primitives';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { MoveButtons } from '../MoveButtons';
import { CategoriesPanel } from './CategoriesPanel';

export const metadata = { title: 'Portfolio · Website' };

const STATUS = { PUBLISHED: { label: 'Published', tone: 'success' }, DRAFT: { label: 'Draft', tone: 'warning' }, ARCHIVED: { label: 'Archived', tone: 'neutral' } } as const;
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'PUBLISHED', label: 'Published' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'ARCHIVED', label: 'Archived' },
] as const;

export default async function PortfolioAdminPage({ searchParams }: { searchParams: Promise<{ status?: string; category?: string }> }) {
  if (!(await contentEditor())) return null;
  const sp = await searchParams;
  const [all, categories] = await Promise.all([listLooks({ status: 'ALL' }), getCategories()]);
  const status = FILTERS.some((f) => f.key === sp.status) ? sp.status! : 'all';
  const category = categories.find((c) => c.slug === sp.category)?.slug ?? null;
  const looks = all.filter((l) => (status === 'all' || l.status === status) && (!category || l.categorySlug === category));
  const filtered = status !== 'all' || !!category;
  const href = (s: string, c: string | null) => {
    const q = new URLSearchParams();
    if (s !== 'all') q.set('status', s);
    if (c) q.set('category', c);
    const qs = q.toString();
    return `/admin/website/portfolio${qs ? `?${qs}` : ''}`;
  };
  const chip = (active: boolean) =>
    cn('rounded-full border px-3 py-1 text-[13px] whitespace-nowrap transition-colors', active ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-line-strong');

  return (
    <>
      <SectionHeader
        title="Portfolio"
        description="Looks shown in your public portfolio. Only publish work you did, with the client’s permission."
        actions={
          <LinkButton href="/admin/website/portfolio/new" variant="primary">
            <Plus className="h-4 w-4" /> New look
          </LinkButton>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <div className="mb-4 space-y-2">
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {FILTERS.map((f) => (
                <Link key={f.key} href={href(f.key, category)} className={chip(status === f.key)}>
                  {f.label}
                  <span className="ml-1.5 opacity-60">{f.key === 'all' ? all.length : all.filter((l) => l.status === f.key).length}</span>
                </Link>
              ))}
            </div>
            {categories.length > 0 && (
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                <Link href={href(status, null)} className={chip(!category)}>
                  Every category
                </Link>
                {categories.map((c) => (
                  <Link key={c.id} href={href(status, c.slug)} className={chip(category === c.slug)}>
                    {c.name}
                  </Link>
                ))}
              </div>
            )}
          </div>

          {looks.length === 0 ? (
            <EmptyState
              title={filtered ? 'Nothing matches these filters' : 'No looks yet'}
              description={filtered ? undefined : 'Add your first look with photos from the media library.'}
              action={filtered ? <LinkButton href="/admin/website/portfolio">Clear filters</LinkButton> : <LinkButton href="/admin/website/portfolio/new" variant="primary">Add a look</LinkButton>}
            />
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {looks.map((l, i) => (
                <li key={l.id} className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
                  <Link href={`/admin/website/portfolio/${l.id}`} className="group block">
                    <div className="relative aspect-[4/5] bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={l.primaryImageUrl} alt="" className="h-full w-full object-cover transition-opacity group-hover:opacity-90" loading="lazy" />
                      <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                        <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
                        {l.isFeatured && <Badge tone="accent">Featured</Badge>}
                      </div>
                      {[l.primaryImageUrl, ...l.galleryUrls].some((u) => u.startsWith('/assets/')) && (
                        <span className="absolute right-2 bottom-2 left-2 rounded-md bg-warn-bg/95 px-2 py-1 text-[12px] text-warn">Placeholder image</span>
                      )}
                    </div>
                    <div className="px-3 pt-2.5">
                      <p className="truncate text-sm font-medium text-ink group-hover:underline">{l.title}</p>
                      <p className="truncate text-[13px] text-muted">{l.categoryName ?? 'No category'}</p>
                    </div>
                  </Link>
                  <div className="flex h-9 items-center px-1.5">
                    {!filtered && <MoveButtons kind="looks" id={l.id} first={i === 0} last={i === looks.length - 1} label={l.title} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {filtered && looks.length > 1 && <p className="mt-3 text-[13px] text-muted">Clear the filters to change the display order.</p>}
        </div>

        <Panel title="Categories" description="Filters on the public portfolio page.">
          <CategoriesPanel categories={categories.map((c) => ({ ...c, count: all.filter((l) => l.categoryId === c.id).length }))} />
        </Panel>
      </div>
    </>
  );
}
