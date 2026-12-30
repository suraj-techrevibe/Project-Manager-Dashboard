import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

/** The background sync runs every five minutes, so three missed runs means something is wrong. */
const FRESH_MINUTES = 15;

interface Props {
  lastSyncedAt: string | null;
  syncing: boolean;
  failed: string | null;
  onSync: () => void;
}

function ago(minutes: number): string {
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
}

/** Top-bar "Sync now": green when the data is fresh, amber when it is old, red when the last attempt failed. */
export default function SyncButton({ lastSyncedAt, syncing, failed, onSync }: Props) {
  const [polled, setPolled] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const seen = useRef<string | null>(null);

  // Background syncs happen without the page knowing, so ask every minute and tell the page when one has run.
  useEffect(() => {
    const load = () => {
      setNow(Date.now());
      if (document.visibilityState !== 'visible') return;
      axios.get<{ last_synced_at: string | null }>('/pm/api/sync-status').then(r => {
        const at = r.data.last_synced_at;
        if (seen.current && at && at !== seen.current) window.dispatchEvent(new CustomEvent('pm:synced'));
        seen.current = at ?? seen.current;
        setPolled(at);
      }).catch(() => {});
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const times = [lastSyncedAt, polled].filter((v): v is string => !!v).map(v => new Date(v).getTime());
  const latest = times.length ? Math.max(...times) : null;
  const minutes = latest === null ? null : Math.max(0, Math.floor((now - latest) / 60_000));
  const tone = failed ? 'bg-rose-600 hover:bg-rose-700' : minutes !== null && minutes <= FRESH_MINUTES ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-500 hover:bg-amber-600';
  const detail = failed ?? (latest === null ? 'Not synced yet' : `Last synced ${new Date(latest).toLocaleString()}`);

  return (
    <button type="button" onClick={onSync} disabled={syncing} title={detail} aria-label={`Sync now. ${detail}`}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white transition disabled:opacity-60 ${tone}`}>
      {syncing ? 'Syncing…' : <><span className="sm:hidden">Sync</span><span className="hidden sm:inline">Sync now</span></>}
      {!syncing && <span className="hidden text-xs font-normal text-white/90 md:inline">{failed ? 'failed' : minutes === null ? '' : ago(minutes)}</span>}
    </button>
  );
}
