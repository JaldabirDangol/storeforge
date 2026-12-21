import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
  useToast,
} from '@storeforge/ui';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import type { StaffSession } from '../../server/auth-response';
import { parseTheme, saveTheme, type ThemePreference } from '../../server/preferences';
import { signOut } from '../../server/staff-auth';
import { forgetStaffSession } from '../auth/session';
import { ChevronUpDownIcon, SignOutIcon } from '../icons';

const themeOptions = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const;

/** Bottom of the sidebar: who is signed in, the theme choice and sign out. */
export function AccountMenu({
  staff,
  theme: initialTheme,
  collapsed = false,
}: {
  staff: StaffSession;
  theme: ThemePreference;
  collapsed?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [theme, setTheme] = useState(initialTheme);
  const name = staff.user.name || staff.user.email;

  async function onSignOut() {
    const result = await signOut();
    if (!result.ok) {
      toast.show({ tone: 'error', title: 'Could not sign out', description: 'Try again.' });
      return;
    }
    forgetStaffSession();
    await router.navigate({ to: '/admin/sign-in' });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={collapsed ? `Account: ${name}` : undefined}
        className={cn(
          'press flex w-full min-w-0 items-center gap-2.5 rounded-md p-1.5 text-left text-sm hover:bg-surface',
          collapsed && 'justify-center',
        )}
      >
        <Avatar name={name} src={staff.user.image} />
        {collapsed ? null : (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-text-primary">{name}</span>
              <span className="truncate text-xs text-text-muted">{staff.user.email}</span>
            </span>
            <ChevronUpDownIcon className="shrink-0 text-text-muted" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuLabel>
          Theme: {themeOptions.find((o) => o.value === theme)?.label}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          label="Theme"
          value={theme}
          onValueChange={(value) => {
            const next = parseTheme(value);
            setTheme(next);
            saveTheme(next);
          }}
          options={themeOptions}
        />
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void router.navigate({ to: '/admin/security' })}>
          Sign-in security
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void onSignOut()}>
          <SignOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
