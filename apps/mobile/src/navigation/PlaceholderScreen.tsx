/**
 * The stand-in every route renders until its real screen is built. Replace the route file's
 * body; nothing shared imports this.
 */
import { StyleSheet, View } from 'react-native';
import { Header } from '../ui/components/Header';
import { Icon, type IconName } from '../ui/components/Icon';
import { Screen } from '../ui/components/Screen';
import { Text } from '../ui/components/Text';
import { useTheme } from '../ui/theme/theme';

export interface PlaceholderScreenProps {
  title: string;
  /** A route param or note, shown under "Coming soon". */
  detail?: string;
  icon?: IconName;
  /** Tab screens have no back button. */
  back?: boolean;
}

export function PlaceholderScreen({
  title,
  detail,
  icon = 'construct-outline',
  back = true,
}: PlaceholderScreenProps) {
  const { spacing } = useTheme();
  return (
    <Screen header={<Header title={title} back={back} />}>
      <View style={[styles.center, { gap: spacing[2], padding: spacing[8] }]}>
        <Icon name={icon} size="xl" color="textMuted" />
        <Text variant="titleSm" header align="center">
          {title}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          Coming soon
        </Text>
        {detail ? (
          <Text variant="footnote" tone="muted" align="center" selectable>
            {detail}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
