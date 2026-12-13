'use client';

import * as React from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import { deleteInstagramPostAction, saveInstagramPostAction } from '../actions';
import { Button, Checkbox, Field, FormError, Input, Segmented, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge, EmptyState } from '@/components/admin/primitives';
import { MediaPicker, MediaThumb } from '@/components/admin/MediaPicker';
import { MoveButtons } from '../MoveButtons';

interface Post {
  id: string;
  mediaUrl: string;
  mediaType: 'IMAGE' | 'VIDEO';
  caption: string;
  permalink: string | null;
  isFeatured: boolean;
  consentObtained: boolean;
  displayOrder: number;
}

export function InstagramManager({ posts }: { posts: Post[] }) {
  const [editing, setEditing] = React.useState<Post | 'new' | null>(null);
  const current = editing === 'new' ? null : editing;
  // Stable identity: Dialog re-runs its focus effect when onClose changes.
  const closeDialog = React.useCallback(() => setEditing(null), []);
  const [media, setMedia] = React.useState<string | null>(null);
  const [type, setType] = React.useState<'IMAGE' | 'VIDEO'>('IMAGE');
  const save = useAction(saveInstagramPostAction, { success: 'Post saved.', onSuccess: () => setEditing(null) });
  const shown = posts.filter((p) => p.isFeatured && p.consentObtained).length;

  const open = (p: Post | 'new') => {
    setMedia(p === 'new' ? null : p.mediaUrl);
    setType(p === 'new' ? 'IMAGE' : p.mediaType);
    setEditing(p);
  };

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted">{shown > 8 ? `${shown} posts are switched on; the home page shows the first 8.` : `${shown} of up to 8 shown on the home page.`}</p>
        <Button type="button" variant="primary" onClick={() => open('new')}>
          <Plus className="h-4 w-4" /> Add post
        </Button>
      </div>

      {posts.length === 0 ? (
        <EmptyState title="No posts yet" description="Add a few of your best Instagram posts to show a live, current feel on the home page." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {posts.map((p, i) => (
            <li key={p.id} className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
              <button type="button" className="group block w-full text-left" onClick={() => open(p)}>
                <div className="relative aspect-square bg-surface-2">
                  <MediaThumb url={p.mediaUrl} mimeType={p.mediaType === 'VIDEO' ? 'video/mp4' : 'image/jpeg'} alt={p.caption || 'Instagram post'} />
                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    {p.isFeatured && p.consentObtained ? <Badge tone="success">Shown</Badge> : <Badge>Hidden</Badge>}
                    {!p.consentObtained && <Badge tone="warning">Needs consent</Badge>}
                  </div>
                </div>
                <p className="line-clamp-2 px-3 pt-2 text-[13px] text-ink-2 group-hover:underline">{p.caption || <span className="text-muted">No caption</span>}</p>
              </button>
              <div className="flex h-9 items-center justify-between px-1.5">
                <MoveButtons kind="instagram" id={p.id} first={i === 0} last={i === posts.length - 1} label="post" />
                {p.permalink && (
                  <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Open on Instagram">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={editing !== null}
        onClose={closeDialog}
        title={current ? 'Edit post' : 'Add Instagram post'}
        footer={
          <>
            {current && (
              <ConfirmAction
                label="Delete"
                variant="ghost"
                className="sm:mr-auto"
                title="Remove this post?"
                description="It is removed from the home page. The original on Instagram is not affected."
                confirmLabel="Remove"
                confirmVariant="danger"
                success="Post removed."
                action={() => deleteInstagramPostAction({ id: current.id })}
                onDone={() => setEditing(null)}
              />
            )}
            <Button type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="ig-form" variant="primary" pending={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="ig-form"
          key={current?.id ?? 'new'}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ ...formValues(e.currentTarget), id: current?.id ?? null, mediaUrl: media ?? '', mediaType: type, displayOrder: current?.displayOrder ?? null });
          }}
        >
          <Segmented<'IMAGE' | 'VIDEO'>
            value={type}
            onChange={(t) => {
              setType(t);
              setMedia(null);
            }}
            options={[
              { value: 'IMAGE', label: 'Photo' },
              { value: 'VIDEO', label: 'Reel / video' },
            ]}
          />
          <Field label={type === 'VIDEO' ? 'Video clip (MP4)' : 'Photo'} required error={save.fieldErrors.mediaUrl}>
            <MediaPicker value={media} onChange={setMedia} accept={type === 'VIDEO' ? 'video' : 'image'} aspect="aspect-square" />
          </Field>
          <Field label="Link to the post" name="permalink" error={save.fieldErrors.permalink}>
            <Input name="permalink" type="url" defaultValue={current?.permalink ?? ''} placeholder="https://www.instagram.com/p/…" />
          </Field>
          <Field label="Caption" name="caption" error={save.fieldErrors.caption}>
            <Textarea name="caption" rows={3} maxLength={2200} defaultValue={current?.caption ?? ''} />
          </Field>
          <div className="space-y-3 rounded-xl border border-line bg-surface-2/50 p-3">
            <Checkbox name="consentObtained" label="Everyone pictured has agreed to appear on the website" defaultChecked={current?.consentObtained ?? false} />
            <Checkbox name="isFeatured" label="Show on the home page" description="Only shown when consent is ticked." defaultChecked={current?.isFeatured ?? true} />
          </div>
          <FormError error={save.error} />
        </form>
      </Dialog>
    </>
  );
}
