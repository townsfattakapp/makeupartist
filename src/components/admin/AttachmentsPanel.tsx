'use client';

import * as React from 'react';
import { FileText, Upload } from 'lucide-react';
import { uploadAttachmentAction } from '@/app/admin/(app)/common-actions';
import { formatDateTime } from '@/lib/format';
import { prepareUpload, uploadTooLarge } from '@/lib/client/prepare-upload';
import { UPLOAD_LIMIT_LABEL } from '@/lib/uploads';
import { Button, FormError, Input, useAction } from './forms';

export interface AttachmentItem {
  id: string;
  label: string | null;
  filename: string;
  mimeType: string;
  url: string;
  createdAt: string;
}

type Links = { leadId?: string; customerId?: string; bookingId?: string; projectId?: string };

/** Reference photos, contracts and other private files on a record. Staff-only URLs. */
export function AttachmentsPanel({ items, links, canUpload }: { items: AttachmentItem[]; links: Links; canUpload: boolean }) {
  const formRef = React.useRef<HTMLFormElement>(null);
  const [fileName, setFileName] = React.useState('');
  const [preparing, setPreparing] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const { run, pending, error } = useAction(uploadAttachmentAction, {
    success: 'File uploaded.',
    onSuccess: () => {
      formRef.current?.reset();
      setFileName('');
    },
  });

  return (
    <div>
      {items.length === 0 ? (
        <p className="text-sm text-muted">No files yet. Upload reference photos, outfit pictures or signed documents.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {items.map((a) => (
            <li key={a.id}>
              <a
                href={a.url}
                target="_blank"
                rel="noopener"
                className="group block overflow-hidden rounded-lg border border-line bg-surface-2 hover:border-line-strong"
                title={a.label ?? a.filename}
              >
                {a.mimeType.startsWith('image/') && a.mimeType !== 'image/heic' ? (
                  // Private, authenticated URL: next/image cannot optimise it.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.label ?? a.filename} className="aspect-square w-full object-cover" loading="lazy" />
                ) : (
                  <span className="flex aspect-square w-full flex-col items-center justify-center gap-1 p-2 text-center text-[12px] text-muted">
                    <FileText className="h-5 w-5" />
                    <span className="line-clamp-2 break-all">{a.filename}</span>
                  </span>
                )}
              </a>
              <p className="mt-1 truncate text-[12px] text-muted" title={`${a.label ?? a.filename} · ${formatDateTime(a.createdAt)}`}>
                {a.label ?? a.filename}
              </p>
            </li>
          ))}
        </ul>
      )}

      {canUpload && (
        <form
          ref={formRef}
          className="mt-4 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            for (const [k, v] of Object.entries(links)) if (v) fd.set(k, v);
            setLocalError(null);
            const file = fd.get('file');
            if (file instanceof File && file.size > 0) {
              // Photos are resized in the browser first; the request must stay small (lib/uploads.ts).
              setPreparing(true);
              const ready = await prepareUpload(file).finally(() => setPreparing(false));
              const tooLarge = uploadTooLarge(ready);
              if (tooLarge) return setLocalError(tooLarge);
              fd.set('file', ready);
            }
            run(fd);
          }}
        >
          <div className="flex flex-col gap-2">
            <label className="flex h-10 cursor-pointer items-center gap-2 truncate rounded-lg border border-dashed border-line-strong px-3 text-sm text-muted hover:text-ink">
              <Upload className="h-4 w-4 shrink-0" />
              <span className="truncate">{fileName || 'Choose a photo or PDF'}</span>
              <input
                type="file"
                name="file"
                accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
                className="sr-only"
                onChange={(e) => {
                  setFileName(e.target.files?.[0]?.name ?? '');
                  setLocalError(null);
                }}
              />
            </label>
            <div className="flex gap-2">
              <Input name="label" placeholder="Label (optional)" maxLength={120} />
              <Button type="submit" size="md" pending={pending || preparing} disabled={!fileName}>
                Upload
              </Button>
            </div>
          </div>
          <p className="text-[12px] text-muted">JPG, PNG, WebP, HEIC or PDF, up to {UPLOAD_LIMIT_LABEL}. Photos are resized as they upload. Files stay private to the team.</p>
          <FormError error={localError ?? error} />
        </form>
      )}
    </div>
  );
}
