'use client';

import * as React from 'react';

/** On long forms, bring the first field error into view after a failed save. */
export function useScrollToError(fieldErrors: Record<string, string>) {
  React.useEffect(() => {
    if (!Object.keys(fieldErrors).length) return;
    const el = document.querySelector<HTMLElement>('main form p[role="alert"], form p[role="alert"]');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [fieldErrors]);
}
