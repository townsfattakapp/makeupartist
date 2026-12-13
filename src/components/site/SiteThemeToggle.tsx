'use client';

import * as React from 'react';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/cn';
import * as ui from './styles';
import { SITE_THEME_KEY, SITE_THEME_COLOR, type SiteTheme } from '@/lib/site-theme';

const ATTR = 'data-site-theme';

function current(): SiteTheme {
  return document.documentElement.getAttribute(ATTR) === 'dark' ? 'dark' : 'light';
}

function stored(): SiteTheme | null {
  try {
    const t = localStorage.getItem(SITE_THEME_KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

function deviceTheme(): SiteTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: SiteTheme, animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('site-theme-switching');
    window.setTimeout(() => root.classList.remove('site-theme-switching'), 400);
  }
  root.setAttribute(ATTR, theme);
  // Keep the browser bar in step with the page.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', SITE_THEME_COLOR[theme]));
}

/** The theme as the page shows it: the attribute on <html>, watched so every toggle stays in step. */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [ATTR] });
  return () => observer.disconnect();
}

/**
 * Light / dark switch for the public site. The icon shown is the mode it switches to; both icons are
 * rendered and CSS picks one, so the button is right before hydration too. Until someone chooses,
 * the site follows the device setting, including when that changes.
 */
export function SiteThemeToggle({ className }: { className?: string }) {
  const theme = React.useSyncExternalStore<SiteTheme | null>(subscribe, current, () => null);

  React.useEffect(() => {
    // The head script does not run on a client-side visit that began in the admin.
    if (!document.documentElement.hasAttribute(ATTR)) apply(stored() ?? deviceTheme(), false);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = (e: MediaQueryListEvent) => {
      if (!stored()) apply(e.matches ? 'dark' : 'light', true);
    };
    mq.addEventListener('change', follow);
    return () => mq.removeEventListener('change', follow);
  }, []);

  const toggle = () => {
    const next: SiteTheme = current() === 'dark' ? 'light' : 'dark';
    apply(next, true);
    try {
      localStorage.setItem(SITE_THEME_KEY, next);
    } catch {
      // Private browsing without storage: the switch still works for this page.
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Dark mode"
      aria-pressed={theme === null ? undefined : theme === 'dark'}
      title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className={cn(
        'glass-btn glass-btn-clear flex h-11 w-11 items-center justify-center rounded-full',
        ui.glassMotion,
        className,
      )}
    >
      <Moon className="site-theme-icon-light h-[1.15rem] w-[1.15rem]" strokeWidth={1.5} aria-hidden />
      <Sun className="site-theme-icon-dark h-[1.15rem] w-[1.15rem]" strokeWidth={1.5} aria-hidden />
    </button>
  );
}
