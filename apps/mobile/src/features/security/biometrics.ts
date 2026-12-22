/**
 * The thin layer over expo-local-authentication: what the phone offers (Face ID, Touch ID,
 * fingerprint, face or iris unlock) and the system prompt itself. The device passcode is allowed
 * as a fallback, so a failed Face ID scan never locks the shopper out.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export interface BiometricCapability {
  /** Hardware present and at least one face or finger enrolled. */
  available: boolean;
  /** "Face ID", "Touch ID", "fingerprint", "face unlock", "fingerprint or face", "iris". */
  method: string;
  /** Ionicons name for the method. */
  icon: 'scan-outline' | 'finger-print-outline' | 'eye-outline';
}

const NONE: BiometricCapability = { available: false, method: 'biometrics', icon: 'scan-outline' };

/** Pure, for tests: the method's name from the supported types. */
export function describeMethod(
  types: readonly LocalAuthentication.AuthenticationType[],
  os: string = Platform.OS,
): Pick<BiometricCapability, 'method' | 'icon'> {
  const { FACIAL_RECOGNITION, FINGERPRINT, IRIS } = LocalAuthentication.AuthenticationType;
  const face = types.includes(FACIAL_RECOGNITION);
  const finger = types.includes(FINGERPRINT);
  if (os === 'ios') {
    if (face) return { method: 'Face ID', icon: 'scan-outline' };
    if (finger) return { method: 'Touch ID', icon: 'finger-print-outline' };
  }
  if (face && finger) return { method: 'fingerprint or face', icon: 'finger-print-outline' };
  if (finger) return { method: 'fingerprint', icon: 'finger-print-outline' };
  if (face) return { method: 'face unlock', icon: 'scan-outline' };
  if (types.includes(IRIS)) return { method: 'iris', icon: 'eye-outline' };
  return { method: 'biometrics', icon: 'scan-outline' };
}

export async function readCapability(): Promise<BiometricCapability> {
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    return { available: hardware && enrolled, ...describeMethod(types) };
  } catch {
    return NONE;
  }
}

export type AuthResult =
  | { ok: true }
  | {
      ok: false;
      /** `cancelled`: the shopper closed the prompt; `unavailable`: nothing to check with. */
      reason: 'cancelled' | 'unavailable' | 'lockout' | 'failed';
    };

export async function authenticate(promptMessage: string): Promise<AuthResult> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      // The phone's passcode is accepted when the face or finger is not recognised.
      disableDeviceFallback: false,
    });
    if (result.success) return { ok: true };
    switch (result.error) {
      case 'user_cancel':
      case 'system_cancel':
      case 'app_cancel':
        return { ok: false, reason: 'cancelled' };
      case 'not_enrolled':
      case 'not_available':
      case 'passcode_not_set':
        return { ok: false, reason: 'unavailable' };
      case 'lockout':
        return { ok: false, reason: 'lockout' };
      default:
        return { ok: false, reason: 'failed' };
    }
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
