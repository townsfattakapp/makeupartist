'use client';

import * as React from 'react';
import { SITE_THEME_SCRIPT } from '@/lib/site-theme';

const noop = () => () => {};

/**
 * The inline script that applies the saved light/dark choice before the first paint.
 * It is only output in the server HTML (and kept during hydration so the markup matches): React
 * never runs scripts it creates on the client, and warns when asked to, e.g. when a not-found
 * page re-renders the root layout in the browser.
 */
export function SiteThemeScript() {
  const serverOrHydrating = React.useSyncExternalStore(
    noop,
    () => false,
    () => true,
  );
  return serverOrHydrating ? <script dangerouslySetInnerHTML={{ __html: SITE_THEME_SCRIPT }} /> : null;
}
