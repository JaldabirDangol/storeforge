import { useState, type FormEvent } from 'react';
import type { AuthFailure, AuthResult } from '../../server/auth-response';

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

/**
 * Shared submit logic for the auth forms: validate on submit (never by
 * disabling the button), focus the first invalid field, keep the label on the
 * loading button, and hold the API failure for the banner.
 */
export function useAuthForm<K extends string, T>({
  validate,
  submit,
  onSuccess,
}: {
  validate: (values: Record<K, string>) => FieldErrors<K>;
  submit: (values: Record<K, string>) => Promise<AuthResult<T>>;
  onSuccess: (data: T, values: Record<K, string>) => void | Promise<void>;
}) {
  const [errors, setErrors] = useState<FieldErrors<K>>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(
      [...new FormData(form).entries()].map(([k, v]) => [k, typeof v === 'string' ? v : '']),
    ) as Record<K, string>;
    const found = validate(values);
    setErrors(found);
    setFailure(null);
    const firstInvalid = Object.keys(found)[0];
    if (firstInvalid) {
      form.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    setPending(true);
    try {
      const result = await submit(values);
      if (result.ok) await onSuccess(result.data, values);
      else setFailure(result);
    } catch (error) {
      console.error('auth form: request failed', error);
      setFailure({ ok: false, status: 0, code: 'API_UNREACHABLE' });
    } finally {
      setPending(false);
    }
  }

  return { errors, failure, pending, onSubmit };
}
