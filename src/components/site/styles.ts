// Public-site class recipes. Kept as Tailwind utility strings (not global CSS) so they are
// generated with the pages that use them and cannot drift from the admin stylesheet.

export const container = 'mx-auto w-full max-w-[1240px] px-5 sm:px-8';

/** Press feedback shared by every glass control (the glass itself is .glass-btn in globals.css). */
export const glassMotion =
  'transition-[background-color,box-shadow,color,transform] duration-300 ease-[var(--ease-out-soft)] active:scale-[0.97] motion-reduce:active:scale-100';

const btnBase = `inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[0.9rem] font-medium tracking-[0.01em] whitespace-nowrap ${glassMotion}`;
/** The main call to action: rose-crimson glass in light mode, bright rose glass in dark mode. */
export const btnPrimary = `${btnBase} glass-btn glass-btn-tint`;
/** Secondary actions: clear frosted glass. */
export const btnGhost = `${btnBase} glass-btn glass-btn-clear`;
/** Frosted white glass on the deep wine bands (booking band, footer). */
export const btnOnBand = `${btnBase} glass-btn glass-btn-band`;
/** Round glass button over a photograph (add the size and position). */
export const glassChip = `glass-btn glass-btn-chip ${glassMotion}`;

/** Underline that draws in on hover (and stays for the current page). */
export const link =
  'bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-[position:0_100%] bg-no-repeat pb-0.5 transition-[background-size] duration-300 hover:bg-[length:100%_1px] aria-[current=page]:bg-[length:100%_1px]';

/** Long-form text (about, privacy, terms, service descriptions). */
export const prose =
  'text-base leading-[1.75] text-ink-2 [&_a]:text-accent-ink [&_a]:underline [&_a]:underline-offset-[3px] [&_h2]:mt-12 [&_h2]:font-display [&_h2]:text-[1.65rem] [&_h2]:leading-tight [&_h2]:text-ink [&_h3]:mt-7 [&_h3]:font-semibold [&_h3]:text-ink [&_li+li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&>*+*]:mt-4';

/** Put `zoomWrap` on the frame and `zoomImg` on the image inside it. */
export const zoomWrap = 'group/zoom overflow-hidden';
export const zoomImg =
  'transition-transform duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/zoom:scale-[1.035] motion-reduce:transition-none';

export const smallCaps = 'text-[0.75rem] tracking-[0.14em] uppercase';
