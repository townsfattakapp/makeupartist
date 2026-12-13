// Light and dark mode for the public website (the admin has its own, cookie-based switch).
//
// The choice lives in localStorage so public pages stay static and cacheable. A tiny inline script
// in <head> sets data-site-theme on <html> before the first paint: the saved choice, or else the
// device's own setting. CSS in globals.css does the rest; the toggle is SiteThemeToggle.

export type SiteTheme = 'light' | 'dark';

export const SITE_THEME_KEY = 'site-theme';

export const SITE_THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${SITE_THEME_KEY}');if(t!=='light'&&t!=='dark')t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-site-theme',t)}catch(e){}})();`;

/** Browser-bar colours for each theme (the page background). */
export const SITE_THEME_COLOR: Record<SiteTheme, string> = { light: '#fdf6f5', dark: '#170b0e' };
