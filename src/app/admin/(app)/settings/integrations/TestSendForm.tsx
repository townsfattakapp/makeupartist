'use client';

import * as React from 'react';
import { testSendAction } from './actions';
import { Button, Field, FormError, Input, Segmented, Textarea, useAction } from '@/components/admin/forms';

export function TestSendForm({ enabled }: { enabled: boolean }) {
  const [to, setTo] = React.useState('');
  const [mode, setMode] = React.useState<'hello_world' | 'text'>('hello_world');
  const [body, setBody] = React.useState('');
  const send = useAction(testSendAction, { success: 'WhatsApp accepted the test message. Check the phone.' });

  if (!enabled) {
    return <p className="text-[13px] text-muted">Available once WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID are set on the server.</p>;
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        send.run({ to, mode, body });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Field label="Send to" name="test-to" error={send.fieldErrors.to} hint="Your own mobile number, with country code if not Indian.">
          <Input name="test-to" value={to} onChange={(e) => setTo(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="98xxx xxxxx" required />
        </Field>
        <Segmented
          value={mode}
          onChange={(v) => setMode(v)}
          options={[
            { value: 'hello_world', label: 'Meta sample template' },
            { value: 'text', label: 'Plain text' },
          ]}
        />
      </div>
      {mode === 'text' && (
        <Field label="Message" name="test-body" hint="Only reaches a number that messaged the studio in the last 24 hours.">
          <Textarea name="test-body" rows={2} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Test message from the studio admin." />
        </Field>
      )}
      <FormError error={send.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" pending={send.pending} disabled={!to.trim()}>
          Send test message
        </Button>
      </div>
    </form>
  );
}
