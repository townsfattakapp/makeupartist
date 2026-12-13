'use client';

import { Button, Field, Input, formValues, useAction } from '@/components/admin/forms';
import { changePasswordAction } from './actions';

export function PasswordForm({ mustReset }: { mustReset: boolean }) {
  const { run, pending, fieldErrors } = useAction(changePasswordAction, {
    success: 'Password updated.',
    onSuccess: () => {
      // Full page load so the layout re-reads the session without the reset flag.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full reload
      if (mustReset) window.location.assign('/admin');
    },
  });
  return (
    <form
      className="grid gap-4 sm:max-w-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const res = await run(formValues(form));
        if (res.ok) form.reset();
      }}
    >
      <Field label="Current password" name="current" error={fieldErrors.current}>
        <Input name="current" type="password" autoComplete="current-password" required invalid={!!fieldErrors.current} />
      </Field>
      <Field label="New password" name="next" error={fieldErrors.next} hint="At least 10 characters, with letters and numbers.">
        <Input name="next" type="password" autoComplete="new-password" required invalid={!!fieldErrors.next} />
      </Field>
      <Field label="Repeat new password" name="confirm" error={fieldErrors.confirm}>
        <Input name="confirm" type="password" autoComplete="new-password" required invalid={!!fieldErrors.confirm} />
      </Field>
      <div>
        <Button type="submit" variant="primary" pending={pending}>
          Update password
        </Button>
      </div>
    </form>
  );
}
