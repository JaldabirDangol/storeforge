import type { ReactElement, ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';

export interface ScreenProps {
  children: ReactNode;
  /** A header placed above the content (outside the scroll view). */
  header?: ReactNode;
  /** Safe-area edges to pad. Defaults to `top` only when there is no header; tabs pad the bottom. */
  edges?: Edge[];
  /** Wraps content in a ScrollView. For long lists use a FlatList as the child instead. */
  scroll?: boolean;
  /** Horizontal page padding (16 pt). */
  padded?: boolean;
  background?: 'bg' | 'surface';
  refreshControl?: ReactElement<RefreshControlProps>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollProps?: Omit<ScrollViewProps, 'children' | 'refreshControl' | 'contentContainerStyle'>;
  testID?: string;
}

/** The root of every screen: background, safe areas, optional scroll. */
export function Screen({
  children,
  header,
  edges,
  scroll = false,
  padded = false,
  background = 'bg',
  refreshControl,
  contentContainerStyle,
  scrollProps,
  testID,
}: ScreenProps) {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const pad = edges ?? (header ? [] : ['top']);
  const safe: ViewStyle = {
    paddingTop: pad.includes('top') ? insets.top : 0,
    paddingBottom: pad.includes('bottom') ? insets.bottom : 0,
    paddingLeft: pad.includes('left') ? insets.left : 0,
    paddingRight: pad.includes('right') ? insets.right : 0,
  };
  const inner: ViewStyle = padded ? { paddingHorizontal: spacing[4] } : {};

  return (
    <View testID={testID} style={[styles.fill, { backgroundColor: colors[background] }, safe]}>
      {header}
      {scroll ? (
        <ScrollView
          style={styles.fill}
          contentContainerStyle={[inner, { paddingBottom: spacing[6] }, contentContainerStyle]}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          {...scrollProps}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, inner, contentContainerStyle]}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
