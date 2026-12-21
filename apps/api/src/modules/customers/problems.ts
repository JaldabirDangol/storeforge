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
