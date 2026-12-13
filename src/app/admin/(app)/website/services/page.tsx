import Link from 'next/link';
import { Plus } from 'lucide-react';
import { listAddons, listServices } from '@/lib/server/domain/content';
import { loadSettings } from '@/lib/server/domain/settings';
import { money } from '@/lib/format';
import { Badge, EmptyState, LinkButton, MobileList, Panel, Table, Td, Th } from '@/components/admin/primitives';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { MoveButtons } from '../MoveButtons';
import { AddonsPanel } from './AddonsPanel';
import { WebsiteSwitches } from './WebsiteSwitches';

export const metadata = { title: 'Services · Website' };

function priceLabel(s: { priceType: string; priceFrom: number | null }) {
  if (s.priceType === 'ON_REQUEST' || s.priceFrom === null) return 'On request';
  return s.priceType === 'STARTING_AT' ? `From ${money(s.priceFrom)}` : money(s.priceFrom);
}

export default async function ServicesAdminPage() {
  if (!(await contentEditor())) return null;
  // Uncached settings read: the switch must show what is stored right now.
  const [services, addons, settings] = await Promise.all([listServices({ includeInactive: true }), listAddons(), loadSettings()]);

  return (
    <>
      <SectionHeader
        title="Services"
        description={
          settings.showPackages
            ? 'The services and packages clients can choose when they book. Open a service to add or change its packages. Hidden services stay in your records but are not shown or bookable online.'
            : 'The services clients can choose when they book. Open a service to add or change its packages, which only your team sees. Hidden services stay in your records but are not shown or bookable online.'
        }
        actions={
          <LinkButton href="/admin/website/services/new" variant="primary">
            <Plus className="h-4 w-4" /> New service
          </LinkButton>
        }
      />

      <WebsiteSwitches showPrices={settings.showPrices} showPackages={settings.showPackages} />

      {services.length === 0 ? (
        <EmptyState title="No services yet" description="Add the services you offer so clients can choose them when booking." action={<LinkButton href="/admin/website/services/new" variant="primary">Add a service</LinkButton>} />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th className="w-16">Order</Th>
                  <Th>Service</Th>
                  <Th>Category</Th>
                  <Th>Packages</Th>
                  <Th align="right">{settings.showPrices ? 'Price shown' : 'Price'}</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {services.map((s, i) => (
                  <tr key={s.id} className="hover:bg-surface-2/40">
                    <Td>
                      <MoveButtons kind="services" id={s.id} first={i === 0} last={i === services.length - 1} label={s.title} />
                    </Td>
                    <Td>
                      <Link href={`/admin/website/services/${s.id}`} className="flex items-center gap-3">
                        <span className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-surface-2">
                          {s.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={s.imageUrl} alt="" className="h-full w-full object-cover" />
                          )}
                        </span>
                        <span>
                          <span className="font-medium text-ink hover:underline">{s.title}</span>
                          <span className="block text-[13px] text-muted">/services/{s.slug}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td className="text-ink-2">{s.category}</Td>
                    <Td className="max-w-[14rem] text-ink-2">
                      {s.packages.some((p) => p.isActive) ? (
                        s.packages
                          .filter((p) => p.isActive)
                          .map((p) => p.name)
                          .join(', ')
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                    </Td>
                    <Td align="right">{priceLabel(s)}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {s.isActive ? <Badge tone="success">Live</Badge> : <Badge>Hidden</Badge>}
                        {s.isFeatured && <Badge tone="accent">Featured</Badge>}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {services.map((s, i) => (
                <li key={s.id} className="flex items-center gap-3 px-3 py-3">
                  <Link href={`/admin/website/services/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="h-14 w-11 shrink-0 overflow-hidden rounded-md bg-surface-2">
                      {s.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.imageUrl} alt="" className="h-full w-full object-cover" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{s.title}</span>
                      <span className="block text-[13px] text-muted">
                        {priceLabel(s)} · {s.isActive ? 'Live' : 'Hidden'}
                        {s.isFeatured ? ' · Featured' : ''}
                        {(() => {
                          const n = s.packages.filter((p) => p.isActive).length;
                          return n ? ` · ${n} ${n === 1 ? 'package' : 'packages'}` : '';
                        })()}
                      </span>
                    </span>
                  </Link>
                  <MoveButtons kind="services" id={s.id} first={i === 0} last={i === services.length - 1} label={s.title} />
                </li>
              ))}
            </MobileList>
          </div>
        </>
      )}

      <Panel className="mt-6" title="Add-ons" description="Extras clients can add to a booking, such as draping, hair styling or extra people. Leave the service blank to offer it with every service.">
        <AddonsPanel
          addons={addons.map((a) => ({ ...a, serviceTitle: services.find((s) => s.id === a.serviceId)?.title ?? null }))}
          services={services.map((s) => ({ id: s.id, title: s.title }))}
        />
      </Panel>
    </>
  );
}
