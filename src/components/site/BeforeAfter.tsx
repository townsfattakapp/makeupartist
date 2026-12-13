'use client';

import * as React from 'react';
import Image from 'next/image';
import { ChevronsLeftRight } from 'lucide-react';

/**
 * Before/after comparison. A native range input drives the split, so it works with
 * keyboard (arrows, Home/End), touch, mouse and screen readers without custom handling.
 */
export function BeforeAfter({ before, after, title }: { before: string; after: string; title: string }) {
  const [pos, setPos] = React.useState(50);
  const id = React.useId();
  return (
    <figure>
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface-2 outline-offset-4 outline-focus select-none has-[input:focus-visible]:outline-2 sm:aspect-[5/6]">
        <Image src={after} alt={`${title}: after`} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <Image src={before} alt={`${title}: before`} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-px bg-bg/90" style={{ left: `${pos}%` }} aria-hidden>
          <span className="absolute top-1/2 left-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-bg text-ink shadow-md">
            <ChevronsLeftRight className="h-4 w-4" strokeWidth={1.5} />
          </span>
        </div>
        <span className="pointer-events-none absolute top-3 left-3 bg-bg/90 px-2.5 py-1 text-[0.75rem] tracking-[0.14em] text-ink uppercase">Before</span>
        <span className="pointer-events-none absolute top-3 right-3 bg-bg/90 px-2.5 py-1 text-[0.75rem] tracking-[0.14em] text-ink uppercase">After</span>
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          aria-label="Compare before and after"
          aria-valuetext={`${pos}% before shown`}
        />
      </div>
      <figcaption className="mt-3 text-[0.85rem] text-muted">
        <label htmlFor={id}>Drag, or use the arrow keys, to compare before and after.</label>
      </figcaption>
    </figure>
  );
}
