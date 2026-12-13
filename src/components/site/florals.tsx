// Decorative florals for the public site, drawn as SVG so they stay crisp, weigh almost nothing and
// follow the light and dark themes. Every piece is aria-hidden: none of them carries information.
//
// Colours come from the --petal-*, --leaf, --stamen, --wash-* and --floral-line tokens in globals.css.
// Three looks, used sparingly:
//   PaperBloom / PaperSprig / PaperBouquet  flat cut-paper shapes with paper-white gaps between petals
//   InkBlossom (+ Wash)                     fine line drawing over a soft watercolour wash
//   Frangipani                              a small five-petal mark for ornaments and dividers
//   BrushBouquet                            makeup brushes and a lipstick tied with a bow

import { cn } from '@/lib/cn';

type SvgProps = { className?: string; style?: React.CSSProperties };

const P = (n: number) => `var(--petal-${n})`;

// ---------------------------------------------------------------------------
// Cut paper
// ---------------------------------------------------------------------------

/** A broad fan petal with a soft notch at the tip, pointing up from (0,0); 100 units long. */
const FAN_PETAL =
  'M0 0C-10-12-38-48-40-74C-42-92-26-104-12-98C-6-95-2-90 0-86C2-90 6-95 12-98C26-104 42-92 40-74C38-48 10-12 0 0Z';
/** A slender leaf pointing up from (0,0); 100 units long. */
const LEAF = 'M0 0C9-26 8-62 0-100C-8-62-9-26 0 0Z';
/** A closed bud pointing up from (0,0); 52 units long. */
const BUD = 'M0 0C-15-8-19-31 0-52C19-31 15-8 0 0Z';
/** The little crown of sepals under a flower head. */
const CALYX = 'M-11 2C-15-6-13-11-9-12C-7-8-4-7-2-8C-2-12 0-15 0-15C0-15 2-12 2-8C4-7 7-8 9-12C13-11 15-6 11 2C6 5-6 5-11 2Z';

/** Paper-white gaps between shapes: each one is outlined in the page colour. */
const gap = { stroke: 'var(--paper)', strokeWidth: 3, strokeLinejoin: 'round' as const, paintOrder: 'stroke' as const };

function OpenBloom({ x, y, r, petals = 5, turn = 0, color, center = true }: { x: number; y: number; r: number; petals?: number; turn?: number; color: string; center?: boolean }) {
  const s = r / 100;
  return (
    <g transform={`translate(${x} ${y})`}>
      {Array.from({ length: petals }, (_, i) => (
        // Alternate petals sit a touch shorter, so the bloom does not look stamped out.
        <path key={i} d={FAN_PETAL} fill={color} {...gap} transform={`rotate(${turn + (360 / petals) * i}) scale(${s * (i % 2 ? 0.9 : 1)})`} />
      ))}
      {center && (
        <>
          <circle r={r * 0.13} fill="var(--stamen)" {...gap} strokeWidth={2} />
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} r={r * 0.022} fill="var(--stamen-dot)" transform={`rotate(${a}) translate(0 ${-r * 0.06})`} />
          ))}
        </>
      )}
    </g>
  );
}

/** A flower seen from the side: a fan of petals rising from a calyx. */
function CupBloom({ x, y, r, turn = 0, color }: { x: number; y: number; r: number; turn?: number; color: string }) {
  const s = r / 100;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      {[
        [-52, 0.78],
        [52, 0.78],
        [-20, 1],
        [20, 1],
      ].map(([a, k]) => (
        <path key={a} d={FAN_PETAL} fill={color} {...gap} transform={`rotate(${a}) scale(${s * k})`} />
      ))}
      <path d={CALYX} fill="var(--leaf)" transform={`scale(${Math.max(s * 1.4, 0.55)})`} />
    </g>
  );
}

function Bud({ x, y, size, turn = 0, color }: { x: number; y: number; size: number; turn?: number; color: string }) {
  const s = size / 52;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`}>
      <path d={BUD} fill={color} {...gap} strokeWidth={3 / s} />
      <path d={CALYX} fill="var(--leaf)" />
    </g>
  );
}

function Leaf({ x, y, length, turn }: { x: number; y: number; length: number; turn: number }) {
  return <path d={LEAF} fill="var(--leaf)" transform={`translate(${x} ${y}) rotate(${turn}) scale(${length / 100})`} />;
}

function Stem({ d }: { d: string }) {
  return <path d={d} fill="none" stroke="var(--leaf)" strokeWidth={3.2} strokeLinecap="round" />;
}

/** A single open cut-paper bloom. */
export function PaperBloom({ className, style, petals = 5, color = 2 }: SvgProps & { petals?: number; color?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  return (
    <svg viewBox="-110 -110 220 220" className={className} style={style} aria-hidden focusable="false">
      <OpenBloom x={0} y={0} r={100} petals={petals} turn={-8} color={P(color)} />
    </svg>
  );
}

/** A small stem with one side-on flower, a bud and two leaves. */
export function PaperSprig({ className, style }: SvgProps) {
  return (
    <svg viewBox="0 0 160 240" className={className} style={style} aria-hidden focusable="false">
      <Stem d="M80 236C82 190 74 150 66 108" />
      <Stem d="M80 200C96 176 110 150 118 126" />
      <Leaf x={80} y={232} length={78} turn={-38} />
      <Leaf x={80} y={232} length={64} turn={34} />
      <Bud x={118} y={126} size={40} turn={18} color={P(5)} />
      <CupBloom x={66} y={108} r={62} turn={-10} color={P(3)} />
    </svg>
  );
}

/** A loose bouquet in the cut-paper style, stems gathered at the bottom centre. */
export function PaperBouquet({ className, style }: SvgProps) {
  return (
    <svg viewBox="0 0 300 400" className={className} style={style} aria-hidden focusable="false">
      <Stem d="M150 396C140 320 118 220 100 132" />
      <Stem d="M150 396C160 320 196 250 214 184" />
      <Stem d="M150 396C150 300 156 180 160 86" />
      <Stem d="M150 396C176 352 210 318 236 292" />
      <Stem d="M150 396C120 360 96 316 78 280" />
      <Leaf x={150} y={394} length={104} turn={-58} />
      <Leaf x={150} y={394} length={88} turn={-30} />
      <Leaf x={150} y={394} length={96} turn={46} />
      <Leaf x={150} y={394} length={70} turn={70} />
      <Leaf x={128} y={300} length={54} turn={-24} />
      <Leaf x={170} y={300} length={50} turn={30} />
      <Bud x={160} y={86} size={46} turn={4} color={P(4)} />
      <OpenBloom x={98} y={128} r={66} turn={-14} color={P(1)} />
      <CupBloom x={214} y={184} r={64} turn={22} color={P(5)} />
      <OpenBloom x={238} y={290} r={38} petals={4} turn={10} color={P(2)} />
      <CupBloom x={78} y={280} r={52} turn={-34} color={P(3)} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Line drawing over watercolour
// ---------------------------------------------------------------------------

/** A long petal outline, pointing up from (0,0); 100 units long. */
const LINE_PETAL = 'M0 0C-22-16-31-58-13-94C-7-104 7-104 13-94C31-58 22-16 0 0Z';
const VEINS = 'M0-8Q2-50 0-86M0-30Q-8-52-9-72M0-30Q8-52 9-72';

function LineFlower({ x, y, r, turn = 0, petals = 5 }: { x: number; y: number; r: number; turn?: number; petals?: number }) {
  const s = r / 100;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      {Array.from({ length: petals }, (_, i) => {
        const a = (360 / petals) * i;
        const k = i % 2 ? 0.92 : 1;
        return (
          <g key={i} transform={`rotate(${a}) scale(${s * k})`}>
            <path d={LINE_PETAL} fill="var(--petal-tint)" />
            <path d={LINE_PETAL} />
            <path d={VEINS} opacity={0.55} />
          </g>
        );
      })}
      {Array.from({ length: 9 }, (_, i) => {
        const a = -150 + i * 37;
        const l = r * (0.32 + (i % 3) * 0.06);
        return (
          <g key={`s${i}`} transform={`rotate(${a})`}>
            <path d={`M0 0L0 ${-l}`} opacity={0.8} />
            <circle cy={-l} r={r * 0.028} fill="var(--floral-line)" stroke="none" />
          </g>
        );
      })}
    </g>
  );
}

/**
 * Soft watercolour blots behind the line drawings. `id` must be unique on the page: it names the
 * SVG filter that gives the blots their bleeding edges.
 */
function Wash({ id, blots }: { id: string; blots: [number, number, number, number, 1 | 2 | 3][] }) {
  return (
    <>
      <defs>
        <filter id={id} x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence type="fractalNoise" baseFrequency="0.014" numOctaves="3" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="46" />
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <g filter={`url(#${id})`} style={{ opacity: 'var(--wash-opacity)' }}>
        {blots.map(([cx, cy, rx, ry, c], i) => (
          <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} fill={`var(--wash-${c})`} />
        ))}
      </g>
    </>
  );
}

/** Fine line blossoms over a watercolour wash, with a few splashes. For page corners and quiet backgrounds. */
export function InkBlossom({ id, className, style, wash = true, stem = true }: SvgProps & { id: string; wash?: boolean; stem?: boolean }) {
  return (
    <svg viewBox="0 0 420 420" className={className} style={style} aria-hidden focusable="false">
      {wash && (
        <Wash
          id={`${id}-wash`}
          blots={[
            [220, 170, 150, 110, 1],
            [300, 250, 110, 90, 2],
            [150, 270, 90, 70, 3],
            [250, 110, 80, 60, 2],
          ]}
        />
      )}
      {wash && (
        <g fill="var(--wash-1)" style={{ opacity: 'var(--wash-opacity)' }}>
          {[
            [86, 120, 5],
            [104, 98, 2.5],
            [372, 150, 4],
            [356, 176, 2],
            [120, 360, 3],
            [340, 352, 6],
            [318, 384, 2.5],
            [70, 300, 2],
          ].map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} />
          ))}
        </g>
      )}
      <g className="floral-ink" fill="none" stroke="var(--floral-line)" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round">
        {stem && <path d="M60 410C110 360 150 320 196 250M150 318C126 290 118 262 122 236" />}
        <LineFlower x={232} y={196} r={92} turn={-12} />
        <LineFlower x={128} y={236} r={46} turn={20} />
        <path d="M300 118C312 96 330 86 352 84C342 104 326 116 300 118Z" />
        <path d="M300 118C318 108 334 96 352 84" opacity={0.55} />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Frangipani mark
// ---------------------------------------------------------------------------

/** One overlapping frangipani petal, pinwheeled five times around the centre. */
const FRANGI_PETAL = 'M0 0C9-9 31-27 28-55C25-79-3-82-12-64C-19-49-11-19 0 0Z';

export function Frangipani({ className, style, id }: SvgProps & { id: string }) {
  return (
    <svg viewBox="-88 -88 176 176" className={className} style={style} aria-hidden focusable="false">
      <defs>
        <radialGradient id={id} cx="0" cy="0" r="80" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--frangi-heart)" />
          <stop offset="0.42" stopColor="var(--frangi-mid)" />
          <stop offset="1" stopColor="var(--frangi-edge)" />
        </radialGradient>
      </defs>
      {[0, 72, 144, 216, 288].map((a) => (
        <path key={a} d={FRANGI_PETAL} fill={`url(#${id})`} stroke="var(--frangi-line)" strokeWidth={1.6} transform={`rotate(${a})`} />
      ))}
    </svg>
  );
}

/** A thin rule with a frangipani at its centre. */
export function FloralRule({ id, className }: { id: string; className?: string }) {
  return (
    <div className={cn('flex items-center gap-4 text-line-strong', className)} aria-hidden>
      <span className="h-px flex-1 bg-current" />
      <Frangipani id={id} className="h-6 w-6 shrink-0" />
      <span className="h-px flex-1 bg-current" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Makeup brush bouquet
// ---------------------------------------------------------------------------

/** Where the bow ties the bundle; every piece pivots around it, so heads fan out above and handles below. */
const TIE = -92;

/** One brush, drawn upright from its handle end at (0,0). */
function Brush({ turn, length, head, handle }: { turn: number; length: number; head: 'fan' | 'dome' | 'angled' | 'fine'; handle: string }) {
  const grip = length * 0.66;
  const ferrule = length * 0.12;
  const top = -(grip + ferrule);
  const heads = {
    fan: `M-7 ${top}C-24 ${top - 16}-30 ${top - 36}-24 ${top - 48}C-10 ${top - 56} 10 ${top - 56} 24 ${top - 48}C30 ${top - 36} 24 ${top - 16} 7 ${top}Z`,
    dome: `M-9 ${top}C-17 ${top - 16}-16 ${top - 36} 0 ${top - 46}C16 ${top - 36} 17 ${top - 16} 9 ${top}Z`,
    angled: `M-8 ${top}C-13 ${top - 14}-14 ${top - 28}-10 ${top - 42}C2 ${top - 36} 10 ${top - 26} 12 ${top - 14}C11 ${top - 7} 10 ${top - 3} 8 ${top}Z`,
    fine: `M-4 ${top}C-7 ${top - 12}-5 ${top - 26} 0 ${top - 36}C5 ${top - 26} 7 ${top - 12} 4 ${top}Z`,
  } as const;
  const w = head === 'fine' ? 4 : 6.5;
  return (
    <g transform={`rotate(${turn} 0 ${TIE})`}>
      <path d={`M${-w * 0.6} 0L${-w} ${-grip}L${w} ${-grip}L${w * 0.6} 0Z`} fill={handle} />
      <rect x={-w - 1} y={-grip - ferrule} width={(w + 1) * 2} height={ferrule} rx={2} fill="var(--stamen)" />
      <path d={heads[head]} fill="var(--petal-1)" stroke="var(--floral-line)" strokeWidth={1} />
    </g>
  );
}

/** Makeup brushes, a lipstick and a mascara wand tied with a ribbon bow. */
export function BrushBouquet({ className, style }: SvgProps) {
  return (
    <svg viewBox="-150 -330 300 340" className={className} style={style} aria-hidden focusable="false">
      <Brush turn={-31} length={236} head="fan" handle="var(--petal-6)" />
      <Brush turn={30} length={228} head="dome" handle="var(--brush-handle)" />
      {/* Mascara wand */}
      <g transform={`rotate(-18 0 ${TIE})`}>
        <rect x={-5} y={-196} width={10} height={196} rx={4} fill="var(--petal-3)" />
        <path d="M0-196L0-232" stroke="var(--floral-line)" strokeWidth={1.4} />
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d={`M-6 ${-208 - i * 3}L6 ${-208 - i * 3}`} stroke="var(--floral-line)" strokeWidth={1} />
        ))}
      </g>
      <Brush turn={-6} length={276} head="angled" handle="var(--brush-handle)" />
      <Brush turn={17} length={262} head="fine" handle="var(--petal-6)" />
      {/* Lipstick */}
      <g transform={`rotate(5 0 ${TIE})`}>
        <rect x={-10} y={-176} width={20} height={176} rx={3} fill="var(--petal-4)" />
        <rect x={-11} y={-198} width={22} height={24} rx={2} fill="var(--stamen)" />
        <path d="M-8-198L-8-224C-8-234 8-242 8-242L8-198Z" fill="var(--petal-5)" />
      </g>
      {/* The bow */}
      <g transform={`translate(0 ${TIE})`}>
        <path d="M-2 0C-30-34-82-38-88-10C-92 12-46 20-2 0Z" fill="var(--petal-5)" {...gap} />
        <path d="M2 0C30-34 82-38 88-10C92 12 46 20 2 0Z" fill="var(--petal-5)" {...gap} />
        <path d="M-5 4C-20 32-36 62-48 86L-29 80L-20 96C-12 66-3 34 4 6Z" fill="var(--petal-4)" {...gap} />
        <path d="M5 4C20 32 33 60 43 88L24 82L15 96C11 66 3 34-4 6Z" fill="var(--petal-4)" {...gap} />
        <ellipse rx={14} ry={12} fill="var(--petal-6)" {...gap} />
      </g>
    </svg>
  );
}
