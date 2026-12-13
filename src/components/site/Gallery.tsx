'use client';

import * as React from 'react';
import Image from 'next/image';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import * as ui from './styles';

export interface GalleryImage {
  src: string;
  alt: string;
}

/**
 * Lead image plus thumbnails; any image opens a full-screen viewer.
 * Viewer: Escape closes, arrow keys move, focus stays inside and returns to the opener.
 */
export function Gallery({ images, priority = false }: { images: GalleryImage[]; priority?: boolean }) {
  const [index, setIndex] = React.useState<number | null>(null);
  const openerRef = React.useRef<HTMLElement | null>(null);
  if (images.length === 0) return null;
  const [lead, ...rest] = images;

  const open = (i: number, e: React.MouseEvent<HTMLElement>) => {
    openerRef.current = e.currentTarget;
    setIndex(i);
  };

  return (
    <div>
      <button
        type="button"
        onClick={(e) => open(0, e)}
        className={`${ui.zoomWrap} group relative block aspect-[4/5] w-full overflow-hidden bg-surface-2`}
        aria-label={`View larger: ${lead.alt}`}
      >
        <Image src={lead.src} alt={lead.alt} fill priority={priority} sizes="(min-width: 1024px) 55vw, 100vw" className={`object-cover ${ui.zoomImg}`} />
        <span className="glass-btn glass-btn-chip absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <Expand className="h-4 w-4" strokeWidth={1.5} aria-hidden />
        </span>
      </button>
      {rest.length > 0 && (
        <ul className="mt-3 grid grid-cols-4 gap-3" aria-label="More photos">
          {rest.map((img, i) => (
            <li key={img.src + i}>
              <button
                type="button"
                onClick={(e) => open(i + 1, e)}
                className={`${ui.zoomWrap} relative block aspect-square w-full overflow-hidden bg-surface-2`}
                aria-label={`View larger: ${img.alt}`}
              >
                <Image src={img.src} alt="" fill sizes="(min-width: 1024px) 12vw, 25vw" className={`object-cover ${ui.zoomImg}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {index !== null && (
        <Lightbox
          images={images}
          index={index}
          onIndex={setIndex}
          onClose={() => {
            setIndex(null);
            openerRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function Lightbox({ images, index, onIndex, onClose }: { images: GalleryImage[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef(onClose);
  const indexRef = React.useRef({ index, onIndex, n: images.length });
  React.useEffect(() => {
    closeRef.current = onClose;
    indexRef.current = { index, onIndex, n: images.length };
  });

  React.useEffect(() => {
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>('[data-close]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      const { index: i, onIndex: set, n } = indexRef.current;
      if (e.key === 'Escape') closeRef.current();
      else if (e.key === 'ArrowRight' && n > 1) set((i + 1) % n);
      else if (e.key === 'ArrowLeft' && n > 1) set((i - 1 + n) % n);
      else if (e.key === 'Tab' && panelRef.current) {
        const items = [...panelRef.current.querySelectorAll<HTMLElement>('button')];
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const img = images[index];
  const many = images.length > 1;
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-[90] flex flex-col bg-[#170b0e]/96 text-[#f3eee8]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex items-center justify-between px-4 py-3 sm:px-6">
        <p className="text-[0.8rem] tracking-[0.14em] text-[#bdb2a6] uppercase" aria-live="polite">
          {many ? `${index + 1} / ${images.length}` : ''}
        </p>
        <button type="button" data-close onClick={onClose} className={`glass-btn glass-btn-band ${ui.glassMotion} flex h-11 w-11 items-center justify-center rounded-full`} aria-label="Close photo viewer">
          <X className="h-5 w-5" strokeWidth={1.5} />
        </button>
      </div>
      <div className="relative flex-1" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <Image key={img.src} src={img.src} alt={img.alt} fill sizes="100vw" className="object-contain p-2 sm:p-8" />
      </div>
      {many && (
        <div className="flex items-center justify-center gap-4 px-4 pt-2 pb-6">
          <button type="button" onClick={() => onIndex((index - 1 + images.length) % images.length)} className={`glass-btn glass-btn-band ${ui.glassMotion} flex h-11 w-11 items-center justify-center rounded-full`} aria-label="Previous photo">
            <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
          </button>
          <p className="max-w-[60vw] truncate text-center text-[0.85rem] text-[#bdb2a6]">{img.alt}</p>
          <button type="button" onClick={() => onIndex((index + 1) % images.length)} className={`glass-btn glass-btn-band ${ui.glassMotion} flex h-11 w-11 items-center justify-center rounded-full`} aria-label="Next photo">
            <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
