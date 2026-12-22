/**
 * The custom bottom tab bar: an elevated surface above the home indicator, the active tab in the
 * accent with a soft pill behind its icon, live counts for the bag (`useCart().itemCount`, from
 * the API) and the wishlist. The pill and icon ease in (220 ms); under reduced motion they switch.
 */
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useCart } from '../data/cart';
import { useWishlist } from '../data/wishlist';
import { selectionHaptic } from '../ui/components/haptics';
import { Icon } from '../ui/components/Icon';
import { Text } from '../ui/components/Text';
import { useTheme } from '../ui/theme/theme';
import { TAB_BAR_HEIGHT } from '../ui/theme/tokens';
import { TABS, type TabName } from './tabs';

function TabItem({
  label,
  icon,
  activeIcon,
  focused,
  badge,
  onPress,
  onLongPress,
  position,
  total,
}: {
  label: string;
  icon: (typeof TABS)[number]['icon'];
  activeIcon: (typeof TABS)[number]['activeIcon'];
  focused: boolean;
  badge: number;
  onPress: () => void;
  onLongPress: () => void;
  position: number;
  total: number;
}) {
  const { colors, radii, motion } = useTheme();
  const progress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    progress.value = motion.reduced
      ? focused
        ? 1
        : 0
      : withTiming(focused ? 1 : 0, { duration: motion.duration.small, easing: motion.easing.out });
  }, [focused, motion, progress]);

  const pill = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scaleX: 0.6 + progress.value * 0.4 }],
  }));

  const spokenBadge = badge > 0 ? `, ${badge} ${badge === 1 ? 'item' : 'items'}` : '';
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={`${label}${spokenBadge}, tab ${position} of ${total}`}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.item}
    >
      <View style={styles.iconWrap}>
        <Animated.View
          style={[
            styles.pill,
            { backgroundColor: colors.accentSubtle, borderRadius: radii.full },
            pill,
          ]}
        />
        <Icon
          name={focused ? activeIcon : icon}
          size="lg"
          color={focused ? 'accent' : 'textSecondary'}
        />
        {badge > 0 ? (
          <View
            style={[styles.badge, { backgroundColor: colors.accent, borderColor: colors.surface }]}
          >
            <Text variant="caption" tone="onAccent" tabular>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="caption" tone={focused ? 'accent' : 'secondary'} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors, elevation } = useTheme();
  const { itemCount } = useCart();
  const wishlist = useWishlist();
  const badges: Partial<Record<TabName, number>> = { cart: itemCount, wishlist: wishlist.count };

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        elevation.raised,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const tab = TABS.find((t) => t.name === route.name);
        if (!tab || !descriptors[route.key]) return null;
        const focused = index === state.index;
        return (
          <TabItem
            key={route.key}
            label={tab.label}
            icon={tab.icon}
            activeIcon={tab.activeIcon}
            focused={focused}
            badge={badges[tab.name] ?? 0}
            position={index + 1}
            total={state.routes.length}
            onPress={() => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                selectionHaptic();
                navigateToTab(route.key);
              }
            }}
            onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  item: { flex: 1, height: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  iconWrap: { width: 56, height: 30, alignItems: 'center', justifyContent: 'center' },
  pill: { ...StyleSheet.absoluteFill },
  badge: {
    position: 'absolute',
    top: -4,
    right: 6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
