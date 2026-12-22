import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface EmptyStateProps {
  icon?: IconName;
  /** What is empty, plainly: "Your bag is empty". */
  title: string;
  /** The next step: "Save products with the heart to find them here." */
  message?: string;
  action?: { label: string; onPress: () => void };
  secondaryAction?: { label: string; onPress: () => void };
}

export function EmptyState({ icon, title, message, action, secondaryAction }: EmptyStateProps) {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.root, { padding: spacing[8], gap: spacing[3] }]}>
      {icon ? (
        <View style={[styles.icon, { backgroundColor: colors.neutralSubtle }]}>
          <Icon name={icon} size="lg" color="textSecondary" />
        </View>
      ) : null}
      <Text variant="titleSm" align="center" header>
        {title}
      </Text>
      {message ? (
        <Text variant="body" tone="secondary" align="center">
          {message}
        </Text>
      ) : null}
      {action || secondaryAction ? (
        <View style={{ gap: spacing[2], marginTop: spacing[2], alignSelf: 'stretch' }}>
          {action ? <Button label={action.label} onPress={action.onPress} fullWidth /> : null}
          {secondaryAction ? (
            <Button
              label={secondaryAction.label}
              onPress={secondaryAction.onPress}
              variant="ghost"
              fullWidth
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: 420,
    alignSelf: 'center',
  },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
