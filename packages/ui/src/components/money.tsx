import { cn } from '../lib/cn.js';
import { formatMoney, type Money as MoneyValue } from '../lib/money.js';

/** No-break space so "Rs" never wraps away from the amount. */
function nbsp(text: string): string {
  return text.replace(/ /g, '\u00a0');
}

export interface MoneyProps {
  value: MoneyValue;
  /** Struck-through earlier price, read as "Was Rs 3,900". */
  compareAt?: MoneyValue | null;
  className?: string;
}

/** Formats paisa as "Rs 1,25,000" in tabular figures. */
export function Money({ value, compareAt, className }: MoneyProps) {
  const now = nbsp(formatMoney(value));
  return (
    <span className={cn('tabular whitespace-nowrap', className)}>
      {now}
      {compareAt ? (
        <>
          {' '}
          <s className="text-text-muted">
            <span className="sr-only">Was </span>
            {nbsp(formatMoney(compareAt))}
          </s>
        </>
      ) : null}
    </span>
  );
}
