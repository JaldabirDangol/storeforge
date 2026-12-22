import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text, useTheme } from '@/ui';

/** A titled group on a detail screen: a hairline-bordered surface, no shadow. */
export function Section({
  title,
  children,
  style,
  padded = true,
  testID,
}: {
  title?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  testID?: string;
}) {
  const { colors, spacing, radii } = useTheme();
  return (
    <View testID={testID} style={[{ gap: spacing[2] }, style]}>
      {title ? (
        <Text variant="labelSm" tone="secondary" header style={{ paddingHorizontal: spacing[1] }}>
          {title}
        </Text>
      ) : null}
      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: radii.lg,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: colors.border,
          padding: padded ? spacing[4] : 0,
          overflow: 'hidden',
          gap: padded ? spacing[2] : 0,
        }}
      >
        {children}
      </View>
    </View>
  );
}

/** A label and a value on one line (totals, details). Values are shown as given. */
export function KeyValue({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'primary' | 'secondary' | 'success';
}) {
  const { spacing } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[3] }}
    >
      <Text
        variant={strong ? 'bodyStrong' : 'body'}
        tone={strong ? 'primary' : 'secondary'}
        style={{ flexShrink: 1 }}
      >
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={tone ?? 'primary'} tabular>
        {value}
      </Text>
    </View>
  );
}

/** Rows inside a padding-less Section, with hairlines between them. */
export function RowGroup({ children }: { children: ReactNode[] }) {
  const { colors } = useTheme();
  const rows = children.filter(Boolean);
  return (
    <>
      {rows.map((row, i) => (
        <View
          key={i}
          style={
            i > 0
              ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }
              : undefined
          }
        >
          {row}
        </View>
      ))}
    </>
  );
}
