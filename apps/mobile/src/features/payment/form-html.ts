/**
 * eSewa takes a form that the browser posts itself (`PaymentStart` of type `form`). The app
 * loads this small page in the payment WebView; it posts the fields to the provider at once.
 * Every name and value is escaped for an HTML attribute, and only an https action is allowed.
 */

/** Escapes text for a double-quoted HTML attribute (and for text content). */
export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, '&#96;');
}

/** The URL as given when it is a valid https URL, else null. */
export function httpsUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The page that posts `fields` to `action`, or null when the action is not https.
 *
 * @param label Shown while the provider's page loads (and on the button if scripts are off).
 */
export function autoPostFormHtml(
  action: string,
  fields: Record<string, string>,
  label = 'Continue to payment',
): string | null {
  const target = httpsUrl(action);
  if (!target) return null;
  const inputs = Object.entries(fields)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtmlAttribute(name)}" value="${escapeHtmlAttribute(value)}">`,
    )
    .join('');
  const text = escapeHtmlAttribute(label);
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    '<style>body{font-family:system-ui,sans-serif;display:flex;min-height:90vh;align-items:center;',
    'justify-content:center;color:#51565b}button{font:inherit;padding:12px 20px}</style>',
    '</head><body>',
    `<form id="pay" method="post" action="${escapeHtmlAttribute(target)}">${inputs}`,
    `<noscript><button type="submit">${text}</button></noscript></form>`,
    `<p>${text}…</p>`,
    '<script>document.getElementById("pay").submit();</script>',
    '</body></html>',
  ].join('');
}
