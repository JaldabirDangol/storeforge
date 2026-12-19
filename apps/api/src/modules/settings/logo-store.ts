/**
 * Uploaded store logos. The theme holds `media/<assetKey>/<file>`; the file lives under the
 * store's own id, so a reference can only ever reach the files of the store that reads it.
 */
const LOGO_REF = /^media\/([0-9a-f]{32})\/(w\d{2,5}\.webp)$/;

export interface LogoAsset {
  assetKey: string;
  file: string;
}

export function parseLogoRef(logoRef: string | null | undefined): LogoAsset | null {
  const match = logoRef ? LOGO_REF.exec(logoRef) : null;
  return match ? { assetKey: match[1]!, file: match[2]! } : null;
}

export const logoRefOf = ({ assetKey, file }: LogoAsset) => `media/${assetKey}/${file}`;

export const logoStorageKey = (tenantId: string, { assetKey, file }: LogoAsset) =>
  `${tenantId}/store-logo/${assetKey}/${file}`;

/** Where the storefront reads the logo, on the store host. */
export const storeLogoPath = ({ assetKey, file }: LogoAsset) =>
  `/api/v1/store/logo/${assetKey}/${file}`;

/** Where the dashboard reads it (needs the staff session). */
export const adminLogoPath = ({ assetKey, file }: LogoAsset) =>
  `/api/v1/admin/settings/theme/logo/${assetKey}/${file}`;
