'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Copy, ExternalLink, Trash2, Upload } from 'lucide-react';
import { deleteMediaAction, uploadMediaAction } from '../actions';
import { formatDateTime } from '@/lib/format';
import { uploadEach } from '@/lib/client/prepare-upload';
import { UPLOAD_LIMIT_LABEL } from '@/lib/uploads';
import { Button, FormError } from '@/components/admin/forms';
import { ConfirmAction } from '@/components/admin/overlay';
import { Badge, EmptyState } from '@/components/admin/primitives';
import { MediaThumb } from '@/components/admin/MediaPicker';
import { useToast } from '@/components/admin/toast';

interface LibraryFile {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  inUse: boolean;
}

const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function MediaLibrary({ files }: { files: LibraryFile[] }) {
  const toast = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const router = useRouter();
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);

  // Photos are resized in the browser and sent one per request (see lib/uploads.ts).
  const send = async (list: FileList | null) => {
    if (!list?.length || uploading) return;
    setUploading(true);
    setUploadError(null);
    try {
      const { uploaded, error } = await uploadEach(Array.from(list), uploadMediaAction);
      if (uploaded.length) {
        toast.success(uploaded.length === 1 ? 'Uploaded.' : `${uploaded.length} files uploaded.`);
        router.refresh();
      }
      if (error) {
        setUploadError(error);
        toast.error(error);
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(new URL(url, window.location.origin).toString());
      toast.success('Link copied.');
    } catch {
      toast.error('Could not copy. Open the file and copy the address instead.');
    }
  };

  return (
    <>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          send(e.dataTransfer.files);
        }}
        className={`mb-2 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] border border-dashed px-4 py-8 text-center transition-colors ${dragging ? 'border-ink bg-surface-2' : 'border-line-strong bg-surface hover:border-ink'}`}
      >
        <Upload className="h-5 w-5 text-muted" />
        <span className="text-sm font-medium text-ink">{uploading ? 'Uploading…' : 'Upload photos or clips'}</span>
        <span className="text-[13px] text-muted">Drop files here or tap to choose. JPG, PNG, WebP, AVIF or MP4. Photos are resized for the web as they upload; clips up to {UPLOAD_LIMIT_LABEL}.</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif,video/mp4"
          className="sr-only"
          disabled={uploading}
          onChange={(e) => send(e.target.files)}
        />
      </label>
      <div className="mb-5">
        <FormError error={uploadError} />
      </div>

      {files.length === 0 ? (
        <EmptyState title="The library is empty" description="Upload your own photographs to use them on service pages, the portfolio and the home page." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {files.map((f) => (
            <li key={f.id} className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
              <a href={f.url} target="_blank" rel="noopener" className="relative block aspect-square bg-surface-2">
                <MediaThumb url={f.url} mimeType={f.mimeType} alt={f.filename} />
                {f.inUse && (
                  <span className="absolute top-2 left-2">
                    <Badge tone="success">In use</Badge>
                  </span>
                )}
              </a>
              <div className="px-3 pt-2">
                <p className="truncate text-[13px] font-medium text-ink" title={f.filename}>
                  {f.filename}
                </p>
                <p className="truncate text-[12px] text-muted" title={formatDateTime(f.createdAt)}>
                  {[f.width && f.height ? `${f.width}×${f.height}` : null, size(f.sizeBytes)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="flex items-center gap-0.5 px-1.5 py-1">
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => copy(f.url)} aria-label={`Copy link to ${f.filename}`}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <a href={f.url} target="_blank" rel="noopener" className="inline-flex h-7 items-center rounded-lg px-2 text-ink-2 hover:bg-surface-2" aria-label={`Open ${f.filename}`}>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {!f.inUse && (
                  <ConfirmAction
                    label={<Trash2 className="h-3.5 w-3.5" />}
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-7 px-2 text-muted hover:text-bad"
                    title={`Delete ${f.filename}?`}
                    description="The file is removed from the library. Any copied links to it will stop working."
                    confirmLabel="Delete file"
                    confirmVariant="danger"
                    success="File deleted."
                    action={() => deleteMediaAction({ id: f.id })}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
