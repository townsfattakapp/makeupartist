import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, Banknote, CircleDot, Mail, MessageCircle, Phone, Repeat, StickyNote, Users } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { findApplicationDuplicates, getApplication, listEnrolments } from '@/lib/server/domain/academy';
import { getSettings } from '@/lib/server/domain/settings';
import { Badge, KeyValue, LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  APPLICATION_STATUS_TONES,
  ENROLMENT_STATUSES,
  ENROLMENT_STATUS_TONES,
  EXPERIENCE_LEVELS,
  LEARNING_GOALS,
  MODE_PREFERENCES,
  NOTE_TYPES,
  OPEN_APPLICATION_STATUSES,
  SCHEDULE_PREFERENCES,
} from '@/lib/academy';
import { formatDate, formatDateTime, todayISO, whatsappLink } from '@/lib/format';
import { cn } from '@/lib/cn';
import { academyFormOptions } from '../../_components/form-data';
import { ApplicationActions, FollowUpButton, NoteForm, StageStepper } from './ApplicationControls';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = /^[0-9a-f-]{36}$/i.test(id) ? await getApplication(id) : null;
  return { title: a ? `${a.name} · Academy application` : 'Academy application' };
}

const EVENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  NOTE: StickyNote,
  CALL: Phone,
  WHATSAPP: MessageCircle,
  EMAIL: Mail,
  MEETING: Users,
  STATUS_CHANGE: Repeat,
  PAYMENT: Banknote,
};

const isPast = (iso: string) => new Date(iso).getTime() < Date.now();

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const a = await getApplication(id);
  if (!a) notFound();

  const canEdit = userCan(user, 'academy.manage');
  const showMoney = userCan(user, 'finance.view');
  const [dupes, enrolments, opts, settings] = await Promise.all([
    findApplicationDuplicates(a),
    listEnrolments({ applicationId: a.id }),
    canEdit ? academyFormOptions(showMoney) : Promise.resolve({ courses: [], team: [] }),
    getSettings(),
  ]);
  const today = todayISO();
  const first = a.name.split(/\s+/)[0];
  const wa = whatsappLink(
    a.whatsapp ?? a.phone,
    `Hello ${first}, this is ${settings.studioName} about your academy application ${a.reference}${a.courseTitle ? ` for ${a.courseTitle}` : ''}.`,
  );
  const summary = {
    id: a.id,
    reference: a.reference,
    name: a.name,
    status: a.status,
    courseId: a.courseId,
    batchId: a.batchId,
    isMinor: a.isMinor,
    hasGuardianConsent: !!a.guardianConsentAt,
    nextFollowUpAt: a.nextFollowUpAt,
    assignedTo: a.assignedTo,
  };
  const isOpen = OPEN_APPLICATION_STATUSES.includes(a.status);
  const overdue = !!a.nextFollowUpAt && isOpen && isPast(a.nextFollowUpAt);

  return (
    <>
      <PageHeader
        back={{ href: '/admin/academy', label: 'Academy' }}
        title={a.name}
        meta={
          <>
            <span className="tabular text-[13px] text-muted">{a.reference}</span>
            <Badge tone={APPLICATION_STATUS_TONES[a.status]} dot>
              {APPLICATION_STATUSES[a.status]}
            </Badge>
            {a.isMinor && <Badge tone="warning">Under 18</Badge>}
            <span className="text-[13px] text-muted">
              via {APPLICATION_SOURCES[a.source]} · {formatDateTime(a.createdAt)}
            </span>
          </>
        }
        actions={
          <>
            {wa && (
              <a href={wa} target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
            <ApplicationActions app={summary} canEdit={canEdit} courses={opts.courses} showMoney={showMoney} />
          </>
        }
      />

      {a.status === 'ENROLLED' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/20 bg-ok-bg px-4 py-3 text-sm text-ok">
          <span>Enrolled. Fees, attendance and the certificate are managed from the enrolment.</span>
          <span className="flex gap-2">
            {enrolments[0] && <LinkButton size="sm" href={`/admin/academy/enrolments/${enrolments[0].id}`}>Open enrolment</LinkButton>}
            {a.customerId && <LinkButton size="sm" href={`/admin/customers/${a.customerId}`}>Customer</LinkButton>}
          </span>
        </div>
      )}
      {a.status === 'NOT_JOINING' && (
        <div className="mb-5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
          Not joining: <span className="font-medium text-ink">{a.notJoiningReason}</span>
        </div>
      )}
      {isOpen && (
        <div className="mb-5">
          <StageStepper app={summary} canEdit={canEdit} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
        <div className="min-w-0 space-y-5">
          <Panel title="Application">
            <KeyValue
              items={[
                { label: 'Course', value: a.courseTitle ?? 'Not sure yet' },
                { label: 'Preferred batch', value: a.batchLabel ?? (a.batchStartDate ? `Starts ${formatDate(a.batchStartDate)}` : null) },
                { label: 'Wants to start', value: a.preferredStart ? formatDate(a.preferredStart, 'long') : null },
                { label: 'Schedule', value: a.preferredSchedule ? SCHEDULE_PREFERENCES[a.preferredSchedule] : null },
                { label: 'Learning mode', value: a.modePreference ? MODE_PREFERENCES[a.modePreference] : null },
                { label: 'Experience', value: a.experience ? EXPERIENCE_LEVELS[a.experience] : null },
                { label: 'Goal', value: a.goal ? LEARNING_GOALS[a.goal] : null },
                { label: 'Date of birth', value: a.dateOfBirth ? `${formatDate(a.dateOfBirth)} (${a.age} years)` : null },
                { label: 'City', value: a.city },
                { label: 'Heard about us', value: a.heardFrom },
                { label: 'Message', value: a.message && <span className="whitespace-pre-line">{a.message}</span>, full: true },
              ]}
            />
          </Panel>

          {a.isMinor && (
            <Panel
              title={
                <span className="inline-flex items-center gap-2 text-warn">
                  <AlertTriangle className="h-4 w-4" /> Under 18: parent or guardian
                </span>
              }
              description="Speak with the parent or guardian before enrolling, and keep them in the loop about fees and timings."
            >
              <KeyValue
                items={[
                  { label: 'Name', value: a.guardianName },
                  { label: 'Phone', value: a.guardianPhone && <a href={`tel:${a.guardianPhone}`} className="hover:underline">{a.guardianPhone}</a> },
                  {
                    label: 'Agreement',
                    value: a.guardianConsentAt ? `Recorded ${formatDateTime(a.guardianConsentAt)}` : <span className="font-medium text-bad">Not recorded</span>,
                  },
                ]}
              />
            </Panel>
          )}

          <Panel title="History">
            {canEdit && (
              <div className="mb-5 rounded-xl border border-line bg-surface-2/40 p-3">
                <NoteForm app={summary} />
              </div>
            )}
            {a.events.length === 0 ? (
              <p className="text-sm text-muted">Nothing has been logged yet.</p>
            ) : (
              <ol className="relative space-y-4 before:absolute before:top-1 before:bottom-1 before:left-[11px] before:w-px before:bg-line">
                {a.events.map((e) => {
                  const Icon = EVENT_ICONS[e.type] ?? CircleDot;
                  const human = e.type in NOTE_TYPES;
                  return (
                    <li key={e.id} className="relative flex gap-3">
                      <span className={cn('relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-surface', human ? 'text-ink' : 'text-muted')}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-sm break-words whitespace-pre-line', human ? 'text-ink' : 'text-ink-2')}>{e.body}</p>
                        <p className="mt-0.5 text-[13px] text-muted">
                          {e.createdByName ?? 'System'} · {formatDateTime(e.createdAt)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Contact">
            <ul className="space-y-2 text-sm">
              {a.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted" />
                  <a href={`tel:${a.phone}`} className="hover:underline">{a.phone}</a>
                </li>
              )}
              {wa && (
                <li className="flex items-center gap-2">
                  <MessageCircle className="h-3.5 w-3.5 text-muted" />
                  <a href={wa} target="_blank" rel="noopener" className="hover:underline">
                    {a.whatsapp ?? a.phone} (WhatsApp)
                  </a>
                </li>
              )}
              {a.email && (
                <li className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-muted" />
                  <a href={`mailto:${a.email}`} className="truncate hover:underline">{a.email}</a>
                </li>
              )}
            </ul>
            <dl className="mt-4 space-y-1 border-t border-line pt-3 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Agreed to be contacted</dt>
                <dd className="text-ink-2">{a.termsAcceptedAt ? formatDate(a.termsAcceptedAt.slice(0, 10)) : 'Not recorded'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">WhatsApp updates</dt>
                <dd className="text-ink-2">{a.whatsappConsent === 'OPTED_IN' ? 'Yes' : a.whatsappConsent === 'OPTED_OUT' ? 'Turned off' : 'Not asked for'}</dd>
              </div>
              {a.feePolicySeen && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Fee policy</dt>
                  <dd className="text-ink-2">Shown on the form</dd>
                </div>
              )}
            </dl>
          </Panel>

          {isOpen && (
            <Panel title="Follow-up" actions={canEdit && <FollowUpButton app={summary} team={opts.team} today={today} />}>
              <KeyValue
                items={[
                  {
                    label: 'Next follow-up',
                    value: a.nextFollowUpAt ? <span className={cn(overdue && 'font-medium text-bad')}>{formatDateTime(a.nextFollowUpAt)}</span> : 'None set',
                  },
                  { label: 'Assigned to', value: a.assignedName ?? 'Unassigned' },
                ]}
              />
            </Panel>
          )}

          {enrolments.length > 0 && (
            <Panel title="Enrolments">
              <ul className="space-y-2 text-sm">
                {enrolments.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3">
                    <Link href={`/admin/academy/enrolments/${e.id}`} className="min-w-0 hover:underline">
                      <span className="font-medium">{e.courseTitle}</span>
                      <span className="block text-[13px] text-muted">{e.batchLabel ?? `Starts ${formatDate(e.batchStartDate)}`}</span>
                    </Link>
                    <Badge tone={ENROLMENT_STATUS_TONES[e.status]}>{ENROLMENT_STATUSES[e.status]}</Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {(dupes.applications.length > 0 || (dupes.customers.length > 0 && !a.customerId)) && (
            <Panel
              title={
                <span className="inline-flex items-center gap-2 text-warn">
                  <AlertTriangle className="h-4 w-4" /> Possible duplicates
                </span>
              }
              description="Same phone number or email."
            >
              <ul className="space-y-2 text-sm">
                {dupes.customers.map((c) => (
                  <li key={c.id}>
                    <Link href={`/admin/customers/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                    <span className="text-[13px] text-muted"> · existing customer</span>
                  </li>
                ))}
                {dupes.applications.map((d) => (
                  <li key={d.id}>
                    <Link href={`/admin/academy/applications/${d.id}`} className="font-medium hover:underline">{d.name}</Link>
                    <span className="text-[13px] text-muted">
                      {' '}
                      · {d.reference} · {APPLICATION_STATUSES[d.status]}
                      {d.courseTitle ? ` · ${d.courseTitle}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
              {dupes.customers.length > 0 && !a.customerId && <p className="mt-3 text-[13px] text-muted">When you enrol, the existing customer record is used, not a new one.</p>}
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
