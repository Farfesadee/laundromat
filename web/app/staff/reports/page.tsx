'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, kobo, tokens } from '../../../lib/api';
import { ErrorBox, Skeleton } from '../../../components/ui';

function HandoverCard({ item, onAccept }: { item: any; onAccept: (id: string) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <div className="border-t border-line py-3 first:border-0 first:pt-0">
      <p className="text-sm font-semibold text-ink">From {item.from_host}</p>
      <p className="mt-0.5 text-xs text-muted">{item.note}</p>
      {(item.rules || []).map((rule: string, i: number) => (
        <p key={i} className="mt-1 text-sm text-ink">{i + 1}. {rule}</p>
      ))}
      <label className="mt-3 flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
        I have ticked every handover rule
      </label>
      <button type="button" disabled={!checked} onClick={() => onAccept(item.id)} className="btn btn-sm mt-3">
        Accept handover
      </button>
    </div>
  );
}

export default function StaffReportsPage() {
  const [data, setData] = useState<any>(null);
  const [currentShift, setCurrentShift] = useState<any>(null);
  const [pending, setPending] = useState<any[]>([]);
  const [names, setNames] = useState<any[]>([]);
  const [handoverTo, setHandoverTo] = useState('');
  const [handoverNote, setHandoverNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [reports, shift, waiting, staff] = await Promise.all([
        api.get<any>('/staff/reports', tokens.get()),
        api.get<any>('/staff/shifts/current', tokens.get()),
        api.get<any[]>('/staff/shifts/handover/pending', tokens.get()),
        api.get<any[]>('/auth/staff/names'),
      ]);
      setData(reports);
      setCurrentShift(shift);
      setPending(waiting);
      setNames(staff);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <Skeleton className="h-64" />;
  if (error) return <ErrorBox message={error} retry={load} />;

  const rows = (list: any[]) => list.map((item, i) => (
    <div key={`${item.method || item.bank || item.host || i}`} className="flex justify-between border-t border-line py-3 first:border-0 first:pt-0">
      <span className="text-sm text-ink">{item.method || item.bank || item.host}</span>
      <span className="text-sm font-semibold text-ink">{kobo(item.amount_kobo)}</span>
    </div>
  ));

  async function openShift(kind: string) {
    setError('');
    try {
      await api.post('/staff/shifts/open', { kind }, tokens.get());
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the shift.');
    }
  }

  async function closeShift() {
    setError('');
    try {
      await api.post('/staff/shifts/close', { note: 'Cash checked at sign out' }, tokens.get());
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not close the shift.');
    }
  }

  return (
    <div className="rise">
      <p className="eyebrow">Reports</p>
      <h1 className="display mt-2 text-3xl text-ink">Today at a glance.</h1>
      <p className="mt-2 text-sm text-muted">Numbers from the live desk. They change as the day goes on.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Orders today', value: String(data?.orders_today ?? 0) },
          { label: 'Washes today', value: String(data?.washes_today ?? 0) },
          { label: 'Payments', value: kobo(data?.payments_kobo) },
          { label: 'Unpaid walk-ins', value: String(data?.unpaid_count ?? 0) },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-2xl border border-line bg-white p-5">
            <p className="text-sm text-muted">{label}</p>
            <p className="display mt-2 text-2xl text-ink">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold text-ink">By payment method</h2>
          <div className="mt-3">{data?.payments_by_method?.length ? rows(data.payments_by_method) : <p className="text-sm text-muted">No payments yet.</p>}</div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold text-ink">By bank</h2>
          <div className="mt-3">{data?.payments_by_bank?.length ? rows(data.payments_by_bank) : <p className="text-sm text-muted">No bank payments yet.</p>}</div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Shifts today</h2>
          <div className="mt-3">{data?.shifts?.length ? data.shifts.map((s: any) => (
            <div key={s.id} className="border-t border-line py-3 first:border-0 first:pt-0">
              <p className="text-sm font-semibold text-ink">{s.host} {s.kind}</p>
              <p className="text-xs text-muted">{s.status}, {kobo(s.amount_kobo)}</p>
            </div>
          )) : <p className="text-sm text-muted">No shifts yet.</p>}</div>
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Your shift</h2>
          {currentShift ? (
            <>
              <p className="mt-2 text-sm text-muted">{currentShift.kind} shift, opened at {currentShift.started_at}</p>
              <button type="button" onClick={closeShift} className="btn btn-ghost mt-4">Close and sign out</button>
            </>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => openShift('opening')} className="btn">Opening shift</button>
              <button type="button" onClick={() => openShift('closing')} className="btn btn-ghost">Closing shift</button>
            </div>
          )}

          <div className="mt-5 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink">Hand over to a host</p>
            <div className="mt-3 space-y-2">
              <select className="input" value={handoverTo} onChange={(e) => setHandoverTo(e.target.value)}>
                <option value="">Choose a host</option>
                {names.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
              <input className="input" placeholder="Note" value={handoverNote} onChange={(e) => setHandoverNote(e.target.value)} />
              <button
                type="button"
                disabled={!handoverTo}
                onClick={async () => {
                  try {
                    await api.post('/staff/shifts/handover', { to_host_id: handoverTo, note: handoverNote, shift_id: currentShift?.id || '' }, tokens.get());
                    setHandoverTo('');
                    setHandoverNote('');
                    await load();
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : 'Could not start the handover.');
                  }
                }}
                className="btn"
              >
                Start handover
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Waiting for you</h2>
          {pending.length ? pending.map((item) => (
            <HandoverCard
              key={item.id}
              item={item}
              onAccept={async (id) => {
                try {
                  await api.post(`/staff/shifts/handover/${id}/accept`, { rules_accepted: true }, tokens.get());
                  await load();
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : 'Could not accept the handover.');
                }
              }}
            />
          )) : <p className="mt-2 text-sm text-muted">No handovers waiting.</p>}
        </div>
      </div>
    </div>
  );
}
