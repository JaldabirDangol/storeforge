import { Algorithm, hash, verify } from '@node-rs/argon2';

/**
 * Argon2id at the OWASP floor: 19 MiB, 2 iterations, 1 lane (authentication.md, passwords).
 * Tune on the target VPS; verification reads the parameters from the stored hash, so raising
 * them later keeps old hashes working.
 */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** False for a wrong password and for a malformed hash; never throws on bad input. */
export async function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
  try {
    return await verify(data.hash, data.password);
  } catch {
    // A malformed or foreign hash is a failed sign-in, not a server error.
    return false;
  }
}
