import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '../services/api';

type Props = { close: () => void; saved: (name: string, reset: boolean) => void };

export function Developer({ close, saved }: Props) {
  const [pin, setPin] = useState('');
  const [settings, setSettings] = useState<{ adminName: string; adminEmail: string; configured: boolean }>();
  const [admins, setAdmins] = useState<{ id?: string; name: string; pin?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function run(action: string, fields: Record<string, FormDataEntryValue> = {}) {
    setBusy(true);
    try {
      const data = await api.developer({ action, pin, ...fields, admins });
      setSettings(data);
      setAdmins(data.admins);
      if (action === 'save') {
        saved(data.adminName, data.reset);
        toast.success(data.reset ? 'Settings saved. Sign in again.' : 'Settings saved.');
        close();
      }
      if (action === 'test') toast.success('Test accepted by Power Automate.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  const input = 'block w-full rounded border border-slate-300 p-3 mt-1 text-sm font-normal';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <form
        role="dialog"
        aria-label="Developer settings"
        className="bg-white p-6 rounded shadow-xl w-full max-w-md max-h-full overflow-auto space-y-4 text-slate-800 text-sm font-bold"
        onSubmit={(e) => {
          e.preventDefault();
          run(settings ? 'save' : 'unlock', Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <div className="flex justify-between items-center">
          <h2 className="uppercase tracking-wider text-[#0055A4]">Developer</h2>
          <button type="button" onClick={close} disabled={busy}>
            Close
          </button>
        </div>
        {settings ? (
          <fieldset disabled={busy} className="space-y-4" onChange={() => setDirty(true)}>
            <label className="block">
              Admin name
              <input
                className={input}
                name="adminName"
                required
                maxLength={60}
                defaultValue={settings.adminName}
              />
            </label>
            <label className="block">
              New admin PIN
              <input
                className={input}
                name="adminPin"
                type="password"
                autoComplete="new-password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                placeholder="Four digits or leave unchanged"
              />
            </label>
            <div className="pt-4 border-t space-y-3">
              <div className="flex justify-between">
                <h3>Additional admins</h3>
                <button
                  type="button"
                  className="text-blue-700"
                  onClick={() => {
                    setDirty(true);
                    setAdmins([...admins, { name: '' }]);
                  }}
                >
                  + Add admin
                </button>
              </div>
              <p className="font-normal text-slate-600">
                Each admin signs in with a unique PIN. Changing accounts signs everyone out.
              </p>
              {admins.map((a, i) => (
                <div key={a.id || i} className="rounded bg-slate-50 p-3 space-y-2">
                  <input
                    aria-label="Additional name"
                    placeholder="Name"
                    className={input}
                    required
                    maxLength={60}
                    value={a.name}
                    onChange={(e) =>
                      setAdmins(admins.map((b) => (a === b ? { ...b, name: e.target.value } : b)))
                    }
                  />
                  <input
                    aria-label="Additional PIN"
                    autoComplete="new-password"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    required={!a.id}
                    placeholder={a.id ? 'Leave blank to keep PIN' : 'Four-digit PIN'}
                    className={input}
                    value={a.pin || ''}
                    onChange={(e) =>
                      setAdmins(admins.map((b) => (a === b ? { ...b, pin: e.target.value } : b)))
                    }
                  />
                  <button
                    type="button"
                    className="text-red-700"
                    onClick={() => {
                      setAdmins(admins.filter((b) => a !== b));
                      setDirty(true);
                    }}
                  >
                    Remove admin
                  </button>
                </div>
              ))}
            </div>
            <h3 className="pt-4 border-t">
              Power Automate · {settings.configured ? 'Configured' : 'Not configured'}
            </h3>
            <label className="block">
              HTTP trigger URL
              <input
                className={input}
                type="password"
                autoComplete="off"
                name="flowUrl"
                placeholder={settings.configured ? 'Leave blank to keep saved URL' : 'Paste signed HTTPS URL'}
              />
            </label>
            <label className="block">
              Recipient email (optional)
              <input className={input} name="adminEmail" type="email" defaultValue={settings.adminEmail} />
            </label>
            <button
              type="button"
              className="text-[#0055A4] disabled:text-slate-400"
              disabled={dirty || !settings.configured}
              onClick={() => run('test')}
            >
              Test saved flow
            </button>
          </fieldset>
        ) : (
          <label className="block">
            Developer PIN
            <input
              autoFocus
              required
              type="password"
              autoComplete="off"
              inputMode="numeric"
              className={input}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
        )}
        <button disabled={busy} className="w-full bg-[#0055A4] text-white rounded py-3 disabled:opacity-50">
          {busy ? 'Working…' : settings ? 'Save settings' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}
