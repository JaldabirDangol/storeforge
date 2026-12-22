/** Small building blocks of the checkout screen. */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Icon, Text, useTheme, type IconName } from '@/ui';

export function Section({
  title,
  step,
  aside,
  children,
  onLayout,
  testID,
}: {
  title: string;
  /** Shown before the title ("1"). */
  step?: number;
  /** Something on the right of the title (a "Change" button). */
  aside?: ReactNode;
  children: ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
  testID?: string;
}) {
  const { colors, spacing } = useTheme();
  return (
    <View
      onLayout={onLayout}
      testID={testID}
      style={{
        gap: spacing[3],
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[5],
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      }}
    >
      <View style={[styles.titleRow, { gap: spacing[2] }]}>
        {step !== undefined ? (
          <View
            style={[styles.step, { backgroundColor: colors.neutralSubtle }]}
            importantForAccessibility="no-hide-descendants"
          >
            <Text variant="caption" tone="secondary" tabular>
              {step}
            </Text>
          </View>
        ) : null}
        <Text variant="titleSm" header style={styles.fill}>
          {title}
        </Text>
        {aside}
      </View>
      {children}
    </View>
  );
}

/** One choice of a group (delivery option, payment method): 56 pt, a radio mark, a label. */
export function RadioRow({
  label,
  description,
  trailing,
  icon,
  selected,
  onPress,
  disabled,
  children,
  testID,
}: {
  label: string;
  description?: string | null;
  trailing?: ReactNode;
  icon?: IconName;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Shown under the row while it is selected (bank transfer instructions). */
  children?: ReactNode;
  testID?: string;
}) {
  const { colors, radii, spacing, motion } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={description ? `${label}, ${description}` : label}
      accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          borderRadius: radii.md,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth * 2,
          borderColor: selected ? colors.accent : colors.borderStrong,
          backgroundColor: pressed ? colors.surfaceSunken : colors.surface,
          paddingHorizontal: selected ? spacing[4] - 1 : spacing[4],
          paddingVertical: spacing[3],
          gap: spacing[2],
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <View style={[styles.radioRow, { gap: spacing[3] }]}>
        <View
          style={[styles.radio, { borderColor: selected ? colors.accent : colors.borderStrong }]}
        >
          {selected ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
        </View>
        {icon ? <Icon name={icon} size="md" color="textSecondary" /> : null}
        <View style={styles.fill}>
          <Text variant="label">{label}</Text>
          {description ? (
            <Text variant="footnote" tone="secondary">
              {description}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
      {selected && children ? (
        <Animated.View entering={FadeIn.duration(motion.reduced ? 0 : motion.duration.small)}>
          {children}
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

/** A field that opens a list in a sheet (province), styled like a text field. */
export function SelectField({
  label,
  value,
  placeholder,
  error,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  placeholder: string;
  error?: string | null | undefined;
  onPress: () => void;
  testID?: string;
}) {
  const { colors, radii, spacing } = useTheme();
  return (
    <View style={{ gap: spacing[1] + 2 }}>
      <Text variant="labelSm" tone="secondary">
        {label}
      </Text>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || placeholder}`}
        accessibilityHint={error ?? 'Opens a list to choose from'}
        onPress={onPress}
        style={({ pressed }) => [
          styles.select,
          {
            borderRadius: radii.md,
            borderWidth: error ? 2 : StyleSheet.hairlineWidth * 2,
            borderColor: error ? colors.danger : colors.borderStrong,
            backgroundColor: pressed ? colors.surfaceSunken : colors.surface,
            paddingHorizontal: error ? spacing[3] - 1 : spacing[3],
          },
        ]}
      >
        <Text variant="body" tone={value ? 'primary' : 'muted'} style={styles.fill}>
          {value || placeholder}
        </Text>
        <Icon name="chevron-down" size="sm" color="textSecondary" />
      </Pressable>
      {error ? (
        <Text variant="footnote" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** A label and an amount on one line of the summary. */
export function SummaryRow({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'success' | 'secondary';
}) {
  return (
    <View style={styles.between} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant={strong ? 'titleSm' : 'body'} tone={strong ? 'primary' : 'secondary'}>
        {label}
      </Text>
      <Text variant={strong ? 'titleSm' : 'body'} tone={tone ?? 'primary'} tabular>
        {value}
      </Text>
    </View>
  );
}

/** A message in a tinted panel: what went wrong or changed, and what to do. */
export function Notice({
  tone,
  title,
  children,
  testID,
}: {
  tone: 'danger' | 'warning' | 'info' | 'success';
  title?: string;
  children: ReactNode;
  testID?: string;
}) {
  const { colors, radii, spacing, motion } = useTheme();
  const bg = {
    danger: colors.dangerSubtle,
    warning: colors.warningSubtle,
    info: colors.infoSubtle,
    success: colors.successSubtle,
  }[tone];
  const icon: IconName =
    tone === 'success'
      ? 'checkmark-circle'
      : tone === 'info'
        ? 'information-circle'
        : 'alert-circle';
  return (
    <Animated.View
      testID={testID}
      entering={FadeIn.duration(motion.reduced ? 0 : motion.duration.small)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        { backgroundColor: bg, borderRadius: radii.md, padding: spacing[3], gap: spacing[3] },
      ]}
    >
      <Icon name={icon} size="md" color={tone} />
      <View style={[styles.fill, { gap: 2 }]}>
        {title ? <Text variant="labelSm">{title}</Text> : null}
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  radioRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  select: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  notice: { flexDirection: 'row', alignItems: 'flex-start' },
});
