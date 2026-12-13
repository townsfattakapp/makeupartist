'use client';

import * as React from 'react';
import { AlarmClock, Plus, X } from 'lucide-react';
import { addChargeAction, addOvertimeAction, removeChargeAction } from '../actions';
import { CHARGE_KINDS, type ChargeKind } from '@/lib/constants';
import { describeOvertime } from '@/lib/charges';
import { money, roundMoney } from '@/lib/format';
import { earlyStartApplies, earlyStartCharge, minutesOver, overtimeCharge, type StudioPolicies } from '@/lib/policies';
import { cn } from '@/lib/cn';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Segmented, Textarea, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge } from '@/components/admin/primitives';

export interface ChargeLine {
  id: string;
  kind: ChargeKind;
  description: string;
  quantity: number;
  unitPrice: number;
  minutes: number | null;
}

type Mode = 'OVERTIME' | 'EARLY_START' | 'TRAVEL' | 'EXTRA_PERSON' | 'OTHER';

/** Kinds entered on the booking form rather than as on-the-day charges. */
const FORM_KINDS: ChargeKind[] = ['ADDON', 'OTHER'];

/**
 * The price breakdown of a booking with its extra charges (overtime, early start, travel, extra
 * people, date-change fees). Only rendered for people who can see money.
 */
export function ChargesPanel({
  bookingId,
  baseLabel,
  quotedAmount,
  discountAmount,
  items,
  policy,
  startTime,
  endTime,
  artists,
  canCharge,
  isProjectSession,
  cancellationCharge = null,
}: {
  bookingId: string;
  baseLabel: string;
  /** For a project session, null: the price lives on the project. */
  quotedAmount: number | null;
  discountAmount: number;
  items: ChargeLine[];
  policy: StudioPolicies;
  startTime: string | null;
  endTime: string | null;
  artists: number;
  /** bookings.edit and finance.view, and the booking is not cancelled. */
  canCharge: boolean;
  isProjectSession: boolean;
  /** Set when the booking was cancelled with a charge: that charge replaces the booking value. */
  cancellationCharge?: number | null;
}) {
  const [mode, setMode] = React.useState<Mode | null>(null);
  const itemsTotal = roundMoney(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
  const total = roundMoney((quotedAmount ?? 0) + itemsTotal - discountAmount);
  const hasEarly = items.some((i) => i.kind === 'EARLY_START');
  const earlyFee = earlyStartCharge(startTime, policy, artists);
  const showEarly = canCharge && !hasEarly && earlyStartApplies(startTime, policy) && earlyFee !== null;

  return (
    <div>
      {showEarly && (
        <div className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-warn/25 bg-warn-bg px-3.5 py-3 text-sm text-ink">
          <AlarmClock className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <p className="min-w-0 flex-1">
            Starts at {startTime?.slice(0, 5)}, before {policy.earlyStartBefore?.slice(0, 5)}. The policy adds {money(policy.earlyStartFee ?? 0)} per artist
            {artists > 1 ? ` (${money(earlyFee)} for ${artists} artists)` : ''}. It is not on the bill yet.
          </p>
          <Button type="button" size="sm" onClick={() => setMode('EARLY_START')}>
            Add early-start fee
          </Button>
        </div>
      )}

      <dl className="space-y-1.5 text-sm">
        {quotedAmount !== null && (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">{baseLabel}</dt>
            <dd className="tabular">{money(quotedAmount)}</dd>
          </div>
        )}
        {items.map((i) => (
          <div key={i.id} className="group flex items-start justify-between gap-3">
            <dt className="min-w-0 text-ink-2">
              <span className="mr-1.5 inline-block align-middle">
                <Badge tone={FORM_KINDS.includes(i.kind) ? 'neutral' : 'info'}>{CHARGE_KINDS[i.kind] ?? 'Charge'}</Badge>
              </span>
              {withoutKind(i.description, CHARGE_KINDS[i.kind])}
              {i.quantity > 1 ? ` × ${i.quantity}` : ''}
            </dt>
            <dd className="flex shrink-0 items-center gap-1">
              <span className="tabular">{money(i.quantity * i.unitPrice)}</span>
              {canCharge && (
                <ConfirmAction
                  label={<X className="h-3.5 w-3.5" aria-label={`Remove ${i.description}`} />}
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0 text-muted"
                  title={`Remove “${i.description}”?`}
                  description={`${money(i.quantity * i.unitPrice)} comes off the booking value. The timeline and audit log keep a record.`}
                  confirmLabel="Remove charge"
                  confirmVariant="danger"
                  reason={{ label: 'Reason', required: true, placeholder: 'Entered twice' }}
                  success="Charge removed."
                  action={(r) => removeChargeAction({ itemId: i.id, reason: r.reason })}
                />
              )}
            </dd>
          </div>
        ))}
        {items.length === 0 && quotedAmount === null && <p className="text-muted">No extra charges on this session.</p>}
        {discountAmount > 0 && (
          <div className="flex justify-between text-ok">
            <dt>Discount</dt>
            <dd className="tabular">−{money(discountAmount)}</dd>
          </div>
        )}
        <div className="flex justify-between border-t border-line pt-2 font-semibold">
          <dt>{isProjectSession ? 'Charges on this session' : 'Booking value'}</dt>
          <dd className={cn('tabular', cancellationCharge !== null && 'text-muted line-through')}>{money(isProjectSession ? itemsTotal : total)}</dd>
        </div>
        {cancellationCharge !== null && (
          <div className="flex justify-between font-semibold">
            <dt>Cancellation charge</dt>
            <dd className="tabular">{money(cancellationCharge)}</dd>
          </div>
        )}
      </dl>
      {cancellationCharge !== null && <p className="mt-2 text-[13px] text-muted">The booking was cancelled, so the cancellation charge replaces the booking value.</p>}
      {isProjectSession && <p className="mt-2 text-[13px] text-muted">Session charges are added to the project total and collected there.</p>}

      {canCharge && (
        <div className="mt-4">
          <Button type="button" size="sm" onClick={() => setMode('OVERTIME')}>
            <Plus className="h-3.5 w-3.5" /> Add charge
          </Button>
        </div>
      )}

      {mode && (
        <ChargeDialog
          key={mode}
          initialMode={mode}
          onClose={() => setMode(null)}
          bookingId={bookingId}
          policy={policy}
          startTime={startTime}
          endTime={endTime}
          artists={artists}
          hasEarly={hasEarly}
        />
      )}
    </div>
  );
}

/** "Overtime 40 min" under an "Overtime" badge reads as "40 min": the badge already names the kind. */
function withoutKind(description: string, label: string | undefined): string {
  if (!label || !description.toLowerCase().startsWith(label.toLowerCase())) return description;
  const rest = description.slice(label.length).replace(/^[\s:·,–-]+/, '');
  return rest || description;
}

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'OVERTIME', label: 'Overtime' },
  { value: 'EARLY_START', label: 'Early start' },
  { value: 'TRAVEL', label: 'Travel' },
  { value: 'EXTRA_PERSON', label: 'Extra person' },
  { value: 'OTHER', label: 'Other' },
];

const PLACEHOLDER: Record<Exclude<Mode, 'OVERTIME'>, string> = {
  EARLY_START: 'Early-morning start',
  TRAVEL: 'Cab to Lonavala and back',
  EXTRA_PERSON: 'Makeup for the bride’s sister',
  OTHER: 'Extra hair accessories',
};

function ChargeDialog({
  initialMode,
  onClose,
  bookingId,
  policy,
  startTime,
  endTime,
  artists: assigned,
  hasEarly,
}: {
  initialMode: Mode;
  onClose: () => void;
  bookingId: string;
  policy: StudioPolicies;
  startTime: string | null;
  endTime: string | null;
  artists: number;
  hasEarly: boolean;
}) {
  const [mode, setMode] = React.useState<Mode>(initialMode);
  const modes = MODE_OPTIONS.filter((o) => o.value !== 'EARLY_START' || !hasEarly);

  return (
    <Dialog open onClose={onClose} title="Add a charge" description="Charges are added to the booking value and the client is sent a WhatsApp update if they agreed to messages." size="md">
      <div className="space-y-4">
        <div className="overflow-x-auto">
          <Segmented value={mode} onChange={setMode} options={modes} />
        </div>
        {mode === 'OVERTIME' ? (
          <OvertimeForm bookingId={bookingId} policy={policy} endTime={endTime} assigned={assigned} onDone={onClose} />
        ) : (
          <SimpleChargeForm key={mode} kind={mode} bookingId={bookingId} policy={policy} startTime={startTime} assigned={assigned} onDone={onClose} />
        )}
      </div>
    </Dialog>
  );
}

function OvertimeForm({ bookingId, policy, endTime, assigned, onDone }: { bookingId: string; policy: StudioPolicies; endTime: string | null; assigned: number; onDone: () => void }) {
  const bookedEnd = endTime?.slice(0, 5) ?? null;
  const [by, setBy] = React.useState<'finish' | 'minutes'>(bookedEnd ? 'finish' : 'minutes');
  const [actualEnd, setActualEnd] = React.useState('');
  const [extra, setExtra] = React.useState('');
  const [artists, setArtists] = React.useState(String(Math.max(1, assigned)));
  const [override, setOverride] = React.useState(false);
  const [amount, setAmount] = React.useState('');
  const [note, setNote] = React.useState('');
  const run = useAction(addOvertimeAction, { success: (d) => `Overtime of ${money(d.amount)} added.`, onSuccess: onDone });

  const people = Math.max(1, Math.round(Number(artists) || 1));
  const minutes = by === 'finish' ? (bookedEnd && actualEnd ? minutesOver(bookedEnd, actualEnd) : 0) : Math.max(0, Math.round(Number(extra) || 0));
  const calc = minutes > 0 ? overtimeCharge(minutes, policy, people) : null;
  const noRate = policy.overtimeRate === null;
  const typed = amount.trim() === '' ? null : Number(amount);
  const useTyped = noRate || override;
  const charge = useTyped ? (typed !== null && Number.isFinite(typed) ? roundMoney(typed) : null) : calc?.amount ?? null;
  const differs = !noRate && override && calc !== null && charge !== null && charge !== calc.amount;
  const valid = minutes > 0 && minutes <= 24 * 60 && charge !== null && charge > 0 && (!differs || note.trim() !== '');

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        run.run({
          bookingId,
          actualEnd: by === 'finish' ? actualEnd : null,
          extraMinutes: by === 'minutes' ? minutes : null,
          artists: people,
          amount: useTyped ? charge : null,
          note: note.trim() || null,
        });
      }}
    >
      {bookedEnd ? (
        <Segmented
          value={by}
          onChange={setBy}
          options={[
            { value: 'finish', label: 'Actual finish time' },
            { value: 'minutes', label: 'Extra minutes' },
          ]}
        />
      ) : (
        <p className="text-[13px] text-muted">This booking has no finish time, so enter the extra minutes.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {by === 'finish' ? (
          <>
            <Field label="Booked finish" name="ot-booked">
              <Input name="ot-booked" value={bookedEnd ?? ''} readOnly disabled />
            </Field>
            <Field label="Actual finish" name="ot-actual" required error={run.fieldErrors.actualEnd}>
              <Input name="ot-actual" type="time" value={actualEnd} onChange={(e) => setActualEnd(e.target.value)} required />
            </Field>
          </>
        ) : (
          <Field label="Extra minutes" name="ot-minutes" required error={run.fieldErrors.extraMinutes} className="sm:col-span-2">
            <Input name="ot-minutes" type="number" min={1} max={1440} inputMode="numeric" value={extra} onChange={(e) => setExtra(e.target.value)} required />
          </Field>
        )}
        <Field label="Artists who stayed" name="ot-artists" error={run.fieldErrors.artists}>
          <Input name="ot-artists" type="number" min={1} max={50} inputMode="numeric" value={artists} onChange={(e) => setArtists(e.target.value)} />
        </Field>
      </div>

      <div className={cn('rounded-xl border p-3.5 text-sm', minutes > 0 ? 'border-line bg-surface-2/60' : 'border-dashed border-line text-muted')}>
        {minutes > 0 ? (
          <>
            <p className="text-ink">{describeOvertime(minutes, calc, policy)}</p>
            {calc && <p className="mt-1 text-[13px] text-muted">Policy: {money(policy.overtimeRate ?? 0)} per hour per artist, in {policy.overtimeIncrementMinutes}-minute blocks after {policy.overtimeGraceMinutes} minutes’ grace.</p>}
          </>
        ) : by === 'finish' && actualEnd ? (
          'The actual finish is not after the booked finish, so there is no overtime.'
        ) : (
          'Enter when the work finished to see the charge.'
        )}
      </div>

      {!noRate && minutes > 0 && (
        <Checkbox
          label="Charge a different amount"
          description="For example a discount agreed on the day. A note is required."
          checked={override}
          onChange={(e) => {
            setOverride(e.target.checked);
            if (e.target.checked && amount === '' && calc) setAmount(String(calc.amount));
          }}
        />
      )}
      {useTyped && minutes > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={noRate ? 'Amount agreed' : 'Amount to charge'} name="ot-amount" required error={run.fieldErrors.amount}>
            <MoneyInput name="ot-amount" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </Field>
          <Field label="Note" name="ot-note" required={differs} error={run.fieldErrors.note}>
            <Input name="ot-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={noRate ? 'Agreed with the family' : 'Gave 30 minutes free'} />
          </Field>
        </div>
      )}

      <FormError error={run.error} />
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={run.pending} disabled={!valid}>
          Add {charge ? money(charge) : 'overtime'}
        </Button>
      </div>
    </form>
  );
}

function SimpleChargeForm({
  kind,
  bookingId,
  policy,
  startTime,
  assigned,
  onDone,
}: {
  kind: Exclude<Mode, 'OVERTIME'>;
  bookingId: string;
  policy: StudioPolicies;
  startTime: string | null;
  assigned: number;
  onDone: () => void;
}) {
  const early = kind === 'EARLY_START';
  const earlyApplies = earlyStartApplies(startTime, policy);
  const [description, setDescription] = React.useState(early ? `Early-morning start${startTime ? ` (${startTime.slice(0, 5)})` : ''}` : '');
  const [quantity, setQuantity] = React.useState(early ? String(Math.max(1, assigned)) : '1');
  const [unitPrice, setUnitPrice] = React.useState(early && policy.earlyStartFee !== null ? String(policy.earlyStartFee) : '');
  const [note, setNote] = React.useState('');
  const run = useAction(addChargeAction, { success: (d) => `${CHARGE_KINDS[kind]} of ${money(d.amount)} added.`, onSuccess: onDone });

  const qty = Math.round(Number(quantity) || 0);
  const price = Number(unitPrice);
  const amount = qty > 0 && Number.isFinite(price) ? roundMoney(qty * price) : 0;
  const suggested = early ? earlyStartCharge(startTime, policy, qty || 1) : null;
  const differs = suggested !== null && amount !== suggested;
  const valid = description.trim() !== '' && qty >= 1 && qty <= 100 && price > 0 && (!differs || note.trim() !== '');

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        run.run({ bookingId, kind, description, quantity: qty, unitPrice: price, note: note.trim() || null });
      }}
    >
      {early && (
        <p className="rounded-xl border border-line bg-surface-2/60 p-3.5 text-sm text-ink">
          {earlyApplies && suggested !== null
            ? `Starts at ${startTime?.slice(0, 5)}, before ${policy.earlyStartBefore?.slice(0, 5)}: the policy charges ${money(policy.earlyStartFee ?? 0)} per artist, ${money(suggested)} for ${qty || 1}.`
            : policy.earlyStartFee === null
              ? 'No early-start fee is set in the policies, so enter the amount agreed.'
              : `This booking starts after ${policy.earlyStartBefore?.slice(0, 5)}, so the policy fee does not apply. Enter an amount only if one was agreed.`}
        </p>
      )}
      <Field label="Description" name="ch-desc" required error={run.fieldErrors.description}>
        <Input name="ch-desc" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={PLACEHOLDER[kind]} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={early ? 'Artists' : kind === 'EXTRA_PERSON' ? 'People' : 'Quantity'} name="ch-qty" error={run.fieldErrors.quantity}>
          <Input name="ch-qty" type="number" min={1} max={100} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field label={qty > 1 ? 'Amount each' : 'Amount'} name="ch-price" required error={run.fieldErrors.unitPrice}>
          <MoneyInput name="ch-price" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
        </Field>
      </div>
      <Field
        label="Note"
        name="ch-note"
        required={differs}
        error={run.fieldErrors.note}
        hint={differs ? `Differs from the policy amount of ${money(suggested ?? 0)}: explain why.` : 'Optional. Shown in the timeline.'}
      >
        <Textarea name="ch-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <FormError error={run.error} />
      <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
        <span className="tabular text-sm text-ink-2">{amount > 0 ? `Total ${money(amount)}` : ''}</span>
        <div className="flex gap-2">
          <Button type="button" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={run.pending} disabled={!valid}>
            Add charge
          </Button>
        </div>
      </div>
    </form>
  );
}
