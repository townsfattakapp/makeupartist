import { JsonLd } from './JsonLd';
import { breadcrumbLd } from './structured-data';
import * as ui from './styles';

/** Shared frame for the privacy notice and terms: title, date, contents list and long-form text. */
export function LegalPage({
  title,
  path,
  updated,
  intro,
  sections,
}: {
  title: string;
  path: string;
  updated: string;
  intro: React.ReactNode;
  sections: { id: string; title: string; body: React.ReactNode }[];
}) {
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: 'Home', path: '/' }, { name: title, path }])} />
      <article className={`${ui.container} grid gap-12 pt-14 pb-24 md:grid-cols-12 md:pt-24`}>
        <header className="md:col-span-12">
          <h1 className="display text-5xl text-ink md:text-7xl">{title}</h1>
          <p className="mt-4 text-[0.9rem] text-muted">Last updated {updated}</p>
        </header>
        <nav aria-label="On this page" className="md:sticky md:top-28 md:col-span-3 md:self-start">
          <h2 className={`${ui.smallCaps} text-muted`}>On this page</h2>
          <ol className="mt-2 text-[0.9rem]">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block py-2 text-ink-2 hover:text-ink hover:underline hover:underline-offset-4">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className={`${ui.prose} max-w-[68ch] md:col-span-8 md:col-start-5`}>
          <div className="space-y-4 text-[1.08rem]">{intro}</div>
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-28 space-y-4">
              <h2>{s.title}</h2>
              {s.body}
            </section>
          ))}
        </div>
      </article>
    </>
  );
}
