'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { moveContentAction } from './actions';
import { useAction } from '@/components/admin/forms';

type Kind = 'services' | 'looks' | 'categories' | 'testimonials' | 'faqs' | 'instagram' | 'addons';

/** Up/down arrows that change the order items appear on the public site. */
export function MoveButtons({ kind, id, first, last, label }: { kind: Kind; id: string; first: boolean; last: boolean; label: string }) {
  const { run, pending } = useAction(moveContentAction);
  const cls = 'rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-25 disabled:hover:bg-transparent';
  return (
    <span className="inline-flex">
      <button type="button" className={cls} disabled={first || pending} onClick={() => run({ kind, id, direction: 'up' })} aria-label={`Move ${label} up`}>
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button type="button" className={cls} disabled={last || pending} onClick={() => run({ kind, id, direction: 'down' })} aria-label={`Move ${label} down`}>
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
