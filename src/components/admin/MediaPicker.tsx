'use client';

import * as React from 'react';
import { ArrowLeft, ArrowRight, Check, ImagePlus, Upload, X } from 'lucide-react';
import { listMediaAction, uploadMediaAction } from '@/app/admin/(app)/website/actions';
import { uploadEach } from '@/lib/client/prepare-upload';
import { UPLOAD_LIMIT_LABEL } from '@/lib/uploads';
import { cn } from '@/lib/cn';
import { Button, FormError, Spinner } from './forms';
import { Dialog } from './overlay';
import { useToast } from './toast';

export interface MediaFile {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

type Accept = 'image' | 'video' | 'any';

const isVideo = (urlOrMime: string) => urlOrMime.startsWith('video/') || urlOrMime.endsWith('.mp4');
const isPlaceholder = (url: string | null | undefined) => !!url && url.startsWith('/assets/');

/** Small preview that works for library images, MP4 clips and bundled placeholders. */
export function MediaThumb({ url, mimeType, alt, className }: { url: string; mimeType?: string; alt: string; className?: string }) {
  return isVideo(mimeType ?? url) ? (
    <video src={url} muted playsInline preload="metadata" className={cn('h-full w-full object-cover', className)} aria-label={alt} />
  ) : (
    // Same-origin media route; next/image adds nothing for admin previews.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} loading="lazy" className={cn('h-full w-full object-cover', className)} />
  );
}

function PlaceholderNote() {
  return <p className="mt-1.5 text-[13px] text-warn">Placeholder image from the old site. Replace it with your own work before launch.</p>;
}

/** One image (or clip) chosen from the media library. Renders a hidden input when `name` is set. */
export function MediaPicker({
  value,
  onChange,
  name,
  accept = 'image',
  aspect = 'aspect-[4/5]',
  emptyLabel = 'No image chosen',
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  name?: string;
  accept?: Accept;
  aspect?: string;
  emptyLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const closeLibrary = React.useCallback(() => setOpen(false), []);
  return (
    <div>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
      <div className="flex items-start gap-3">
        <div className={cn('w-28 shrink-0 overflow-hidden rounded-lg border border-line bg-surface-2', aspect)}>
          {value ? (
            <MediaThumb url={value} alt="Selected" />
          ) : (
            <span className="flex h-full w-full items-center justify-center p-2 text-center text-[12px] text-muted">{emptyLabel}</span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Button type="button" size="sm" onClick={() => setOpen(true)}>
            <ImagePlus className="h-3.5 w-3.5" /> {value ? 'Change' : 'Choose'}
          </Button>
          {value && (
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {isPlaceholder(value) && <PlaceholderNote />}
      <LibraryDialog open={open} onClose={closeLibrary} accept={accept} onPick={(urls) => onChange(urls[0] ?? null)} />
    </div>
  );
}

/** An ordered list of images from the media library (galleries). */
export function MediaListPicker({
  values,
  onChange,
  name,
  max = 30,
  accept = 'image',
}: {
  values: string[];
  onChange: (urls: string[]) => void;
  name?: string;
  max?: number;
  accept?: Accept;
}) {
  const [open, setOpen] = React.useState(false);
  const closeLibrary = React.useCallback(() => setOpen(false), []);
  const move = (i: number, d: -1 | 1) => {
    const next = [...values];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div>
      {name && values.map((v) => <input key={v} type="hidden" name={`${name}[]`} value={v} />)}
      {values.length > 0 && (
        <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {values.map((v, i) => (
            <li key={v} className="group relative">
              <div className="aspect-[4/5] overflow-hidden rounded-lg border border-line bg-surface-2">
                <MediaThumb url={v} alt={`Gallery image ${i + 1}`} />
              </div>
              <div className="mt-1 flex items-center justify-between">
                <div className="flex">
                  <button type="button" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier">
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30" disabled={i === values.length - 1} onClick={() => move(i, 1)} aria-label="Move later">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button type="button" className="rounded p-1 text-muted hover:bg-bad-bg hover:text-bad" onClick={() => onChange(values.filter((x) => x !== v))} aria-label="Remove from gallery">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {values.some(isPlaceholder) && <PlaceholderNote />}
      {values.length < max && (
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          <ImagePlus className="h-3.5 w-3.5" /> Add images
        </Button>
      )}
      <LibraryDialog
        open={open}
        onClose={closeLibrary}
        multiple
        accept={accept}
        exclude={values}
        onPick={(urls) => onChange([...values, ...urls].slice(0, max))}
      />
    </div>
  );
}

/** Choose from (or upload to) the public media library. */
export function LibraryDialog({
  open,
  onClose,
  onPick,
  multiple = false,
  accept = 'image',
  exclude = [],
}: {
  open: boolean;
  onClose: () => void;
  onPick: (urls: string[]) => void;
  multiple?: boolean;
  accept?: Accept;
  exclude?: string[];
}) {
  const toast = useToast();
  const [files, setFiles] = React.useState<MediaFile[] | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Selection and errors are cleared on close, so each opening starts fresh.
  const close = React.useCallback(() => {
    setSelected([]);
    setError(null);
    onClose();
  }, [onClose]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listMediaAction({}).then((res) => {
      if (cancelled) return;
      if (res.ok) setFiles(res.data);
      else setError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const visible = (files ?? []).filter((f) => {
    if (exclude.includes(f.url)) return false;
    if (accept === 'image') return f.mimeType.startsWith('image/');
    if (accept === 'video') return f.mimeType.startsWith('video/');
    return true;
  });

  const toggle = (url: string) => {
    if (!multiple) return setSelected([url]);
    setSelected((s) => (s.includes(url) ? s.filter((x) => x !== url) : [...s, url]));
  };

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    setError(null);
    try {
      // Photos are resized in the browser and sent one per request (see lib/uploads.ts).
      const { uploaded, error: failed } = await uploadEach(Array.from(list), uploadMediaAction);
      if (uploaded.length) {
        setFiles((prev) => [...uploaded, ...(prev ?? [])]);
        const urls = uploaded.map((f) => f.url);
        setSelected((s) => (multiple ? [...s, ...urls] : urls.slice(0, 1)));
        toast.success(uploaded.length === 1 ? 'Uploaded.' : `${uploaded.length} files uploaded.`);
      }
      if (failed) {
        setError(failed);
        toast.error(failed);
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const acceptAttr = accept === 'video' ? 'video/mp4' : accept === 'image' ? 'image/jpeg,image/png,image/webp,image/avif' : 'image/jpeg,image/png,image/webp,image/avif,video/mp4';

  return (
    <Dialog
      open={open}
      onClose={close}
      title={multiple ? 'Choose images' : accept === 'video' ? 'Choose a clip' : 'Choose an image'}
      description="Your media library. Everything here can appear on the public website."
      size="lg"
      footer={
        <>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!selected.length}
            onClick={() => {
              onPick(selected);
              close();
            }}
          >
            {multiple && selected.length > 1 ? `Use ${selected.length} images` : 'Use selected'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-5 text-sm text-muted hover:border-ink hover:text-ink">
          {uploading ? <Spinner /> : <Upload className="h-4 w-4" />}
          {uploading ? 'Uploading…' : accept === 'video' ? `Upload an MP4 clip (up to ${UPLOAD_LIMIT_LABEL})` : 'Upload new images'}
          <input ref={inputRef} type="file" multiple={multiple} accept={acceptAttr} className="sr-only" disabled={uploading} onChange={(e) => upload(e.target.files)} />
        </label>
        <FormError error={error} />
        {files === null && !error ? (
          <p className="text-sm text-muted">Loading library…</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted">Nothing in the library yet. Upload your first {accept === 'video' ? 'clip' : 'image'} above.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {visible.map((f) => {
              const on = selected.includes(f.url);
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => toggle(f.url)}
                    aria-pressed={on}
                    title={f.filename}
                    className={cn(
                      'relative block aspect-square w-full overflow-hidden rounded-lg border-2 bg-surface-2',
                      on ? 'border-ink' : 'border-transparent hover:border-line-strong',
                    )}
                  >
                    <MediaThumb url={f.url} mimeType={f.mimeType} alt={f.filename} />
                    {on && (
                      <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-bg">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
