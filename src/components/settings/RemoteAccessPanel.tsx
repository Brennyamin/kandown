/**
 * @file Settings → iPad: open the board on another device (t155)
 * @description Off until a password is set. Then it shows the address for the
 * iPad, and the steps to draw on an attachment there. Setting and removing the
 * password works only on the computer the daemon runs on; the daemon refuses
 * it from other devices (src/cli/lib/remote-access.ts), so they see only a hint.
 *
 * @functions
 *  → RemoteAccessPanel: state, address, password form, drawing steps
 * @exports RemoteAccessPanel
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isRemoteDevice, remoteAccess, type RemoteAccessState } from '../../lib/filesystem';
import { useStore } from '../../lib/store';

/** 📖 Same rule as MIN_PASSWORD_LENGTH in the daemon, which checks it again. */
const MIN_LENGTH = 8;

export function RemoteAccessPanel() {
  const { t } = useTranslation();
  const toast = useStore(s => s.toast);
  const [state, setState] = useState<RemoteAccessState | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const remote = isRemoteDevice();

  useEffect(() => {
    remoteAccess().then(setState).catch(error => toast((error as Error).message, 'error'));
  }, [toast]);

  const save = async (next: string | null) => {
    setBusy(true);
    try {
      setState(await remoteAccess(next));
      setPassword('');
      toast(t('remote.saved', 'Saved'), 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  const button = 'rounded-md px-3 py-1.5 text-[13px] font-medium disabled:opacity-40';

  return (
    <div className="flex flex-col gap-4 text-[13.5px] text-fg" data-remote-panel={state.enabled ? 'on' : 'off'}>
      <div className="flex flex-col gap-3 rounded-[8px] border border-border bg-bg-1 px-4 py-4">
        <p>{state.enabled
          ? t('remote.on', 'On: open this address on the iPad and enter the password once.')
          : t('remote.off', 'Off: this board opens only on this computer.')}</p>
        {state.enabled && (state.addresses.length > 0
          ? state.addresses.map(address => (
            <code key={address} data-remote-address className="select-all font-mono text-[17px] font-semibold">{address}</code>
          ))
          : <p className="text-fg-muted">{t('remote.noAddress', 'No network connection found.')}</p>)}
        {remote ? (
          <p className="text-fg-muted">{t('remote.remoteOnly', 'You can change this only on the computer itself.')}</p>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={event => { event.preventDefault(); void save(password); }}
          >
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              aria-label={t('remote.password', 'Password')}
              placeholder={state.enabled ? t('remote.newPassword', 'New password') : t('remote.password', 'Password')}
              className="w-60 rounded-md border border-border bg-transparent px-2 py-1.5 outline-none focus:border-primary"
            />
            <button type="submit" disabled={busy || password.length < MIN_LENGTH} className={`${button} bg-primary text-primary-foreground`}>
              {state.enabled ? t('remote.change', 'Change password') : t('remote.enable', 'Switch on')}
            </button>
            {state.enabled && (
              <button type="button" data-remote-disable disabled={busy} onClick={() => void save(null)} className={`${button} border border-border`}>
                {t('remote.disable', 'Switch off')}
              </button>
            )}
          </form>
        )}
        <p className="text-[12.5px] text-fg-muted">{t('remote.rule', 'At least 8 characters. Whoever knows it can do everything on this board, including starting the AI. A new password signs all devices out.')}</p>
        <p className="text-[12.5px] text-fg-muted">{t('remote.plain', 'The connection is not encrypted (http). Use it only in your own network or over your VPN.')}</p>
      </div>
      <div className="rounded-[8px] border border-border bg-bg-1 px-4 py-4">
        <h3 className="mb-2 font-semibold">{t('remote.drawTitle', 'Draw on a picture')}</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{t('remote.draw1', 'Tap the attachment and download it.')}</li>
          <li>{t('remote.draw2', 'Open it from the Safari downloads, tap the pen, draw, tap "Done".')}</li>
          <li>{t('remote.draw3', 'Back on the board: "+ Latest from iPad". The original stays, the drawing is added.')}</li>
        </ol>
        <p className="mt-2 text-[12.5px] text-fg-muted">{t('remote.drawHint', 'iPad and this Mac need the same iCloud Drive, and Safari on the iPad must save downloads to iCloud Drive (iPad Settings → Apps → Safari → Downloads).')}</p>
      </div>
    </div>
  );
}
