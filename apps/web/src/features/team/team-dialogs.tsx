import { Button, Dialog, Input, Select } from '@storeforge/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ApiResult } from '../catalog/api';
import type { GrantableRole, Member, TeamApi } from './api';
import { ROLE_HELP, ROLE_LABEL } from './roles';

function RoleSelect({
  roles,
  value,
  disabled,
  onChange,
}: {
  roles: GrantableRole[];
  value: GrantableRole;
  disabled: boolean;
  onChange: (role: GrantableRole) => void;
}) {
  return (
    <Select
      label="Role"
      value={value}
      disabled={disabled}
      helper={ROLE_HELP[value]}
      options={roles.map((role) => ({ value: role, label: ROLE_LABEL[role] }))}
      onChange={(event) => onChange(event.target.value as GrantableRole)}
    />
  );
}

/** A dialog that sends one request and shows the api's refusal inside itself. */
function RequestDialog({
  title,
  description,
  submitLabel,
  send,
  validate,
  onClose,
  onDone,
  children,
}: {
  title: string;
  description?: string;
  submitLabel: string;
  send: () => Promise<ApiResult<unknown>>;
  validate?: () => boolean;
  onClose: () => void;
  onDone: () => void;
  children: (saving: boolean) => ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (validate && !validate()) return;
    setSaving(true);
    const result = await send();
    setSaving(false);
    if (!result.ok) return setFailure(result.message);
    onDone();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={title}
      description={description}
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="team-form" variant="primary" loading={saving}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id="team-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-3"
      >
        {failure ? (
          <p role="alert" className="text-sm text-danger">
            {failure}
          </p>
        ) : null}
        {children(saving)}
      </form>
    </Dialog>
  );
}

export function InviteDialog({
  api,
  roles,
  onClose,
  onDone,
}: {
  api: TeamApi;
  roles: GrantableRole[];
  onClose: () => void;
  onDone: (email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<GrantableRole>(roles[0] ?? 'staff');
  const [error, setError] = useState<string>();

  return (
    <RequestDialog
      title="Invite a team member"
      description="We email a link that works for 48 hours, for this address only."
      submitLabel="Send invitation"
      validate={() => {
        const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
        setError(valid ? undefined : 'Enter an email address, like name@example.com.');
        return valid;
      }}
      send={() => api.invite(email.trim(), role)}
      onClose={onClose}
      onDone={() => onDone(email.trim())}
    >
      {(saving) => (
        <>
          <Input
            label="Email"
            type="email"
            required
            value={email}
            maxLength={254}
            disabled={saving}
            error={error}
            onChange={(event) => setEmail(event.target.value)}
          />
          <RoleSelect roles={roles} value={role} disabled={saving} onChange={setRole} />
        </>
      )}
    </RequestDialog>
  );
}

export function RoleDialog({
  api,
  member,
  roles,
  onClose,
  onDone,
}: {
  api: TeamApi;
  member: Member;
  roles: GrantableRole[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [role, setRole] = useState(member.role as GrantableRole);
  return (
    <RequestDialog
      title={`Change role of ${member.user.name}`}
      description="The new role applies from their next action."
      submitLabel="Save role"
      send={() => api.changeRole(member.id, role)}
      onClose={onClose}
      onDone={onDone}
    >
      {(saving) => <RoleSelect roles={roles} value={role} disabled={saving} onChange={setRole} />}
    </RequestDialog>
  );
}
