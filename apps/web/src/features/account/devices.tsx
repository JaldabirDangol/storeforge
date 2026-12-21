import type { ShopperDevice } from '@storeforge/contracts';
import { Button } from '@storeforge/ui';
import { useEffect, useState } from 'react';
import { fetchDevices, signOutDevice, signOutOtherDevices } from './account-client';
import { orderDate } from './status';

/** "Firefox on Windows", from what the browser said at sign-in. */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const find = (table: [RegExp, string][]) => table.find(([re]) => re.test(ua))?.[1];
  const browser = find([
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}

/** Where the account is signed in, with sign-out of other devices. */
export function Devices() {
  const [devices, setDevices] = useState<ShopperDevice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function load() {
    const reply = await fetchDevices();
    if (reply.ok) setDevices(reply.data.data);
  }

  useEffect(() => {
    void load();
  }, []);

  async function end(call: () => ReturnType<typeof signOutOtherDevices>) {
    setBusy(true);
    setFailed(false);
    const reply = await call();
    // Already signed out is signed out.
    setFailed(!reply.ok && reply.status !== 404);
    await load();
    setBusy(false);
  }

  if (!devices) return null;
  return (
    <section className="flex max-w-xl flex-col gap-3">
      <h2 className="text-lg font-semibold">Signed-in devices</h2>
      <ul className="divide-y divide-border border-y border-border">
        {devices.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-4 py-2">
            <span>
              {deviceName(d.userAgent)}
              <span className="block text-sm text-text-secondary">
                {d.current ? 'This device' : `Last used ${orderDate(d.lastSeenAt)}`}
              </span>
            </span>
            {d.current ? null : (
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => void end(() => signOutDevice(d.id))}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      {devices.length > 1 ? (
        <Button className="self-start" loading={busy} onClick={() => void end(signOutOtherDevices)}>
          Sign out all other devices
        </Button>
      ) : null}
      <p role="alert" className="text-sm text-danger empty:hidden">
        {failed ? 'Signing out did not work. Try again.' : ''}
      </p>
    </section>
  );
}
