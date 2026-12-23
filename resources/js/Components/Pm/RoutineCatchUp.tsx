import { useState } from 'react';
import { catchUp, setDayOff, type DayRecord, type RoutineState } from '@/lib/routineStore';

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Streak, day off and the last few working days. The ticks themselves are saved by routineStore. */
export default function RoutineCatchUp({ routine }: { routine: RoutineState }) {
  const [catching, setCatching] = useState<string | null>(null);
  const markCaughtUp = async (record: DayRecord) => {
    setCatching(record.day);
    await catchUp(record);
    setCatching(null);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">Past days <span className="font-medium text-slate-500">(streak: {routine.streak})</span></h3>
        <button type="button" onClick={() => setDayOff(!routine.skipped)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
          {routine.skipped ? 'Undo day off' : 'Mark today as day off'}
        </button>
      </div>
      {routine.skipped && <p className="mt-2 text-xs text-slate-500">Today is marked as a day off.</p>}
      {routine.history.length === 0 && <p className="mt-2 text-xs text-slate-500">Your earlier working days will appear here.</p>}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
        {routine.history.map((record) => (
          <div key={record.day} className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-700">{dayLabel(record.day)}</div>
            {record.skipped ? <p className="mt-1 text-xs text-slate-500">Day off</p> : record.complete ? <p className="mt-1 text-xs font-semibold text-emerald-700">Completed</p> : (
              <>
                <p className="mt-1 text-xs text-slate-500">{record.missed.length} items not ticked</p>
                <button type="button" disabled={catching === record.day || record.missed.length === 0} onClick={() => void markCaughtUp(record)} className="mt-2 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  {catching === record.day ? 'Saving…' : 'Mark caught up'}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
