import { ProblemException } from '../../platform/http/index.js';

const problem = (status: number, code: string, title: string, detail?: string) =>
  new ProblemException({ status, code, title, ...(detail ? { detail } : {}) });

export const addressNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'No such address.');
export const deviceNotFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'No such session.');
export const accountNotFound = () => problem(404, 'NOT_FOUND', 'Not Found');
export const tooManyAddresses = (max: number) =>
  problem(409, 'ADDRESS_LIMIT', 'Too many addresses', `An account holds at most ${max} addresses.`);
export const invalidCode = () =>
  problem(400, 'INVALID_OR_EXPIRED_CODE', 'Invalid or expired code', 'Ask for a new code.');
export const tooManyTries = () =>
  problem(429, 'RATE_LIMITED', 'Too Many Requests', 'Too many attempts. Wait before trying again.');
export const smsNotAvailable = () =>
  problem(409, 'SMS_NOT_AVAILABLE', 'Text messages are off', 'Sign in with your email address.');
export const smsBusy = () =>
  problem(
    429,
    'RATE_LIMITED',
    'Too Many Requests',
    'Text messages cannot be sent right now. Use your email address or try later.',
  );
export const signInAgain = () =>
  problem(403, 'SIGN_IN_AGAIN', 'Sign in again', 'Sign in again to make this change.');
export const identifierInUse = () =>
  problem(
    409,
    'IDENTIFIER_IN_USE',
    'Already used',
    'Another account at this store uses it. Sign in with it instead.',
  );
export const lastSignInMethod = () =>
  problem(409, 'LAST_SIGN_IN_METHOD', 'Add an email first', 'This is the only way to sign in.');
export const emailAlreadySet = () =>
  problem(409, 'EMAIL_ALREADY_SET', 'This account has an email address');
