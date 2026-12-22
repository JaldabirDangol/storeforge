/**
 * A readable name for a signed-in device from the User-Agent it sent at sign-in. Display only;
 * an unknown agent is shown as "A browser or app".
 */
export function deviceName(userAgent: string | null): string {
  if (!userAgent) return 'A browser or app';
  const ua = userAgent;
  const platform = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Macintosh|Mac OS X/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  const app = /Expo|okhttp|CFNetwork|Darwin/.test(ua) && !/Mozilla/.test(ua);
  const browser = app
    ? 'App'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  if (platform && browser) return `${browser} on ${platform}`;
  return platform ?? browser ?? 'A browser or app';
}
