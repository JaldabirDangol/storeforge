import * as Menu from '@radix-ui/react-dropdown-menu';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { CheckIcon } from './icons.js';

/**
 * Menu button (row actions, "More", the account menu). Radix gives arrow
 * keys, typeahead, and Escape returning focus to the trigger.
 */
export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;

const panel =
  'z-30 min-w-50 rounded-lg border border-border bg-surface-raised p-1 text-base text-text-primary shadow-popover data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  align = 'end',
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(panel, className)}
        {...props}
      />
    </Menu.Portal>
  );
}

const itemClass = cn(
  'flex h-8 cursor-default items-center gap-2 rounded-md px-2 outline-none select-none pointer-coarse:h-11',
  'data-highlighted:bg-surface-sunken data-disabled:text-text-muted data-disabled:pointer-events-none',
  '[&_svg]:size-4 [&_svg]:text-text-muted',
);

export function DropdownMenuItem({
  className,
  destructive = false,
  ...props
}: ComponentProps<typeof Menu.Item> & { destructive?: boolean }) {
  return (
    <Menu.Item
      className={cn(itemClass, destructive && 'text-danger [&_svg]:text-danger', className)}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn('px-2 pt-1.5 pb-1 text-sm text-text-secondary', className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />;
}

export interface DropdownMenuRadioGroupProps {
  /** Accessible name of the group, e.g. "Theme". */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly { value: string; label: ReactNode }[];
}

/** A labelled set of radio items; the current choice is stated with a check and aria-checked. */
export function DropdownMenuRadioGroup({
  label,
  value,
  onValueChange,
  options,
}: DropdownMenuRadioGroupProps) {
  return (
    <Menu.RadioGroup aria-label={label} value={value} onValueChange={onValueChange}>
      {options.map((option) => (
        <Menu.RadioItem key={option.value} value={option.value} className={cn(itemClass, 'pr-8')}>
          {option.label}
          <Menu.ItemIndicator className="ml-auto">
            <CheckIcon className="text-accent" />
          </Menu.ItemIndicator>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}
