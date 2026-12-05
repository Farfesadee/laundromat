'use client';

import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, fmtTime, tokens } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { hasCapability } from '../../../lib/capabilities';
import { Badge, Empty, ErrorBox, PageHeader } from '../../../components/ui';
import { BackLink } from '../../../components/back-link';
import { WashMoveDialog, WashRemoveDialog } from '../../../components/wash-actions';

export default function StaffQueue() {
  const { user } = useAuth();
  const capabilities = user?.capabilities || [];
  const isAdmin = user?.role === 'owner' || user?.role === 'super_admin';
  const canQueue = isAdmin || hasCapability(capabilities, 'queue.manage');
  const canMove = isAdmin || hasCapability(capabilities, 'wash.move');
  const canRemove = isAdmin || hasCapability(capabilities, 'wash.remove');

  const [rows, setRows] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [moving, setMoving] = useState<any>(null);
  const [removing, setRemoving] = useState<any>(null);

  async function load() {
    const t = tokens.get();
    if (!t) { setError('Sign in as staff first.'); return; }
    try {
      const [q, m] = await Promise.all([api.get<any[]>('/queue', t), api.get<any[]>('/machines', t)]);
      setRows(q); setMachines(m); setError('');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'We could not load the queue. Please try again.'); }
  }
  useEffect(() => { load(); const id = setInterval(load, 8000); return () => clearInterval(id); }, []);

  const shown = useMemo(() => rows.filter(r => filter === 'all' || r.status === filter), [rows, filter]);
  const washers = machines.filter(m => m.kind === 'washer' && m.status === 'available');
  const dryers = machines.filter(m => m.kind === 'dryer' && m.status === 'available');

  async function act(path: string, body: any = {}) {
    setBusy(path);
    setError('');
    setNotice('');
    try {
      await api.post(path, body, tokens.get());
      setNotice('Queue updated.');
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That action did not go through. Please try again.');
    }
    setBusy('');
  }

  return (
    <div>
      <BackLink href="/staff" label="Back to overview" />
      <PageHeader
        kicker="Queue"
        title="Self-service queue"
        sub="Start washes, move a load with a reason, and keep every customer informed. Every action is audited."
        right={
          <div className="flex flex-wrap gap-1.5">
            {['all', 'queued', 'grace', 'washing', 'drying', 'ready'].map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`badge cursor-pointer capitalize ${filter === f ? '!bg-ink !text-white' : 'bg-[#eef2f3] text-muted'}`}
              >
                {f}
              </button>
            ))}
          </div>
        }
      />
      {error && <div className="mb-3"><ErrorBox message={error} retry={load} /></div>}
      {notice && (
        <p role="status" className="mb-3 rounded-xl border border-[#bfe3d2] bg-[#eefaf3] px-4 py-3 text-sm text-[#256b47]">
          {notice}
        </p>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>Free washers: <b className="text-ink">{washers.length}</b></span>
        <span>Free dryers: <b className="text-ink">{dryers.length}</b></span>
        {!canQueue && !canMove && !canRemove && (
          <span className="rounded-full bg-[#fdf1dc] px-3 py-1 font-semibold text-[#93641f]">
            Read only. Ask the owner to grant queue permissions.
          </span>
        )}
      </div>

      {shown.length === 0 ? <Empty title="Nothing here" sub="Try a different filter." /> : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[820px]">
            <thead>
              <tr>
                <th className="pl-4">#</th>
                <th>Customer</th>
                <th>Est. start</th>
                <th>Status</th>
                <th className="text-right pr-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const canStart = canQueue && ['queued', 'grace'].includes(r.status);
                const canDry = canQueue && r.status === 'wash_done';
                const canReady = canQueue && r.status === 'drying';
                const canCollect = canQueue && r.status === 'ready';
                const canSkip = canQueue && ['queued', 'grace'].includes(r.status);
                const canControl = !['collected', 'cancelled'].includes(r.status);
                return (
                  <tr key={r.id} className={r.status === 'grace' ? '!bg-[#fdf0ee]' : ''}>
                    <td className="pl-4 text-muted">{i + 1}</td>
                    <td>
                      <p className="font-semibold text-ink">{r.customer}</p>
                      <p className="text-xs text-muted">
                        {r.unit_no}
                        {r.skip_count ? ` · skipped ${r.skip_count} times` : ''}
                      </p>
                    </td>
                    <td className="tabular-nums">{fmtTime(r.est_start)}</td>
                    <td><Badge status={r.status} /></td>
                    <td className="text-right pr-4">
                      <span className="inline-flex flex-wrap justify-end gap-1.5">
                        {canStart && (
                          <>
                            <button
                              disabled={!!busy || washers.length === 0}
                              className="btn btn-sm !px-3 !py-1.5 !text-xs"
                              onClick={() => act(`/wash-units/${r.id}/start`, { machine_id: washers[0]?.id })}
                            >
                              Start
                            </button>
                            <button
                              disabled={!!busy}
                              className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                              onClick={() => {
                                if (window.confirm(`Move ${r.unit_no} to the back of the queue?`)) {
                                  act(`/wash-units/${r.id}/skip`, { reason: 'Moved to the back of the queue' });
                                }
                              }}
                            >
                              Skip
                            </button>
                          </>
                        )}
                        {canDry && (
                          <button
                            disabled={!!busy || dryers.length === 0}
                            className="btn btn-sm !px-3 !py-1.5 !text-xs"
                            onClick={() => act(`/wash-units/${r.id}/start-dry`, { machine_id: dryers[0]?.id })}
                          >
                            Dry
                          </button>
                        )}
                        {canReady && (
                          <button
                            disabled={!!busy}
                            className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                            onClick={() => act(`/wash-units/${r.id}/dry-complete`)}
                          >
                            Ready
                          </button>
                        )}
                        {canCollect && (
                          <button
                            disabled={!!busy}
                            className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                            onClick={() => act(`/wash-units/${r.id}/collect`)}
                          >
                            Collect
                          </button>
                        )}
                        {canControl && canMove && (
                          <button
                            disabled={!!busy}
                            className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                            onClick={() => setMoving(r)}
                          >
                            Move
                          </button>
                        )}
                        {canControl && canRemove && (
                          <button
                            disabled={!!busy}
                            className="btn btn-ghost btn-sm !border-[#e0b9b3] !px-3 !py-1.5 !text-xs !text-[#8e4338]"
                            onClick={() => setRemoving(r)}
                          >
                            Remove
                          </button>
                        )}
                        {!canStart && !canDry && !canReady && !canCollect && !canMove && !canRemove && (
                          <span className="text-xs text-muted">No actions</span>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {moving && (
        <WashMoveDialog
          wash={moving}
          machines={machines}
          busy={Boolean(busy)}
          onClose={() => setMoving(null)}
          onSave={async (body) => {
            await act(`/wash-units/${moving.id}/move`, body);
            setMoving(null);
          }}
        />
      )}
      {removing && (
        <WashRemoveDialog
          wash={removing}
          busy={Boolean(busy)}
          onClose={() => setRemoving(null)}
          onSave={async (body) => {
            await act(`/wash-units/${removing.id}/remove`, body);
            setRemoving(null);
          }}
        />
      )}
    </div>
  );
}
