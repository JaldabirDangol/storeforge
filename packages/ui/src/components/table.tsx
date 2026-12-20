import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn.js';
import { SortIcon } from './icons.js';
import { Skeleton } from './skeleton.js';

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  /** Names the table for screen readers; shown visually only if `showCaption`. */
  caption: ReactNode;
  showCaption?: boolean;
  /** 32 px rows instead of 40 px. */
  compact?: boolean;
  /** Set while rows load or refresh. */
  busy?: boolean;
  wrapperClassName?: string;
}

/** A real <table> in a bordered panel that scrolls sideways on its own when too wide. */
export function Table({
  caption,
  showCaption = false,
  compact = false,
  busy = false,
  className,
  wrapperClassName,
  children,
  ...props
}: TableProps) {
  return (
    <div
      className={cn('overflow-x-auto rounded-lg border border-border bg-surface', wrapperClassName)}
    >
      <table
        aria-busy={busy || undefined}
        data-density={compact ? 'compact' : 'default'}
        className={cn('group/table w-full border-collapse text-sm', className)}
        {...props}
      >
        <caption
          className={cn(showCaption ? 'px-4 pt-3 pb-2 text-left text-md font-semibold' : 'sr-only')}
        >
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function TableHead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn('sticky top-0 z-10 bg-surface-sunken text-text-secondary', className)}
      {...props}
    />
  );
}

export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...props} />;
}

export function TableRow({
  className,
  selected,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected}
      className={cn(
        'h-10 border-b border-border last:border-b-0 group-data-[density=compact]/table:h-8',
        'ease-state aria-selected:bg-accent-subtle',
        className,
      )}
      {...props}
    />
  );
}

export type SortDirection = 'ascending' | 'descending' | 'none';

export interface TableHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  align?: 'left' | 'right';
  /** Makes the header a sort button. */
  sort?: { direction: SortDirection; onSort: () => void };
}

export function TableHeaderCell({
  align = 'left',
  sort,
  className,
  children,
  scope = 'col',
  ...props
}: TableHeaderCellProps) {
  return (
    <th
      scope={scope}
      aria-sort={sort ? sort.direction : undefined}
      className={cn(
        'h-9 px-3 font-medium whitespace-nowrap first:pl-4 last:pr-4',
        align === 'right' ? 'text-right' : 'text-left',
        className,
      )}
      {...props}
    >
      {sort ? (
        <button
          type="button"
          onClick={sort.onSort}
          className={cn(
            'press -mx-1 inline-flex h-7 items-center gap-1 rounded-sm px-1 hover:text-text-primary',
            align === 'right' && 'flex-row-reverse',
          )}
        >
          {children}
          <SortIcon direction={sort.direction} className="size-3.5 text-text-muted" />
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export function TableCell({
  align = 'left',
  numeric = false,
  className,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { align?: 'left' | 'right'; numeric?: boolean }) {
  return (
    <td
      className={cn(
        'px-3 text-text-primary first:pl-4 last:pr-4',
        (align === 'right' || numeric) && 'text-right',
        numeric && 'tabular',
        className,
      )}
      {...props}
    />
  );
}

export interface TableStateProps {
  /** Number of columns, so the state row spans the whole table. */
  columns: number;
  state: 'loading' | 'empty' | 'error';
  /** Rows of skeleton while loading. */
  rows?: number;
  /** Content for empty and error: what happened and the next action. */
  children?: ReactNode;
}

/** Loading skeleton rows, or one full-width row for empty and error states. */
export function TableState({ columns, state, rows = 5, children }: TableStateProps) {
  if (state === 'loading') {
    return (
      <>
        {Array.from({ length: rows }, (_, row) => (
          <TableRow key={row} data-slot="skeleton-row">
            {Array.from({ length: columns }, (_, col) => (
              <TableCell key={col}>
                <Skeleton className={col === 0 ? 'w-32' : 'w-20'} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </>
    );
  }
  return (
    <tr>
      <td colSpan={columns} className="px-4 py-10">
        <div
          role={state === 'error' ? 'alert' : undefined}
          className="flex flex-col items-start gap-2 text-base text-text-secondary"
        >
          {children}
        </div>
      </td>
    </tr>
  );
}
