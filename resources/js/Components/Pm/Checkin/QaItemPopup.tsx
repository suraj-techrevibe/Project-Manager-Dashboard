import { useEffect, useState } from 'react';
import axios from 'axios';
import ReviewPanel from '../QA/ReviewPanel';
import type { QAItem } from '../QA/types';
import type { CheckinItem } from '@/types/pmCheckin';

type Payload = { items: QAItem[]; sites: never[]; businesses: string[]; members: string[]; staff: string[]; projects: never[] };

/** The QA Center's own review panel (checks, screenshots, remarks, pass / fail, history) in a popup over the Check-in. */
export default function QaItemPopup({ item, onClose }: { item: CheckinItem; onClose: () => void }) {
  const kind = item.source === 'qa_review' ? 'task' : 'issue';
  const [data, setData] = useState<Payload | null>(null);
  const [qa, setQa] = useState<QAItem | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    axios.get<Payload>('/pm/api/qa-center')
      .then((r) => { setData(r.data); const f = r.data.items.find((i) => i.kind === kind && String(i.id) === String(item.source_id)); f ? setQa(f) : setError('This QA item no longer exists. Refresh the Check-in.'); })
      .catch(() => setError('Could not load the QA item.'));
  }, [kind, item.source_id]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="QA item" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-4xl">
        {qa && data
          ? <ReviewPanel item={qa} businesses={data.businesses} members={data.members} staff={data.staff} projects={data.projects} sites={data.sites}
              onChange={setQa} onClose={onClose} onDeleted={onClose} />
          : <div className="rounded-xl bg-white p-6 text-sm text-slate-600">{error || 'Loading…'}{error && <button type="button" onClick={onClose} className="ml-3 underline">Close</button>}</div>}
      </div>
    </div>
  );
}
