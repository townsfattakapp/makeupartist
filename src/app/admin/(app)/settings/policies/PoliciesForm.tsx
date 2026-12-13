'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { savePoliciesAction } from './actions';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { normaliseTiers, validateTiers, type CancellationTier, type StudioPolicies } from '@/lib/policies';
import { cancellationRows } from '@/components/site/policy-text';

export interface PolicyValues {
  legalName: string | null;
  grievanceContact: string | null;
  overtimeRate: number | null;
  overtimeIncrementMinutes: number;
  overtimeGraceMinutes: number;
  earlyStartBefore: string | null;
  earlyStartFee: number | null;
  advancePercent: number;
  advanceRefundable: boolean;
  cancellationTiers: CancellationTier[];
  rescheduleFreeUntilDays: number | null;
  rescheduleFee: number | null;
  rescheduleMaxCount: number | null;
  rescheduleWindowMonths: number | null;
  balanceDueDaysBefore: number | null;
  quoteValidityDays: number | null;
  holdDays: number | null;
  travelPolicy: string | null;
  trialPolicy: string | null;
  policyNotes: string | null;
}

type Row = { key: number; minDays: string; chargePercent: string };
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function PoliciesForm({ initial }: { initial: PolicyValues }) {
  const { run, pending, error, fieldErrors } = useAction(savePoliciesAction, {
    success: (d) => (!d.changed ? 'No changes to save.' : d.versionChanged ? `Policies saved as version ${d.version}.` : 'Policies saved.'),
  });
  const nextKey = React.useRef(initial.cancellationTiers.length + 1);
  const [rows, setRows] = React.useState<Row[]>(() =>
    initial.cancellationTiers.map((t, i) => ({ key: i + 1, minDays: String(t.minDays), chargePercent: String(t.chargePercent) })),
  );
  const [refundable, setRefundable] = React.useState(initial.advanceRefundable);
  const [advance, setAdvance] = React.useState(String(initial.advancePercent));

  const parsed: CancellationTier[] = rows
    .filter((r) => r.minDays.trim() !== '' && r.chargePercent.trim() !== '')
    .map((r) => ({ minDays: Number(r.minDays), chargePercent: Number(r.chargePercent) }));
  const incomplete = rows.some((r) => r.minDays.trim() === '' || r.chargePercent.trim() === '');
  const problem = incomplete ? 'Fill in both numbers on every row, or remove the row.' : validateTiers(parsed);
  const preview = problem ? [] : normaliseTiers(parsed);
  const keepsAdvance = !refundable && Number(advance) > 0;

  const addRow = () => {
    const key = nextKey.current++;
    setRows((r) => [...r, { key, minDays: r.length === 0 ? '0' : '', chargePercent: '' }]);
  };
  const update = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        values.cancellationTiers = JSON.stringify(parsed);
        run(values);
      }}
    >
      <Panel title="Your business" description="Shown on the terms, privacy notice and policy pages.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Registered business name" name="legalName" error={fieldErrors.legalName} hint="The name on your registration or GST certificate, if it differs from the studio name.">
            <Input name="legalName" defaultValue={initial.legalName ?? ''} maxLength={200} invalid={!!fieldErrors.legalName} />
          </Field>
          <Field
            label="Privacy and grievance contact"
            name="grievanceContact"
            error={fieldErrors.grievanceContact}
            hint="Who clients contact about their personal data or a complaint, e.g. a name and email. Leave blank to use the studio email and phone."
          >
            <Input name="grievanceContact" defaultValue={initial.grievanceContact ?? ''} maxLength={300} invalid={!!fieldErrors.grievanceContact} />
          </Field>
        </div>
      </Panel>

      <Panel title="Extra time" description="Each service and package includes a set amount of artist time. This is what you charge when the artist stays longer.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Overtime rate (per artist, per hour)" name="overtimeRate" error={fieldErrors.overtimeRate} hint="Blank: agreed in the quotation.">
            <MoneyInput name="overtimeRate" defaultValue={str(initial.overtimeRate)} placeholder="e.g. 2000" invalid={!!fieldErrors.overtimeRate} />
          </Field>
          <Field label="Charged in blocks of" name="overtimeIncrementMinutes" error={fieldErrors.overtimeIncrementMinutes} hint="Part of a block counts as a full block.">
            <Select
              name="overtimeIncrementMinutes"
              defaultValue={String(initial.overtimeIncrementMinutes)}
              options={[
                { value: '15', label: '15 minutes' },
                { value: '30', label: '30 minutes' },
                { value: '60', label: '1 hour' },
              ]}
            />
          </Field>
          <Field label="Grace period (minutes)" name="overtimeGraceMinutes" required error={fieldErrors.overtimeGraceMinutes} hint="Up to this much extra time is not charged. Beyond it, all extra time is.">
            <Input name="overtimeGraceMinutes" type="number" inputMode="numeric" min={0} max={120} step={5} defaultValue={initial.overtimeGraceMinutes} invalid={!!fieldErrors.overtimeGraceMinutes} />
          </Field>
        </div>
        <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
          <Field label="Early-morning start before" name="earlyStartBefore" error={fieldErrors.earlyStartBefore} hint="Start times before this carry the early-morning charge.">
            <Input name="earlyStartBefore" type="time" step={900} defaultValue={initial.earlyStartBefore ?? ''} invalid={!!fieldErrors.earlyStartBefore} />
          </Field>
          <Field label="Early-morning charge (per artist)" name="earlyStartFee" error={fieldErrors.earlyStartFee} hint="Blank with a time set: agreed in the quotation.">
            <MoneyInput name="earlyStartFee" defaultValue={str(initial.earlyStartFee)} placeholder="e.g. 1500" invalid={!!fieldErrors.earlyStartFee} />
          </Field>
        </div>
      </Panel>

      <Panel title="Advance and balance">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Advance to confirm (%)" name="advancePercent" required error={fieldErrors.advancePercent} hint="Share of the booking value that confirms the date. Use 0 if you do not take an advance.">
            <Input name="advancePercent" type="number" inputMode="numeric" min={0} max={100} value={advance} onChange={(e) => setAdvance(e.target.value)} invalid={!!fieldErrors.advancePercent} />
          </Field>
          <Field label="Balance due (days before the event)" name="balanceDueDaysBefore" error={fieldErrors.balanceDueDaysBefore} hint="0 means on the day, before work starts. Blank: as set out in the quotation.">
            <Input name="balanceDueDaysBefore" type="number" inputMode="numeric" min={0} max={90} defaultValue={str(initial.balanceDueDaysBefore)} placeholder="e.g. 2" invalid={!!fieldErrors.balanceDueDaysBefore} />
          </Field>
          <Field label="Quotation valid for (days)" name="quoteValidityDays" error={fieldErrors.quoteValidityDays} hint="How long a quoted price stands. Blank: no limit stated.">
            <Input name="quoteValidityDays" type="number" inputMode="numeric" min={1} max={365} defaultValue={str(initial.quoteValidityDays)} placeholder="e.g. 7" invalid={!!fieldErrors.quoteValidityDays} />
          </Field>
          <Field label="Pencil a date in for (days)" name="holdDays" error={fieldErrors.holdDays} hint="How long a date stays pencilled in while you wait for the advance. Blank: no limit stated.">
            <Input name="holdDays" type="number" inputMode="numeric" min={1} max={60} defaultValue={str(initial.holdDays)} placeholder="e.g. 3" invalid={!!fieldErrors.holdDays} />
          </Field>
          <Checkbox
            name="advanceRefundable"
            checked={refundable}
            onChange={(e) => setRefundable(e.target.checked)}
            label="The advance is refundable"
            description="Leave unticked if the advance is kept when a client cancels. It always counts towards the booking value."
            className="sm:col-span-2"
          />
        </div>
      </Panel>

      <Panel
        title="Cancellation by the client"
        description="How much of the booking value you keep, depending on how early the client cancels. If you cancel, everything the client paid is refunded; a no-show is charged in full."
      >
        <div data-field="cancellationTiers">
          {rows.length === 0 ? (
            <p className="text-[13px] text-muted">
              No schedule set. {keepsAdvance ? 'The advance is kept; anything else is decided per booking.' : 'What is kept is decided per booking.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink-2">
                  <span>Cancelled</span>
                  <Input
                    aria-label="Days before the event"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={730}
                    value={r.minDays}
                    onChange={(e) => update(r.key, { minDays: e.target.value })}
                    className="w-20"
                  />
                  <span>or more days before → keep</span>
                  <Input
                    aria-label="Percentage of the booking value kept"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    value={r.chargePercent}
                    onChange={(e) => update(r.key, { chargePercent: e.target.value })}
                    className="w-20"
                  />
                  <span>% of the booking value</span>
                  <button
                    type="button"
                    onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                    className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-bad"
                    aria-label="Remove this row"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button type="button" size="sm" className="mt-3" onClick={addRow} disabled={rows.length >= 8}>
            <Plus className="h-3.5 w-3.5" /> {rows.length === 0 ? 'Add a cancellation schedule' : 'Add a row'}
          </Button>
          {(fieldErrors.cancellationTiers || (rows.length > 0 && problem)) && (
            <p className="mt-2 text-[13px] text-bad" role="alert">
              {fieldErrors.cancellationTiers ?? problem}
            </p>
          )}
          {preview.length > 0 && (
            <div className="mt-4 rounded-lg bg-surface-2 px-4 py-3">
              <p className="text-[13px] font-medium text-ink">What clients will read</p>
              {/* The same wording as the table on the public policy page. */}
              <dl className="mt-2 divide-y divide-line text-[13px]">
                <div className="hidden pb-1.5 text-muted sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:gap-4">
                  <dt>When you cancel</dt>
                  <dd>What we keep</dd>
                </div>
                {cancellationRows({ cancellationTiers: preview, advanceRefundable: refundable, advancePercent: Number(advance) || 0 } as StudioPolicies).map((r) => (
                  <div key={r.when} className="grid gap-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:gap-4">
                    <dt className="font-medium text-ink">{r.when}</dt>
                    <dd className="text-ink-2">{r.keep}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Date changes" description="When a client asks to move a confirmed booking to a new date. Payments move with the booking.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date-change fee" name="rescheduleFee" error={fieldErrors.rescheduleFee} hint="Blank: agreed in the quotation. 0: no charge.">
            <MoneyInput name="rescheduleFee" defaultValue={str(initial.rescheduleFee)} placeholder="e.g. 2500" invalid={!!fieldErrors.rescheduleFee} />
          </Field>
          <Field label="Free if asked at least (days before)" name="rescheduleFreeUntilDays" error={fieldErrors.rescheduleFreeUntilDays} hint="Blank: the fee always applies.">
            <Input name="rescheduleFreeUntilDays" type="number" inputMode="numeric" min={0} max={730} defaultValue={str(initial.rescheduleFreeUntilDays)} placeholder="e.g. 30" invalid={!!fieldErrors.rescheduleFreeUntilDays} />
          </Field>
          <Field label="Date changes allowed per booking" name="rescheduleMaxCount" error={fieldErrors.rescheduleMaxCount} hint="Blank: no limit stated. 0: bookings cannot be moved.">
            <Input name="rescheduleMaxCount" type="number" inputMode="numeric" min={0} max={10} defaultValue={str(initial.rescheduleMaxCount)} placeholder="e.g. 1" invalid={!!fieldErrors.rescheduleMaxCount} />
          </Field>
          <Field label="New date within (months)" name="rescheduleWindowMonths" error={fieldErrors.rescheduleWindowMonths} hint="Of the original date. Blank: no limit stated.">
            <Input name="rescheduleWindowMonths" type="number" inputMode="numeric" min={1} max={36} defaultValue={str(initial.rescheduleWindowMonths)} placeholder="e.g. 6" invalid={!!fieldErrors.rescheduleWindowMonths} />
          </Field>
        </div>
      </Panel>

      <Panel title="In your own words" description="Shown as written on the policy page. Leave blank to use the standard wording.">
        <div className="grid gap-4">
          <Field label="Travel" name="travelPolicy" error={fieldErrors.travelPolicy} hint="e.g. which areas are included, and how outstation travel and stay are charged.">
            <Textarea name="travelPolicy" rows={3} maxLength={2000} defaultValue={initial.travelPolicy ?? ''} />
          </Field>
          <Field label="Trials" name="trialPolicy" error={fieldErrors.trialPolicy} hint="e.g. whether trials are charged and whether that is adjusted against the booking.">
            <Textarea name="trialPolicy" rows={3} maxLength={2000} defaultValue={initial.trialPolicy ?? ''} />
          </Field>
          <Field label="Additional terms" name="policyNotes" error={fieldErrors.policyNotes} hint="Anything else clients should know before booking.">
            <Textarea name="policyNotes" rows={4} maxLength={4000} defaultValue={initial.policyNotes ?? ''} />
          </Field>
        </div>
      </Panel>

      <FormError error={error} />
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur lg:bottom-4">
        <p className="hidden text-[13px] text-muted sm:block">Applies to new requests and bookings straight away.</p>
        <Button type="submit" variant="primary" pending={pending} disabled={rows.length > 0 && !!problem} className="w-full sm:w-auto">
          Save policies
        </Button>
      </div>
    </form>
  );
}
