'use client';

import * as React from 'react';
import { Check, Copy, Pencil, Plus } from 'lucide-react';
import { saveTemplateAction } from './actions';
import { Button, Checkbox, Field, FormError, Input, Select, Textarea, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';
import { toMetaTemplate } from '@/lib/whatsapp';

export interface TemplateValue {
  id: string;
  key: string;
  name: string;
  channel: 'WHATSAPP' | 'SMS' | 'EMAIL';
  subject: string | null;
  body: string;
  isActive: boolean;
  waTemplateName: string | null;
  waLanguage: string;
}

const CHANNELS = [
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'SMS', label: 'SMS' },
  { value: 'EMAIL', label: 'Email' },
];

/** Same substitution the server uses: missing values show as [variable name]. */
function render(body: string, vars: Record<string, string>) {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k: string) => vars[k] || `[${k.replace(/_/g, ' ')}]`);
}

const slugKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);

export function TemplateEditor({ template, variables, sample }: { template?: TemplateValue; variables: string[]; sample: Record<string, string> }) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(template?.name ?? '');
  const [key, setKey] = React.useState(template?.key ?? '');
  const [keyTouched, setKeyTouched] = React.useState(!!template);
  const [channel, setChannel] = React.useState<TemplateValue['channel']>(template?.channel ?? 'WHATSAPP');
  const [subject, setSubject] = React.useState(template?.subject ?? '');
  const [body, setBody] = React.useState(template?.body ?? '');
  const [active, setActive] = React.useState(template?.isActive ?? true);
  const [waName, setWaName] = React.useState(template?.waTemplateName ?? '');
  const [waLanguage, setWaLanguage] = React.useState(template?.waLanguage ?? 'en');
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);
  const save = useAction(saveTemplateAction, { success: 'Template saved.', onSuccess: () => setOpen(false) });
  const fe = save.fieldErrors;

  const insert = (v: string) => {
    const el = bodyRef.current;
    const token = `{{${v}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <>
      {template ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </Button>
      ) : (
        <Button type="button" variant="primary" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> New template
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={template ? `Edit “${template.name}”` : 'New template'}
        size="lg"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              pending={save.pending}
              disabled={!name.trim() || !body.trim() || !key}
              onClick={() =>
                save.run({
                  id: template?.id ?? null,
                  key,
                  name,
                  channel,
                  subject,
                  body,
                  isActive: active,
                  waTemplateName: channel === 'WHATSAPP' && waName.trim() ? waName.trim() : null,
                  waLanguage: waLanguage.trim() || 'en',
                })
              }
            >
              Save template
            </Button>
          </>
        }
      >
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <Field label="Name" name="tpl-name" required error={fe.name}>
              <Input
                name="tpl-name"
                value={name}
                maxLength={120}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!keyTouched) setKey(slugKey(e.target.value));
                }}
                placeholder="Trial reminder"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Key" name="tpl-key" error={fe.key} hint={template ? 'Fixed once created.' : 'Used internally.'}>
                <Input
                  name="tpl-key"
                  value={key}
                  disabled={!!template}
                  onChange={(e) => {
                    setKeyTouched(true);
                    setKey(slugKey(e.target.value));
                  }}
                  className="font-mono text-[13px]"
                />
              </Field>
              <Field label="Channel" name="tpl-channel" hint={channel !== 'WHATSAPP' ? 'Saved for later. Not connected yet.' : undefined}>
                <Select name="tpl-channel" value={channel} onChange={(e) => setChannel(e.target.value as TemplateValue['channel'])} options={CHANNELS} />
              </Field>
            </div>
            {channel === 'EMAIL' && (
              <Field label="Subject" name="tpl-subject" error={fe.subject}>
                <Input name="tpl-subject" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
              </Field>
            )}
            <Field label="Message" name="tpl-body" required error={fe.body}>
              <Textarea ref={bodyRef} name="tpl-body" rows={9} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <div>
              <p className="mb-1.5 text-[13px] text-muted">Insert a detail from the client record</p>
              <div className="flex flex-wrap gap-1.5">
                {variables.map((v) => (
                  <button key={v} type="button" onClick={() => insert(v)} className="rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[12px] text-ink-2 hover:border-line-strong hover:text-ink">
                    {v}
                  </button>
                ))}
              </div>
            </div>
            {channel === 'WHATSAPP' && (
              <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
                <Field
                  label="Meta template name"
                  name="tpl-wa-name"
                  error={fe.waTemplateName}
                  hint="Only after Meta approves it. Lets the API send this outside the 24-hour window."
                >
                  <Input
                    name="tpl-wa-name"
                    value={waName}
                    maxLength={512}
                    onChange={(e) => setWaName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))}
                    placeholder="booking_confirmed"
                    className="font-mono text-[13px]"
                  />
                </Field>
                <Field label="Language" name="tpl-wa-lang" error={fe.waLanguage} hint="As approved, e.g. en, en_US">
                  <Input name="tpl-wa-lang" value={waLanguage} maxLength={6} onChange={(e) => setWaLanguage(e.target.value.trim())} className="font-mono text-[13px]" />
                </Field>
              </div>
            )}
            <Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} label="Active" description="Inactive templates are hidden from the WhatsApp composer." />
            <FormError error={save.error} />
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-ink-2">Preview</p>
            <div className="rounded-2xl bg-[#e9e2d6] p-4 dark:bg-surface-3">
              <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[#f3ecdf] px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-[#1f1a17] shadow-sm dark:bg-surface dark:text-ink">
                {channel === 'EMAIL' && subject && <p className="mb-1 font-semibold">{render(subject, sample)}</p>}
                {body.trim() ? render(body, sample) : <span className="text-muted">Your message will appear here.</span>}
              </div>
            </div>
            <p className="mt-2 text-[13px] text-muted">Example details are shown in place of the client’s. Anything in [brackets] has no value on a record and must be edited before sending.</p>
            {channel === 'WHATSAPP' && body.trim() && <MetaCopy body={body} />}
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** The body in Meta's {{1}}, {{2}} format, with the order the studio's details fill it. */
function MetaCopy({ body }: { body: string }) {
  const meta = toMetaTemplate(body);
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="mt-5 rounded-lg border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-2">Copy for Meta</p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(meta.text);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy text'}
        </Button>
      </div>
      <p className="mt-2 rounded-md bg-surface-2 px-2.5 py-2 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-ink-2">{meta.text}</p>
      {meta.order.length > 0 && (
        <ol className="mt-2 space-y-0.5 text-[12px] text-muted">
          {meta.order.map((v, i) => (
            <li key={v}>
              <span className="font-mono">{`{{${i + 1}}}`}</span> = {v.replace(/_/g, ' ')}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-2 text-[12px] text-muted">
        In WhatsApp Manager, create a Utility template with this body and add an example for each number. Once approved, enter its name and language above.
      </p>
    </div>
  );
}
