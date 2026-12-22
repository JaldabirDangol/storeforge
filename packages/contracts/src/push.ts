import { z } from 'zod';

/**
 * Push notifications to the shopper app (Expo). The app registers the token Expo gave the device
 * for the signed-in shopper, and removes it before signing out.
 */

/** An Expo push token: `ExponentPushToken[...]` or `ExpoPushToken[...]`. */
export const EXPO_PUSH_TOKEN_PATTERN = /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;

/** The most devices one shopper may register at one store; the oldest goes first. */
export const MAX_PUSH_TOKENS = 10;

export const PushPlatform = z.enum(['ios', 'android']);
export type PushPlatform = z.infer<typeof PushPlatform>;

const PushToken = z.string().max(200).regex(EXPO_PUSH_TOKEN_PATTERN, 'not an Expo push token');

export const PushTokenRegister = z
  .object({ token: PushToken, platform: PushPlatform })
  .meta({ id: 'PushTokenRegister' });
export type PushTokenRegister = z.infer<typeof PushTokenRegister>;

export const PushTokenRemove = z.object({ token: PushToken }).meta({ id: 'PushTokenRemove' });
export type PushTokenRemove = z.infer<typeof PushTokenRemove>;
