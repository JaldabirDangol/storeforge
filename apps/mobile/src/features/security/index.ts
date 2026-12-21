/**
 * Biometric unlock. Mount `<SecurityGate>` once (app/_layout.tsx); Settings reads and changes it
 * with `useSecurity()`; app/lock.tsx is the lock screen.
 */
export {
  describeMethod,
  readCapability,
  type AuthResult,
  type BiometricCapability,
} from './biometrics';
export {
  LOCK_AFTER_MS,
  SecurityGate,
  biometricPreference,
  useSecurity,
  type SecurityValue,
} from './SecurityGate';
