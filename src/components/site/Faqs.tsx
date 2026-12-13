import { Plus } from 'lucide-react';
import type { Faq } from '@/lib/server/domain/content';
import { paragraphs } from './lib';
import * as ui from './styles';

/** Native <details> accordion: keyboard and screen-reader friendly without JavaScript. */
export function Faqs({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="border-t border-line-strong">
      {faqs.map((f) => (
        <details key={f.id} className="group border-b border-line-strong">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-6 py-5 text-left [&::-webkit-details-marker]:hidden">
            <span className="text-[1.05rem] font-medium text-ink md:text-[1.12rem]">{f.question}</span>
            <Plus className="group-open:rotate-45 mt-1 h-4 w-4 shrink-0 text-muted transition-transform" strokeWidth={1.5} aria-hidden />
          </summary>
          <div className={`${ui.prose} max-w-3xl pb-6`}>
            {paragraphs(f.answer).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

export function faqLd(faqs: Faq[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
  };
}
