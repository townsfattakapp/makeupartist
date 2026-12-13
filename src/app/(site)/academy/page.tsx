import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSettings } from '@/lib/server/domain/settings';
import { getAcademySettings, getPublicCourses, type PublicCourse } from '@/lib/server/domain/academy';
import { COURSE_LEVELS, COURSE_MODES, seatsLabel } from '@/lib/academy';
import { money, todayISO, whatsappLink } from '@/lib/format';
import { PageIntro } from '@/components/site/cards';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd } from '@/components/site/structured-data';
import { ApplyForm } from '@/components/site/academy/ApplyForm';
import type { ApplyConfig, ApplyCourse } from '@/components/site/academy/shared';
import * as ui from '@/components/site/styles';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const [s, academy, courses] = await Promise.all([getSettings(), getAcademySettings(), getPublicCourses()]);
  if (!academy.enabled) return { title: 'Not found', robots: { index: false } };
  const who = s.artistName || s.studioName;
  const description = courses.length
    ? `${courses.map((c) => c.title).slice(0, 4).join(', ')}: makeup courses by ${who}. ${s.showPrices ? 'Batches, fees' : 'Batches'} and how to apply.`
    : `Makeup courses by ${who}. Register your interest and hear first when batches open.`;
  return {
    title: 'Makeup academy',
    description,
    alternates: { canonical: '/academy' },
    openGraph: { title: `Makeup academy · ${s.studioName}`, description, url: '/academy' },
  };
}

export default async function AcademyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [s, academy, courses, sp] = await Promise.all([getSettings(), getAcademySettings(), getPublicCourses(), searchParams]);
  if (!academy.enabled) notFound();

  const presetCourse = courses.find((c) => c.slug === sp.course || c.id === sp.course);
  const presetBatch = presetCourse?.batches.find((b) => b.id === sp.batch);
  const applyCourses: ApplyCourse[] = courses.map((c) => ({
    id: c.id,
    title: c.title,
    batches: c.batches.map((b) => ({ id: b.id, label: b.label, schedule: b.schedule, seatsLeft: b.seatsLeft })),
  }));
  const config: ApplyConfig = {
    studioName: s.studioName,
    whatsapp: s.whatsapp || null,
    responseTimeHours: s.responseTimeHours,
    feePolicy: academy.feePolicy,
  };
  const wa = s.whatsapp ? whatsappLink(s.whatsapp, 'Hello, I would like to know about your makeup courses.') : null;
  const interestOnly = courses.length === 0;

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: 'Home', path: '/' }, { name: 'Academy', path: '/academy' }])]} />
      <PageIntro eyebrow="Academy" title={interestOnly ? 'Makeup courses are on the way' : 'Learn makeup with us'} lede={academy.intro ?? undefined}>
        {!interestOnly && academy.acceptingApplications && (
          <div className="animate-fade-up mt-8">
            <a href="#apply" className={ui.btnPrimary}>
              Apply now
            </a>
          </div>
        )}
      </PageIntro>

      {!interestOnly && (
        <section className={`${ui.container} pb-16 md:pb-24`} aria-label="Courses">
          <ol className="border-t border-line-strong">
            {courses.map((c) => (
              <CourseRow key={c.id} course={c} accepting={academy.acceptingApplications} />
            ))}
          </ol>
        </section>
      )}

      <section id="apply" className="scroll-mt-24 border-t border-line bg-surface-2/40">
        <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8 md:py-24">
          <p className="eyebrow">{interestOnly ? 'Register your interest' : 'Apply'}</p>
          <h2 className="display mt-3 text-[2.2rem] leading-tight text-ink sm:text-[2.8rem]">
            {interestOnly ? 'Hear first when batches open' : 'Tell us about yourself'}
          </h2>
          {academy.acceptingApplications ? (
            <>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-2">
                {interestOnly
                  ? 'Leave your details and what you would like to learn. We will contact you when the first courses are ready. Nothing is booked or charged.'
                  : 'One short form. We will call or message you to talk it through before anything is confirmed. Applying does not reserve a seat.'}
              </p>
              <div className="mt-10">
                <ApplyForm
                  key={`${presetCourse?.id ?? ''}:${presetBatch?.id ?? ''}`}
                  courses={applyCourses} config={config} today={todayISO()} preset={{ courseId: presetCourse?.id ?? null, batchId: presetBatch?.id ?? null }} />
              </div>
            </>
          ) : (
            <div className="mt-6 rounded-[var(--radius-card)] border border-line bg-surface p-6 text-[15px] leading-relaxed text-ink-2">
              <p className="font-medium text-ink">We are not taking academy applications at the moment.</p>
              <p className="mt-2">Please check back soon{wa ? ', or message us and we will let you know when applications open.' : '.'}</p>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className={cn(ui.btnGhost, 'mt-5')}>
                  Message us on WhatsApp
                </a>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

function CourseRow({ course: c, accepting }: { course: PublicCourse; accepting: boolean }) {
  const facts = [COURSE_LEVELS[c.level], COURSE_MODES[c.mode], c.durationText].filter(Boolean);
  return (
    <li className="grid gap-6 border-b border-line-strong py-10 md:grid-cols-[minmax(0,15rem)_1fr] md:gap-10 md:py-14">
      {c.imageUrl ? (
        <div className="relative aspect-[4/5] w-full max-w-[15rem] overflow-hidden bg-surface-2">
          <Image src={c.imageUrl} alt="" fill sizes="(min-width: 768px) 15rem, 60vw" className="object-cover" />
        </div>
      ) : (
        <div className="hidden md:block" />
      )}
      <div className="min-w-0">
        <p className={cn(ui.smallCaps, 'text-muted')}>{facts.join(' · ')}</p>
        <h2 id={`course-${c.slug}`} className="display mt-3 text-[2rem] leading-tight text-ink md:text-[2.6rem]">
          {c.title}
        </h2>
        <p className="mt-4 max-w-2xl text-[1.02rem] leading-relaxed whitespace-pre-line text-ink-2">{c.summary}</p>

        <dl className="mt-6 grid max-w-2xl gap-x-8 gap-y-4 text-[15px] sm:grid-cols-2">
          <div>
            <dt className="text-[13px] text-muted">Fee</dt>
            <dd className="mt-0.5 font-medium text-ink">{c.fee !== null ? money(c.fee) : 'Fee on request'}</dd>
          </div>
          {c.kitIncluded && (
            <div>
              <dt className="text-[13px] text-muted">Kit</dt>
              <dd className="mt-0.5 text-ink">{c.kitIncluded}</dd>
            </div>
          )}
          {c.certificate && (
            <div>
              <dt className="text-[13px] text-muted">Certificate</dt>
              <dd className="mt-0.5 text-ink">{c.certificate}</dd>
            </div>
          )}
        </dl>

        {c.curriculum.length > 0 && (
          <div className="mt-8 max-w-2xl">
            <h3 className="text-[15px] font-medium text-ink">What you will learn</h3>
            <ul className="mt-3 grid gap-x-8 gap-y-2 text-[15px] leading-relaxed text-ink-2 sm:grid-cols-2">
              {c.curriculum.map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-accent-ink" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 max-w-2xl">
          <h3 className="text-[15px] font-medium text-ink">Upcoming batches</h3>
          {c.batches.length === 0 ? (
            <p className="mt-2 text-[15px] text-ink-2">Dates to be announced. Apply and we will tell you when the next batch opens.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
              {c.batches.map((b) => (
                <li key={b.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    {b.label && <p className="text-[15px] font-medium text-ink">{b.label}</p>}
                    <p className={cn('text-[14px]', b.label ? 'text-ink-2' : 'font-medium text-ink')}>{b.schedule}</p>
                    <p className={cn('mt-0.5 text-[13px]', b.seatsLeft > 0 ? 'text-muted' : 'text-warn')}>
                      {b.seatsLeft > 0 ? seatsLabel(b.seatsLeft) : 'Batch full – join the waitlist'}
                      {b.fee !== null && b.fee !== c.fee ? ` · ${money(b.fee)}` : ''}
                    </p>
                  </div>
                  {accepting && (
                    <Link href={`/academy?course=${encodeURIComponent(c.slug)}&batch=${b.id}#apply`} className={cn(ui.btnGhost, 'h-11 shrink-0 self-start sm:self-auto')}>
                      {b.seatsLeft > 0 ? 'Apply for this batch' : 'Join the waitlist'}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {accepting && (
          <Link href={`/academy?course=${encodeURIComponent(c.slug)}#apply`} className={cn(ui.link, 'mt-8 inline-block text-[15px] text-accent-ink')}>
            Apply for {c.title} →
          </Link>
        )}
      </div>
    </li>
  );
}
