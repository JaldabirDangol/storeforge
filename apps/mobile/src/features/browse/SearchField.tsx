/**
 * Search inputs. `SearchEntry` looks like a field and opens the search screen (Home, Explore);
 * `SearchField` is the real input on the search screen, with a clear button.
 */
import { router } from 'expo-router';
import { forwardRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, IconButton, Text, fontFamily, useTheme } from '@/ui';

export function SearchEntry({ placeholder = 'Search products' }: { placeholder?: string }) {
  const { colors, radii, spacing } = useTheme();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={placeholder}
      accessibilityHint="Opens search"
      onPress={() => router.push('/search')}
      testID="search-entry"
      style={({ pressed }) => [
        styles.box,
        {
          borderRadius: radii.md,
          backgroundColor: pressed ? colors.neutralSubtle : colors.surfaceSunken,
          paddingHorizontal: spacing[3],
          gap: spacing[2],
          marginHorizontal: spacing[4],
        },
      ]}
    >
      <Icon name="search" size="md" color="textSecondary" />
      <Text variant="body" tone="muted" numberOfLines={1}>
        {placeholder}
      </Text>
    </Pressable>
  );
}

export interface SearchFieldProps extends Omit<TextInputProps, 'style'> {
  value: string;
  onChangeText: (text: string) => void;
}

export const SearchField = forwardRef<ComponentRef<typeof TextInput>, SearchFieldProps>(
  function SearchField({ value, onChangeText, ...input }, ref) {
    const { colors, radii, spacing, typography } = useTheme();
    return (
      <View
        style={[
          styles.box,
          styles.fill,
          {
            borderRadius: radii.md,
            backgroundColor: colors.surfaceSunken,
            paddingStart: spacing[3],
            gap: spacing[2],
          },
        ]}
      >
        <Icon name="search" size="md" color="textSecondary" />
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChangeText}
          accessibilityLabel="Search products"
          placeholder="Search products"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          enterKeyHint="search"
          maxLength={100}
          maxFontSizeMultiplier={1.6}
          selectionColor={colors.accent}
          style={[
            styles.fill,
            styles.input,
            { fontFamily, fontSize: typography.body.fontSize, color: colors.textPrimary },
          ]}
          {...input}
        />
        {value.length > 0 ? (
          <IconButton
            icon="close-circle"
            color="textSecondary"
            accessibilityLabel="Clear search"
            onPress={() => onChangeText('')}
            size="sm"
          />
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  box: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  input: { minHeight: 44, paddingVertical: 0 },
});
