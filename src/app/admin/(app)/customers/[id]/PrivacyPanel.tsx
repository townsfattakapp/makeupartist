'use client';

import * as React from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { Badge, buttonClass } from '@/components/admin/primitives';
import { Button, Field, FormError, Input, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';
import { WHATSAPP_CONSENT_SOURCES, type Tone, type WhatsappConsent, type WhatsappConsentSource } from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/format';
import { eraseCustomerAction, setPhotoConsentAction, setWhatsappConsentAction } from '../actions';

export interface PrivacyPanelProps {
  id: string;
  whatsappConsent: WhatsappConsent | null;
  whatsappConsentAt: string | null;
  whatsappConsentSource: WhatsappConsentSource | null;
  photoConsent: boolean | null;
  photoConsentAt: string | null;
  terms: { leadId: string; reference: string; version: number; acceptedAt: string }[];
  /** Upcoming bookings that stop an erasure. */
  blockers: { reference: string; eventDate: string }[];
  canEdit: boolean;
  canExport: boolean;
  canErase: boolean;
}

function Row({ label, tone, value, detail, children }: { label: string; tone: Tone; value: string; detail?: string | null; children?: React.ReactNode }) {
  return (
    <div className="py-3 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-2">{label}</p>
        <Badge tone={tone}>{value}</Badge>
      </div>
      {detail && <p className="mt-1 text-[13px] text-muted">{detail}</p>}
      {children && <div className="mt-2 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function PrivacyPanel(p: PrivacyPanelProps) {
  const wa = useAction(setWhatsappConsentAction, { success: 'WhatsApp choice recorded.' });
  const photo = useAction(setPhotoConsentAction, { success: 'Photo choice recorded.' });
  const [erasing, setErasing] = React.useState(false);

  const waState: { tone: Tone; value: string } =
    p.whatsappConsent === 'OPTED_IN'
      ? { tone: 'success', value: 'Agreed' }
      : p.whatsappConsent === 'OPTED_OUT'
        ? { tone: 'danger', value: 'Opted out' }
        : { tone: 'neutral', value: 'Not asked' };
  const photoState: { tone: Tone; value: string } =
    p.photoConsent === true ? { tone: 'success', value: 'Agreed' } : p.photoConsent === false ? { tone: 'warning', value: 'Not allowed' } : { tone: 'neutral', value: 'Not asked' };

  return (
    <div>
      <div className="divide-y divide-line">
        <Row
          label="WhatsApp updates"
          {...waState}
          detail={
            p.whatsappConsent
              ? `${p.whatsappConsentSource ? WHATSAPP_CONSENT_SOURCES[p.whatsappConsentSource] : 'Recorded'}${p.whatsappConsentAt ? `, ${formatDateTime(p.whatsappConsentAt)}` : ''}`
              : 'Automatic messages are not sent until the client agrees.'
          }
        >
          {p.canEdit && p.whatsappConsent !== 'OPTED_IN' && (
            <Button size="sm" pending={wa.pending} onClick={() => wa.run({ id: p.id, consent: 'OPTED_IN' })}>
              Client agreed
            </Button>
          )}
          {p.canEdit && p.whatsappConsent !== 'OPTED_OUT' && (
            <Button size="sm" pending={wa.pending} onClick={() => wa.run({ id: p.id, consent: 'OPTED_OUT' })}>
              Client opted out
            </Button>
          )}
        </Row>

        <Row label="Photos of their look" {...photoState} detail={p.photoConsentAt ? `Recorded ${formatDateTime(p.photoConsentAt)}` : 'Do not share photos without the client’s agreement.'}>
          {p.canEdit && p.photoConsent !== true && (
            <Button size="sm" pending={photo.pending} onClick={() => photo.run({ id: p.id, consent: true })}>
              Client agreed
            </Button>
          )}
          {p.canEdit && p.photoConsent !== false && (
            <Button size="sm" pending={photo.pending} onClick={() => photo.run({ id: p.id, consent: false })}>
              Client said no
            </Button>
          )}
        </Row>

        <div className="py-3">
          <p className="text-sm text-ink-2">Booking policy accepted</p>
          {p.terms.length === 0 ? (
            <p className="mt-1 text-[13px] text-muted">No website request on record. Clients agree to the policy when they send a request online.</p>
          ) : (
            <ul className="mt-1 space-y-1 text-[13px] text-muted">
              {p.terms.map((t) => (
                <li key={t.leadId}>
                  Version {t.version}, {formatDate(t.acceptedAt.slice(0, 10))} ·{' '}
                  <Link href={`/admin/leads/${t.leadId}`} className="text-ink-2 underline-offset-2 hover:underline">
                    {t.reference}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {(p.canExport || p.canErase) && (
        <div className="mt-1 flex flex-wrap gap-2 border-t border-line pt-3">
          {p.canExport && (
            <a href={`/admin/customers/${p.id}/export`} download className={buttonClass('secondary', 'sm')}>
              <Download className="h-3.5 w-3.5" aria-hidden /> Download data
            </a>
          )}
          {p.canErase && (
            <Button size="sm" variant="ghost" className="text-bad" onClick={() => setErasing(true)}>
              Erase personal data…
            </Button>
          )}
        </div>
      )}

      {p.canErase && <EraseDialog open={erasing} onClose={() => setErasing(false)} id={p.id} blockers={p.blockers} />}
    </div>
  );
}

function EraseDialog({ open, onClose, id, blockers }: { open: boolean; onClose: () => void; id: string; blockers: PrivacyPanelProps['blockers'] }) {
  const [confirm, setConfirm] = React.useState('');
  const erase = useAction(eraseCustomerAction, { success: 'Personal data erased.', onSuccess: () => onClose() });
  const blocked = blockers.length > 0;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Erase this customer’s personal data?"
      description="For a client who asks to be forgotten. This cannot be undone."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" pending={erase.pending} disabled={blocked || confirm.trim().toUpperCase() !== 'ERASE'} onClick={() => erase.run({ id, confirm })}>
            Erase personal data
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-ink-2">
        {blocked ? (
          <div className="rounded-lg bg-warn-bg px-3 py-2 text-warn" role="alert">
            Not possible yet: {blockers.map((b) => `${b.reference} on ${formatDate(b.eventDate)}`).join(', ')} {blockers.length === 1 ? 'is' : 'are'} still to come. Complete or cancel{' '}
            {blockers.length === 1 ? 'it' : 'them'} first.
          </div>
        ) : null}
        <div>
          <p className="font-medium text-ink">Removed</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Name, phone, WhatsApp, email, address and beauty profile</li>
            <li>Their enquiries, message contents and phone numbers in messages</li>
            <li>Notes, call logs and stored files such as reference photos</li>
            <li>Their quotations; links already sent stop working</li>
          </ul>
        </div>
        <div>
          <p className="font-medium text-ink">Kept, for the accounts</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Booking and payment amounts, dates, receipt numbers and references</li>
            <li>The audit log of who did what</li>
          </ul>
        </div>
        <Field label="Type ERASE to confirm" name="confirm" error={erase.fieldErrors.confirm}>
          <Input name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" disabled={blocked} />
        </Field>
        <FormError error={erase.error} />
      </div>
    </Dialog>
  );
}
