/**
 * Toasts for finished actions ("Added to bag", "Removed. Undo"). One at a time; a new one
 * replaces the old. 5 s, or 8 s with an action. Announced to screen readers.
 *
 * @example
 * const toast = useToast();
 * toast.show({ message: 'Removed from bag', action: { label: 'Undo', onPress: restore } });
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface ToastOptions {
  message: string;
  tone?: 'neutral' | 'success' | 'danger';
  /** One action, e.g. Undo. Pressing it hides the toast. */
  action?: { label: string; onPress: () => void };
  /** ms; defaults to 5000, or 8000 with an action. */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
}

interface ToastApi {
  show: (options: ToastOptions) => string;
  hide: (id?: string) => void;
}

interface ToastInsetApi {
  /** Raises toasts above a bar (the tab bar); returns a function that removes the raise. */
  raise: (by: number) => () => void;
}

const ToastContext = createContext<ToastApi | null>(null);
const InsetContext = createContext<ToastInsetApi>({ raise: () => () => undefined });

let counter = 0;

const icons: Record<NonNullable<ToastOptions['tone']>, IconName | null> = {
  neutral: null,
  success: 'checkmark-circle',
  danger: 'alert-circle',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [raises, setRaises] = useState<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { motion } = useTheme();

  const hide = useCallback((id?: string) => {
    setToast((current) => (!id || current?.id === id ? null : current));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = `toast-${++counter}`;
      setToast({ ...options, id });
      AccessibilityInfo.announceForAccessibility(
        options.action ? `${options.message}. ${options.action.label} available.` : options.message,
      );
      if (timer.current) clearTimeout(timer.current);
      const ms =
        options.duration ??
        (options.action ? motion.duration.toastWithAction : motion.duration.toast);
      timer.current = setTimeout(() => hide(id), ms);
      return id;
    },
    [hide, motion.duration.toast, motion.duration.toastWithAction],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const raise = useCallback((by: number) => {
    setRaises((list) => [...list, by]);
    return () =>
      setRaises((list) => {
        const i = list.indexOf(by);
        return i === -1 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
      });
  }, []);

  const api = useMemo(() => ({ show, hide }), [show, hide]);
  const insetApi = useMemo(() => ({ raise }), [raise]);

  return (
    <ToastContext.Provider value={api}>
      <InsetContext.Provider value={insetApi}>
        {children}
        <ToastHost toast={toast} hide={hide} raisedBy={Math.max(0, ...raises)} />
      </InsetContext.Provider>
    </ToastContext.Provider>
  );
}

function ToastHost({
  toast,
  hide,
  raisedBy,
}: {
  toast: ToastItem | null;
  hide: (id?: string) => void;
  raisedBy: number;
}) {
  const { colors, radii, spacing, elevation, motion, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  const tone = toast.tone ?? 'neutral';
  const icon = icons[tone];
  // Inverted surface: dark toast in light mode, light-raised in dark mode.
  const bg = scheme === 'dark' ? colors.surfaceRaised : colors.textPrimary;
  const fg = scheme === 'dark' ? colors.textPrimary : colors.surface;
  const entering = motion.reduced
    ? FadeIn.duration(motion.duration.reduced)
    : FadeInDown.duration(motion.duration.small);

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.host,
        { bottom: insets.bottom + raisedBy + spacing[3], paddingHorizontal: spacing[4] },
      ]}
    >
      <Animated.View
        key={toast.id}
        entering={entering}
        exiting={FadeOut.duration(motion.duration.smallExit)}
        accessibilityLiveRegion="polite"
        style={[
          styles.toast,
          elevation.raised,
          {
            backgroundColor: bg,
            borderRadius: radii.lg,
            paddingStart: spacing[4],
            paddingEnd: toast.action ? spacing[2] : spacing[4],
            gap: spacing[3],
            borderWidth: scheme === 'dark' ? StyleSheet.hairlineWidth * 2 : 0,
            borderColor: colors.border,
          },
        ]}
      >
        {icon ? (
          <Icon name={icon} size="md" color={tone === 'danger' ? 'danger' : 'success'} />
        ) : null}
        <Text variant="bodySm" tone="inherit" style={[styles.message, { color: fg }]}>
          {toast.message}
        </Text>
        {toast.action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={toast.action.label}
            onPress={() => {
              toast.action?.onPress();
              hide(toast.id);
            }}
            style={({ pressed }) => [
              styles.action,
              { borderRadius: radii.md, paddingHorizontal: spacing[3], opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text
              variant="labelSm"
              tone="inherit"
              style={{ color: scheme === 'dark' ? colors.accent : colors.accentSubtle }}
            >
              {toast.action.label}
            </Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

export function useToast(): ToastApi {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside <ToastProvider>');
  return value;
}

/** Keeps toasts above a bottom bar while the calling component is mounted. */
export function useToastBottomInset(by: number): void {
  const { raise } = useContext(InsetContext);
  useEffect(() => raise(by), [raise, by]);
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  toast: {
    minHeight: 48,
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  message: { flex: 1 },
  action: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
});
