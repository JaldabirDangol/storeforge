/**
 * Online payments (Khalti, eSewa). Light on purpose: the pay screen itself (with the WebView)
 * lives in ./PayScreen and is imported by its route only.
 */
export { confirmationHref, payOrderHref } from './href';
export { startPayment, type PaymentStart } from './api';
export { autoPostFormHtml, escapeHtmlAttribute } from './form-html';
export { decideNavigation, type NavigationDecision } from './navigation';
