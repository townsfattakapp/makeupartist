'use client';

import * as React from 'react';
import { Button, Checkbox, Field, FormError, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { saveAcademySettingsAction } from '../actions';

export function SettingsForm({
  initial,
  canEdit,
}: {
  initial: { enabled: boolean; acceptingApplications: boolean; intro: string | null; feePolicy: string | null };
  canEdit: boolean;
}) {
  const save = useAction(saveAcademySettingsAction, { success: 'Academy settings saved.' });
  const fe = save.fieldErrors;
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.run(formValues(e.currentTarget));
      }}
    >
      <fieldset disabled={!canEdit} className="space-y-5">
        <Panel title="Website">
          <div className="space-y-4">
            <Checkbox
              name="enabled"
              defaultChecked={initial.enabled}
              label="Show the academy page"
              description="When off, /academy is not found. Applications already received are kept."
            />
            <Checkbox
              name="acceptingApplications"
              defaultChecked={initial.acceptingApplications}
              label="Accept applications"
              description="When off, the page explains that applications are closed instead of showing the form."
            />
            <Field label="Introduction" name="intro" hint="The first lines of the academy page. Keep it to what is true today, and update it when you publish your first course." error={fe.intro}>
              <Textarea name="intro" defaultValue={initial.intro ?? ''} rows={3} maxLength={1500} />
            </Field>
          </div>
        </Panel>
        <Panel title="Fees, payment and refunds" description="Shown on the application form, and applicants confirm they have read it. Leave blank until you have a policy.">
          <Field label="Policy" name="feePolicy" error={fe.feePolicy}>
            <Textarea name="feePolicy" defaultValue={initial.feePolicy ?? ''} rows={8} maxLength={5000} placeholder="For example: when the fee is due, whether it can be paid in parts, and what happens if a student leaves." />
          </Field>
        </Panel>
      </fieldset>
      <FormError error={save.error} />
      {canEdit && (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" pending={save.pending}>
            Save settings
          </Button>
        </div>
      )}
    </form>
  );
}
