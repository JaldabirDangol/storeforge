import * as Haptics from 'expo-haptics';

/** Light tap on press of a primary action. Fails silently where haptics are unavailable. */
export function tapHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Selection change (chips, stepper, tab). */
export function selectionHaptic(): void {
  void Haptics.selectionAsync().catch(() => undefined);
}

/** Success or error after an action (added to bag, payment failed). */
export function notifyHaptic(kind: 'success' | 'warning' | 'error'): void {
  const type = {
    success: Haptics.NotificationFeedbackType.Success,
    warning: Haptics.NotificationFeedbackType.Warning,
    error: Haptics.NotificationFeedbackType.Error,
  }[kind];
  void Haptics.notificationAsync(type).catch(() => undefined);
}
