'use client';

import { useEffect, useState } from 'react';
import { ApiError, api, fmtTime, kobo, tokens } from '../../lib/api';
import { Badge, Empty, ErrorBox, PageHeader, ProgressBar, Skeleton } from '../../components/ui';
import { BackLink } from '../../components/back-link';

const STAGE_PCT: Record<string, number> = {
  queued: 10,
  grace: 15,
  washing: 45,
  wash_done: 60,
  drying: 80,
  ready: 100,
  collected: 100,
};

function formatDay(value: string | null | undefined) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function Orders() {
  const [tab, setTab] = useState<'washes' | 'orders'>('washes');
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [live, setLive] = useState(false);

  async function load() {
    const t = tokens.get();
    if (!t) {
      setLoading(false);
      setError('Sign in to see your live washes.');
      return;
    }
    try {
      setOrders(await api.get<any[]>('/me/orders', t));
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not load your orders. Please try again.');
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    let ws: WebSocket | null = null;
    try {
      const base = (process.env.NEXT_PUBLIC_WS_URL || '').replace(/\/$/, '');
      const t = tokens.get();
      if (base && t) {
        ws = new WebSocket(`${base}?token=${encodeURIComponent(t)}`);
        ws.onmessage = () => load();
        ws.onopen = () => setLive(true);
        ws.onclose = () => setLive(false);
      }
    } catch {
      // Polling remains the fallback.
    }
    return () => {
      clearInterval(id);
      try {
        ws?.close();
      } catch {
        // Nothing to clean up.
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function requeue(unitId: string) {
    setBusyId(unitId);
    setError('');
    try {
      await api.post(`/wash-units/${unitId}/requeue`, {}, tokens.get());
      setTab('washes');
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not requeue this wash. Please try again.');
    }
    setBusyId('');
  }

  const units = orders.flatMap((order) =>
    (order.units || []).map((unit: any) => ({
      ...unit,
      order_no: order.order_no,
      order_status: order.status,
    })),
  );

  return (
    <div className="mx-auto max-w-2xl">
      <BackLink href="/book" label="Back" />
      <PageHeader
        kicker="Live tracking"
        title="My bookings"
        sub="Your washes, queue place and ready time, updated live. Store orders appear under My Orders."
        right={
          <span className="badge bg-slate-900 text-white">
            <span className={`dot ${live ? 'bg-emerald-400 live-dot' : 'bg-slate-400'}`} />
            {live ? 'LIVE' : 'POLLING'}
          </span>
        }
      />
      <div className="mb-4 flex gap-2">
        {(['washes', 'orders'] as const).map((value) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={`btn flex-1 ${tab === value ? '' : '!bg-slate-200 !text-slate-600'}`}
          >
            {value === 'washes' ? 'My Washes' : 'My Orders'}
          </button>
        ))}
      </div>

      {error && <div className="mb-3"><ErrorBox message={error} retry={load} /></div>}

      {loading ? (
        <>
          <Skeleton />
          <Skeleton className="mt-2" />
        </>
      ) : tab === 'washes' ? (
        units.length === 0 ? (
          <Empty
            title="Nothing in the queue"
            sub="Book your first wash. It takes a minute."
            action={<a className="btn" href="/book">Book a wash</a>}
          />
        ) : (
          <div className="space-y-2.5">
            {units.map((unit: any) =>
              unit.status === 'missed' ? (
                <div key={`${unit.order_no}-${unit.unit_no}`} className="card rise">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-extrabold">
                      Wash {unit.unit_no}{' '}
                      <span className="font-medium text-slate-400">#{unit.order_no}</span>
                    </p>
                    <Badge status="missed">Missed</Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">Missed on {formatDay(unit.missed_at)}</p>
                  <div className="mt-3 border-t border-line pt-3">
                    <p className="font-extrabold text-ink">Your payment is safe</p>
                    <p className="mt-1 text-sm leading-6 text-muted">
                      You missed this wash, so it has left the queue. Requeue to wash today.
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
                    <div>
                      <p className="label">Paid on</p>
                      <b className="text-ink">{formatDay(unit.paid_at)}</b>
                    </div>
                    <div>
                      <p className="label">Valid for</p>
                      <b className="text-ink">1 month from payment</b>
                    </div>
                  </div>
                  {unit.can_requeue ? (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        className="btn w-full"
                        disabled={Boolean(busyId)}
                        onClick={() => requeue(unit.id)}
                      >
                        {busyId === unit.id ? 'Requeueing...' : 'Requeue for today'}
                      </button>
                      <p className="mt-2 text-xs text-muted">Nothing more to pay</p>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-muted">
                      {unit.requeue_valid_until && new Date(unit.requeue_valid_until) < new Date()
                        ? 'The 30-day requeue window for this payment has expired.'
                        : 'Requeue opens when booking opens for the day.'}
                    </p>
                  )}
                </div>
              ) : (
                <div key={`${unit.order_no}-${unit.unit_no}`} className="card rise">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-extrabold">
                      Wash {unit.unit_no}{' '}
                      <span className="font-medium text-slate-400">#{unit.order_no}</span>
                    </p>
                    <Badge status={unit.status} />
                  </div>
                  <div className="mt-2">
                    <ProgressBar value={STAGE_PCT[unit.status] ?? 5} />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="label">Start</p>
                      <b>{fmtTime(unit.est_start)}</b>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="label">Ready</p>
                      <b>{fmtTime(unit.est_ready)}</b>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="label">Order</p>
                      <b>{unit.order_status}</b>
                    </div>
                  </div>
                </div>
              ),
            )}
            {units.some((u) => u.status !== 'missed' && u.status !== 'collected') && (
              <p className="rounded-lg border border-[#e6d7c1] bg-[#f7f1e6] p-2.5 text-xs text-[#7a5a2a]">
                Arrive at least 10 minutes before your estimated turn.
              </p>
            )}
          </div>
        )
      ) : orders.length === 0 ? (
        <Empty
          title="No orders yet"
          sub="Your laundry bookings and store orders will appear here."
          action={<a className="btn" href="/store">Visit the store</a>}
        />
      ) : (
        <div className="space-y-2.5">
          {orders.map((order) => {
            const retail = order.type === 'retail';
            const items = Array.isArray(order.items) ? order.items : [];
            const itemCount = items.reduce(
              (sum: number, item: any) => sum + Number(item.qty || 0),
              0,
            );
            const washCount = (order.units || []).length;
            const summary = retail
              ? `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
              : `${washCount} wash${washCount === 1 ? '' : 'es'}`;
            return (
              <div key={order.id} className="card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-extrabold">Order #{order.order_no}</p>
                    <p className="text-xs text-slate-500">
                      {summary} | {kobo(order.total)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {retail ? 'Store order, collect at the counter' : 'Laundry order'}
                      {order.paid_at ? ` | Paid ${formatDay(order.paid_at)}` : ''}
                      {order.payment_status && order.payment_status !== 'paid'
                        ? ` | ${order.payment_status}`
                        : ''}
                    </p>
                    {retail && items.length > 0 && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                        {items.map((item: any) => `${item.qty} x ${item.name}`).join(', ')}
                      </p>
                    )}
                  </div>
                  <Badge status={order.status}>{order.status}</Badge>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
