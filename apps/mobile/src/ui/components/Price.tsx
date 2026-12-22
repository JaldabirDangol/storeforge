import { StyleSheet, View } from 'react-native';
import { formatMoney, type Money } from '../../api/money';
import type { TypographyVariant } from '../theme/tokens';
import { Badge } from './Badge';
import { Text } from './Text';

export interface PriceProps {
  /** The price as the API sent it. */
  price: Money;
  /** The API's compare-at ("was") price; shown struck through only when above `price`. */
  compareAt?: Money | null;
  /** The API said the price varies by option (`priceVaries`): shown as "From Rs 1,200". */
  from?: boolean;
  size?: 'sm' | 'md' | 'lg';
  /** Shows a "Sale" badge when there is a compare-at price. */
  showBadge?: boolean;
  /** Stack the was price under the price instead of beside it. */
  stacked?: boolean;
}

const variants: Record<NonNullable<PriceProps['size']>, [TypographyVariant, TypographyVariant]> = {
  sm: ['labelSm', 'footnote'],
  md: ['bodyStrong', 'bodySm'],
  lg: ['title', 'body'],
};

/**
 * Displays money from the API: no sums, no percentages. The badge says "Sale" rather than a
 * computed saving; a screen that wants "Save Rs 500" shows a figure the API sends.
 */
export function Price({
  price,
  compareAt,
  from,
  size = 'md',
  showBadge = false,
  stacked,
}: PriceProps) {
  const [main, was] = variants[size];
  const current = formatMoney(price);
  const onSale =
    compareAt != null && compareAt.currency === price.currency && compareAt.amount > price.amount;
  const before = onSale ? formatMoney(compareAt) : null;
  const spoken = [from ? `From ${current}` : current, before ? `was ${before}` : null]
    .filter(Boolean)
    .join(', ');

  return (
    <View accessible accessibilityLabel={spoken} style={[styles.row, stacked && styles.stacked]}>
      <Text variant={main} tabular>
        {from ? (
          <Text variant={main} tone="secondary">
            From{' '}
          </Text>
        ) : null}
        {current}
      </Text>
      {before ? (
        <Text variant={was} tone="muted" tabular style={styles.struck}>
          {before}
        </Text>
      ) : null}
      {onSale && showBadge ? <Badge label="Sale" tone="danger" shape="tag" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, rowGap: 2 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  struck: { textDecorationLine: 'line-through' },
});
