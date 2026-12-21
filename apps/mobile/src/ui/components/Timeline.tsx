import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export interface TimelineItem {
  key: string;
  title: string;
  /** Pre-formatted date or detail ("21 Dec, 2:40 PM", "Pathao, tracking 12345"). */
  detail?: string;
  state: 'done' | 'current' | 'upcoming' | 'failed';
}

/** Order tracking: placed, confirmed, shipped, delivered, from the API's order history. */
export function Timeline({ items }: { items: TimelineItem[] }) {
  const { colors, spacing } = useTheme();
  return (
    <View accessibilityRole="list">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        const color =
          item.state === 'failed'
            ? colors.danger
            : item.state === 'upcoming'
              ? colors.borderStrong
              : colors.accent;
        const spokenState = {
          done: 'done',
          current: 'in progress',
          upcoming: 'not yet',
          failed: 'failed',
        }[item.state];
        return (
          <View
            key={item.key}
            accessible
            accessibilityLabel={[item.title, item.detail, spokenState].filter(Boolean).join(', ')}
            style={[styles.row, { gap: spacing[3] }]}
          >
            <View style={styles.rail}>
              <View
                style={[
                  styles.dot,
                  {
                    borderColor: color,
                    backgroundColor: item.state === 'upcoming' ? colors.bg : color,
                  },
                ]}
              >
                {item.state === 'done' ? (
                  <Icon name="checkmark" size={12} color="onAccent" />
                ) : null}
                {item.state === 'failed' ? <Icon name="close" size={12} color="onDanger" /> : null}
              </View>
              {!last ? (
                <View
                  style={[
                    styles.line,
                    { backgroundColor: item.state === 'done' ? colors.accent : colors.border },
                  ]}
                />
              ) : null}
            </View>
            <View style={[styles.body, { paddingBottom: last ? 0 : spacing[5] }]}>
              <Text
                variant={item.state === 'current' ? 'bodyStrong' : 'body'}
                tone={item.state === 'upcoming' ? 'muted' : 'primary'}
              >
                {item.title}
              </Text>
              {item.detail ? (
                <Text variant="bodySm" tone="secondary">
                  {item.detail}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  rail: { alignItems: 'center', width: 20 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { width: 2, flex: 1, marginVertical: 2 },
  body: { flex: 1, gap: 2 },
});
