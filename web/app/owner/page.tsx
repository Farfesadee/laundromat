'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { ApiError, api, kobo, tokens } from '../../lib/api';
import { ErrorBox, Skeleton } from '../../components/ui';
import {
  BasketIcon,
  ChartIcon,
  CoffeeIcon,
  SettingsIcon,
  ShieldIcon,
  TagIcon,
  TrashIcon,
  UserIcon,
  WasherIcon,
} from '../../components/icons';

type Tab = 'sales' | 'expenses' | 'stock' | 'team' | 'machines' | 'offers' | 'products';

const TABS: { id: Tab; label: string; Icon: typeof ChartIcon }[] = [
  { id: 'sales', label: 'Sales', Icon: ChartIcon },
  { id: 'expenses', label: 'Expenses', Icon: TagIcon },
  { id: 'stock', label: 'Stock', Icon: BasketIcon },
  { id: 'team', label: 'Team', Icon: UserIcon },
  { id: 'machines', label: 'Machines', Icon: WasherIcon },
  { id: 'offers', label: 'Offers', Icon: CoffeeIcon },
  { id: 'products', label: 'Products', Icon: SettingsIcon },
];

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function dateLabel(value: string | null | undefined) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-NG', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function Card({ title, hint, children }: { title?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      {title && <h3 className="text-base font-semibold text-ink">{title}</h3>}
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      <div className={title || hint ? 'mt-4' : ''}>{children}</div>
    </div>
  );
}

function Stat({ label, value, foot, dark = false }: { label: string; value: string; foot?: string; dark?: boolean }) {
  return (
    <div className={`rounded-2xl border p-5 ${dark ? 'border-ink bg-ink' : 'border-line bg-white'}`}>
      <p className={`text-sm ${dark ? 'text-white/60' : 'text-muted'}`}>{label}</p>
      <p className={`display mt-2 text-2xl ${dark ? 'text-white' : 'text-ink'}`}>{value}</p>
      {foot && <p className={`mt-1 text-xs ${dark ? 'text-white/60' : 'text-muted'}`}>{foot}</p>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm leading-6 text-muted">{children}</p>;
}

const SALES_TYPES = [
  { key: 'wash_kobo', label: 'Self-service', color: '#004fce' },
  { key: 'dropoff_kobo', label: 'Drop-off', color: '#ff7111' },
  { key: 'coffee_kobo', label: 'Coffee', color: '#149e6b' },
  { key: 'other_kobo', label: 'Other items', color: '#8b5cf6' },
];

function Bars({ rows, label }: { rows: any[]; label: (row: any) => string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.total_kobo || 0)));
  if (!rows.length) return <Empty>No sales in this period.</Empty>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3 text-[11px] text-muted">
        {SALES_TYPES.map((t) => (
          <span key={t.key} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: t.color }} />
            {t.label}
          </span>
        ))}
      </div>
      <div className="flex h-56 items-end gap-1.5 overflow-x-auto pb-2">
        {rows.map((row, i) => {
          const total = Number(row.total_kobo || 0);
          const height = Math.max(3, (total / max) * 180);
          return (
            <div key={`${label(row)}-${i}`} className="flex min-w-[34px] flex-1 flex-col items-center justify-end gap-2">
              <div
                className="flex w-full flex-col-reverse overflow-hidden rounded-t-lg"
                style={{ height: `${height}px` }}
                title={`${label(row)}: ${kobo(total)}`}
              >
                {SALES_TYPES.map((t) => {
                  const v = Number(row[t.key] || 0);
                  return v > 0 ? (
                    <div key={t.key} style={{ background: t.color, height: `${(v / Math.max(1, total)) * height}px` }} />
                  ) : null;
                })}
              </div>
              <span className="text-[10px] text-muted">{label(row)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Row({ title, sub, right }: { title: string; sub?: string; right?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line py-3 first:border-0 first:pt-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        {sub && <p className="mt-0.5 text-xs leading-5 text-muted">{sub}</p>}
      </div>
      {right && <span className="shrink-0 text-sm font-semibold text-ink">{right}</span>}
    </div>
  );
}

export default function OwnerPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<Tab>('sales');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [sales, setSales] = useState<any>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [washTarget, setWashTarget] = useState('20');
  const [savingTarget, setSavingTarget] = useState(false);
  const [expenses, setExpenses] = useState<any>(null);
  const [expenseMonth, setExpenseMonth] = useState(new Date().getMonth() + 1);
  const [expenseYear, setExpenseYear] = useState(new Date().getFullYear());
  const [stock, setStock] = useState<any>(null);
  const [team, setTeam] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [care, setCare] = useState<any[]>([]);
  const [offers, setOffers] = useState<any>(null);
  const [hours, setHours] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [priceLog, setPriceLog] = useState<any[]>([]);

  const [expenseForm, setExpenseForm] = useState({ category: '', amount: '', note: '' });
  const [stockForm, setStockForm] = useState({ name: '', unit: 'sachet', units_per_case: '60', reorder_cases: '4', counted_by: 'wash', sale_price: '' });
  const [promoForm, setPromoForm] = useState({ name: '', percent: '10', starts_at: '', ends_at: '', applies_to: 'self_service' });
  const [careForm, setCareForm] = useState({ machine_id: '', kind: 'Drum and door seal', note: '' });
  const [staffForm, setStaffForm] = useState({ name: '', email: '', phone: '', password: '', pin: '' });
  const [ruleText, setRuleText] = useState('');
  const [news, setNews] = useState({ subject: '', message: '' });

  const allowed = Boolean(user && (user.role === 'owner' || user.role === 'super_admin'));
  const isSuper = user?.role === 'super_admin';

  const load = useCallback(async (target: Tab) => {
    const token = tokens.get();
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      if (target === 'sales') {
        const params = new URLSearchParams();
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);
        setSales(await api.get(`/owner/sales${params.toString() ? `?${params}` : ''}`, token));
      } else if (target === 'expenses') {
        setExpenses(await api.get(`/owner/expenses?month=${expenseMonth}&year=${expenseYear}`, token));
      } else if (target === 'stock') {
        setStock(await api.get('/owner/stock', token));
      } else if (target === 'team') {
        const [people, config] = await Promise.all([
          api.get<any[]>('/admin/team', token),
          api.get<any>('/owner/offers', token),
        ]);
        setTeam(people);
        setOffers(config);
      } else if (target === 'machines') {
        const [list, history] = await Promise.all([
          api.get<any[]>('/admin/machines', token),
          api.get<any[]>('/owner/machines/care', token),
        ]);
        setMachines(list);
        setCare(history);
      } else if (target === 'offers') {
        const [config, schedule] = await Promise.all([
          api.get<any>('/owner/offers', token),
          api.get<{ days: any[] }>('/owner/hours', token),
        ]);
        setOffers(config);
        setHours(schedule.days || []);
      } else if (target === 'products') {
        const [list, log] = await Promise.all([
          api.get<any[]>('/admin/services', token),
          api.get<any[]>('/owner/products/price-log', token),
        ]);
        setServices(list);
        setPriceLog(log);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this section.');
    } finally {
      setLoading(false);
    }
  }, [expenseMonth, expenseYear, fromDate, toDate]);

  useEffect(() => {
    if (allowed) void load(tab);
  }, [allowed, tab, load]);

  useEffect(() => {
    if (sales?.wash_target != null) setWashTarget(String(sales.wash_target));
  }, [sales?.wash_target]);

  async function saveTarget() {
    const n = Number(washTarget);
    if (!Number.isFinite(n) || n < 1) {
      setError('Enter a valid daily wash target.');
      return;
    }
    setSavingTarget(true);
    setError('');
    try {
      await api.put('/owner/wash-target', { target: Math.round(n) }, tokens.get());
      await load('sales');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the wash target.');
    }
    setSavingTarget(false);
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await load(tab);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That change did not go through.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <Skeleton className="h-64" />;
  if (!allowed) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <ShieldIcon className="mx-auto h-10 w-10 text-accent" />
        <h1 className="display mt-4 text-2xl text-ink">Owner access only</h1>
        <p className="mt-2 text-sm text-muted">Sign in with the owner account to open this page.</p>
      </div>
    );
  }

  return (
    <div className="rise">
      <div className="rounded-2xl border border-line bg-white p-2">
        <div className="no-scrollbar flex gap-1 overflow-x-auto">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                tab === id ? 'bg-ink text-white' : 'text-muted hover:bg-accent-soft hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="mt-4"><ErrorBox message={error} /></div>}
      {loading && <div className="mt-4"><Skeleton className="h-64" /></div>}

      {!loading && tab === 'sales' && (() => {
        const hasRange = Boolean(sales?.has_range);
        const period = sales?.period || {};
        const types = sales?.today_type || {};
        const groups = sales?.washes_right_now || {};
        const targetRows = hasRange
          ? [{ label: 'Washes in this period', ...(sales?.targets?.period || {}) }]
          : [
              { label: 'Today', ...(sales?.targets?.today || {}) },
              { label: 'This month', ...(sales?.targets?.month || {}) },
              { label: 'This year', ...(sales?.targets?.year || {}) },
            ];
        const typeCols = hasRange
          ? [{ label: 'Sales', data: period.by_type || {} }]
          : [
              { label: 'Today', data: sales?.today_type || {} },
              { label: 'This month', data: sales?.month_type || {} },
              { label: 'This year', data: sales?.year_type || {} },
            ];
        const washGroups: { key: string; title: string; hint: string }[] = [
          { key: 'possible_washes', title: 'Possible washes', hint: 'Booked from home, not started yet. Paid or not paid.' },
          { key: 'unpaid_walkins', title: 'Unpaid walk-ins', hint: 'Started in the store, not paid yet.' },
          { key: 'paid_ongoing', title: 'Paid ongoing washes', hint: 'Started by staff and paid.' },
        ];
        return (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">From</span>
              <input
                type="date"
                className="input !w-40 !py-2 !text-xs"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
              />
              <span className="text-xs text-muted">To</span>
              <input
                type="date"
                className="input !w-40 !py-2 !text-xs"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
              />
              {hasRange && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFromDate(''); setToDate(''); }}>
                  Back to today
                </button>
              )}
            </div>

            {hasRange ? (
              <div className="rounded-2xl bg-accent p-5 text-white">
                <p className="text-xs font-semibold text-white/80">
                  {sales?.from} to {sales?.to}
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat label="Sales" value={kobo(period.sales_kobo)} />
                  <Stat label="Expenses" value={kobo(period.expenses_kobo)} />
                  <Stat label="Profit" value={kobo(period.profit_kobo)} />
                  <Stat
                    label="Washes"
                    value={String(period.washes?.done ?? 0)}
                    foot={`Target ${period.washes?.target ?? 0} · SS ${period.washes?.ss ?? 0}, DO ${period.washes?.do ?? 0}`}
                  />
                </div>
                <div className="mt-3 text-[11px] text-white/80">
                  Choose the same date in both boxes to see that day only, with its shifts and daily close.
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="Today so far" value={kobo(sales?.today_kobo)} dark foot={`${kobo(types.total || 0)} in sales`} />
                <Stat label="Month so far" value={kobo(sales?.month_kobo)} />
                <Stat label="Year so far" value={kobo(sales?.year_kobo)} />
                <Stat label="Profit this month" value={kobo(sales?.month_profit_kobo)} foot={`After ${kobo(sales?.month_expenses_kobo)} expenses`} />
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Washes against target" hint="Self-service (SS) and drop-off (DO) together.">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-muted" htmlFor="wash-target">My daily wash target</label>
                  <input
                    id="wash-target"
                    type="number"
                    min="1"
                    className="input !w-24 !py-2 !text-sm"
                    value={washTarget}
                    onChange={(e) => setWashTarget(e.target.value)}
                  />
                  <button type="button" className="btn btn-sm" disabled={savingTarget} onClick={saveTarget}>
                    {savingTarget ? 'Saving...' : 'Save'}
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-muted">A new target counts from today. Past days keep their old target.</p>
                <div className="mt-3 space-y-2">
                  {targetRows.map((r: any) => (
                    <div key={r.label} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper/70 px-3 py-2 text-sm">
                      <span className="font-semibold text-ink">{r.label}</span>
                      <span className="text-muted">{r.done ?? 0} of {r.target ?? 0}</span>
                    </div>
                  ))}
                  {!hasRange && <p className="text-xs text-muted">SS {sales?.targets?.today?.ss ?? 0} · DO {sales?.targets?.today?.do ?? 0} today</p>}
                </div>
              </Card>

              <Card title="Sales by type" hint="What each part of the business brought in.">
                <div className="space-y-2">
                  {typeCols.map((col) => (
                    <div key={col.label} className="rounded-xl border border-line p-3">
                      <p className="text-xs font-semibold text-muted">{col.label}</p>
                      {SALES_TYPES.map((t) => (
                        <div key={t.key} className="mt-1.5 flex items-center justify-between text-sm">
                          <span className="inline-flex items-center gap-2 text-ink">
                            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: t.color }} />
                            {t.label}
                          </span>
                          <span className="font-semibold tabular-nums text-ink">{kobo(col.data[t.key] ?? 0)}</span>
                        </div>
                      ))}
                      <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-sm font-semibold text-ink">
                        <span>Total</span>
                        <span className="tabular-nums">{kobo(col.data.total ?? 0)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <Card title="Washes right now" hint="SS is self-service, DO is drop-off. The same numbers appear on Overview and Live floor.">
              <div className="grid gap-4 md:grid-cols-3">
                {washGroups.map((g) => {
                  const bucket = groups[g.key] || { ss: 0, do: 0, total: 0, rows: [] };
                  return (
                    <div key={g.key} className="rounded-xl border border-line p-4">
                      <p className="text-sm font-semibold text-ink">{g.title}</p>
                      <p className="mt-1 text-xs leading-5 text-muted">{g.hint}</p>
                      <div className="mt-3 flex items-center gap-2">
                        <span className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-white">SS {bucket.ss}</span>
                        <span className="rounded-lg bg-brass px-2.5 py-1 text-xs font-semibold text-white">DO {bucket.do}</span>
                        <span className="ml-auto text-sm font-semibold text-ink">{bucket.total}</span>
                      </div>
                      <div className="mt-3 space-y-1.5">
                        {(bucket.rows || []).slice(0, 5).map((row: any) => (
                          <div key={row.id} className="flex items-center justify-between gap-2 text-xs text-muted">
                            <span className="truncate">{row.customer} · {row.unit_no}</span>
                            <span className="font-semibold text-ink">{row.tag}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            {hasRange ? (
              <Card
                title={(sales?.chart_daily || []).length ? 'Daily sales' : 'Monthly sales'}
                hint={sales?.single_day ? 'That day only.' : (sales?.chart_daily || []).length ? 'One day per bar for the chosen period.' : 'One month per bar for the chosen period.'}
              >
                <Bars
                  rows={sales?.chart_daily?.length ? sales.chart_daily : (sales?.chart_monthly || [])}
                  label={(r) => r.date ? String(r.date).slice(-2) : (MONTHS[Number(r.month) - 1] || String(r.month))}
                />
              </Card>
            ) : (
              <>
                <Card title="Daily sales" hint="Current month, split into self-service, drop-off, coffee and other items. Tap a bar to open that day.">
                  <Bars rows={sales?.daily || []} label={(r) => String(r.date).slice(-2)} />
                </Card>
                <Card title="Monthly sales" hint="Current year, month by month. Tap a bar to open that month.">
                  <Bars rows={sales?.monthly || []} label={(r) => MONTHS[Number(r.month) - 1] || String(r.month)} />
                </Card>
              </>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Closing check" hint="Each host checks their own money before signing out.">
                <Row title="Accounts checked at sign out" right={kobo(sales?.closing_check_kobo)} />
                <Row title="Not closed yet" right={sales?.closing_check_kobo ? 'Closed' : 'No close recorded'} />
              </Card>
              <Card title="Opening hours" hint="Start time and last wash for each day.">
                {(hours || []).slice(0, 7).map((d: any) => (
                  <Row key={d.weekday} title={d.day} sub={`Queue opens ${d.queue_opens_at}, closes ${d.closes_at}`} right={d.washes_start_at} />
                ))}
              </Card>
            </div>

            {sales?.single_day && (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Shifts" hint="Shifts recorded on this day.">
                  {(sales?.day_shifts || []).length ? sales.day_shifts.map((s: any) => (
                    <Row
                      key={s.id}
                      title={`${s.host || 'Host'} ${s.kind || ''}`}
                      sub={`${dateLabel(s.started_at)} to ${dateLabel(s.ended_at)}. ${s.note || ''}`}
                      right={`${kobo(s.amount_kobo)}${s.mismatch_kobo ? `, ${kobo(s.mismatch_kobo)} difference` : ''}`}
                    />
                  )) : <Empty>No shifts recorded for this day.</Empty>}
                </Card>
                <Card title="Daily close" hint="The closing host checks the whole day bank by bank.">
                  {(sales?.day_closes || []).length ? sales.day_closes.map((d: any) => (
                    <Row key={d.id} title={dateLabel(d.started_at)} sub={`Closed by ${d.host || 'host'}. ${d.note || ''}`} right={kobo(d.amount_kobo)} />
                  )) : <Empty>No daily close for this day.</Empty>}
                </Card>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Unpaid walk-ins">
                {(groups.unpaid_walkins?.rows || []).length ? groups.unpaid_walkins.rows.map((o: any) => (
                  <Row key={o.id} title={`${o.customer}, ${o.unit_no}`} sub={dateLabel(o.started_at)} right={o.tag} />
                )) : <Empty>Nothing unpaid.</Empty>}
              </Card>
              <Card title="Promos used">
                {(sales?.promo_uses || []).length ? sales.promo_uses.map((p: any) => (
                  <Row key={p.id} title={p.promo || 'Promo'} sub={`${p.host || 'Online'}, ${dateLabel(p.created_at)}`} right={kobo(p.amount_kobo)} />
                )) : <Empty>No promo uses yet.</Empty>}
              </Card>
              <Card title="Discounts given">
                {(sales?.discounts || []).length ? sales.discounts.map((d: any) => (
                  <Row key={d.id} title={d.reference || 'Sale'} sub={`${d.host || 'Host'}, ${d.percent || 0} percent`} right={kobo(d.amount_kobo)} />
                )) : <Empty>No discounts yet.</Empty>}
              </Card>
            </div>
          </div>
        );
      })()}

      {!loading && tab === 'expenses' && (
        <div className="mt-5 space-y-5">
          <Card title="Log an expense">
            <div className="grid gap-3 sm:grid-cols-4">
              <select className="input" value={expenseMonth} onChange={(e) => setExpenseMonth(Number(e.target.value))} aria-label="Expense month">
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <input className="input" type="number" value={expenseYear} onChange={(e) => setExpenseYear(Number(e.target.value))} aria-label="Expense year" />
              <input className="input" placeholder="Category" value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })} />
              <input className="input" type="number" placeholder="Amount in naira" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} />
              <input className="input sm:col-span-3" placeholder="Note" value={expenseForm.note} onChange={(e) => setExpenseForm({ ...expenseForm, note: e.target.value })} />
              <button
                type="button"
                disabled={busy || !expenseForm.category || !expenseForm.amount}
                onClick={() => run(async () => {
                  await api.post('/owner/expenses', {
                    month: expenseMonth,
                    year: expenseYear,
                    category: expenseForm.category.trim(),
                    amount_kobo: Math.round(Number(expenseForm.amount) * 100),
                    note: expenseForm.note.trim(),
                  }, tokens.get());
                  setExpenseForm({ category: '', amount: '', note: '' });
                })}
                className="btn"
              >
                Save expense
              </button>
            </div>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={`${MONTHS[expenseMonth - 1]} ${expenseYear} expenses`} value={kobo(expenses?.total_kobo)} />
            <Card title="By month">
              {(expenses?.by_month || []).length ? expenses.by_month.map((m: any) => (
                <Row key={`${m.year}-${m.month}`} title={`${MONTHS[Number(m.month) - 1] || m.month} ${m.year}`} right={kobo(m.total_kobo)} />
              )) : <Empty>No expenses yet.</Empty>}
            </Card>
          </div>

          <Card title={`Every expense in ${MONTHS[expenseMonth - 1]}`}>
            {(expenses?.items || []).length ? expenses.items.map((e: any) => (
              <div key={e.id} className="flex items-start justify-between gap-3 border-t border-line py-3 first:border-0 first:pt-0">
                <div>
                  <p className="text-sm font-semibold text-ink">{e.category}</p>
                  <p className="text-xs text-muted">{e.note || 'No note'}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-ink">{kobo(e.amount_kobo)}</span>
                  <button type="button" disabled={busy} onClick={() => run(() => api.del(`/owner/expenses/${e.id}`, tokens.get()))} className="text-muted transition hover:text-[#b4553f]" aria-label={`Remove ${e.category} expense`}>
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )) : <Empty>No expenses in this month.</Empty>}
          </Card>
        </div>
      )}

      {!loading && tab === 'stock' && (
        <div className="mt-5 space-y-5">
          <Card title="Waiting for you" hint="Stock changes requested by the team need your approval.">
            {(stock?.requests || []).filter((r: any) => r.status === 'pending').length ? stock.requests.filter((r: any) => r.status === 'pending').map((r: any) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-0 first:pt-0">
                <div>
                  <p className="text-sm font-semibold text-ink">{r.kind}: {r.item_name || 'Item'}</p>
                  <p className="text-xs text-muted">{r.cases} cases, requested by {r.host || 'host'}. {r.note || ''}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => run(() => api.patch(`/owner/stock/requests/${r.id}/approve`, {}, tokens.get()))} className="btn btn-sm">Approve</button>
              </div>
            )) : <Empty>Nothing waiting.</Empty>}
          </Card>

          <Card title="To order" hint="Items at or below their reorder point.">
            {(stock?.items || []).filter((i: any) => i.quantity <= (i.reorder_cases || 0) * (i.units_per_case || 1)).length
              ? stock.items.filter((i: any) => i.quantity <= (i.reorder_cases || 0) * (i.units_per_case || 1)).map((i: any) => (
                <Row key={i.id} title={i.name} sub={`${i.quantity} ${i.unit || 'units'} left`} right={`Reorder at ${i.reorder_cases} cases`} />
              ))
              : <Empty>Everything is above its reorder point.</Empty>}
          </Card>

          <Card title="Add a supply">
            <div className="grid gap-3 sm:grid-cols-3">
              <input className="input" placeholder="Name" value={stockForm.name} onChange={(e) => setStockForm({ ...stockForm, name: e.target.value })} />
              <input className="input" placeholder="Unit" value={stockForm.unit} onChange={(e) => setStockForm({ ...stockForm, unit: e.target.value })} />
              <input className="input" type="number" placeholder="Units per case" value={stockForm.units_per_case} onChange={(e) => setStockForm({ ...stockForm, units_per_case: e.target.value })} />
              <input className="input" type="number" placeholder="Reorder cases" value={stockForm.reorder_cases} onChange={(e) => setStockForm({ ...stockForm, reorder_cases: e.target.value })} />
              <select className="input" value={stockForm.counted_by} onChange={(e) => setStockForm({ ...stockForm, counted_by: e.target.value })}>
                <option value="wash">Per wash</option>
                <option value="bottle">Per bottle</option>
              </select>
              <input className="input" type="number" placeholder="Sale price in naira" value={stockForm.sale_price} onChange={(e) => setStockForm({ ...stockForm, sale_price: e.target.value })} />
              <button type="button" disabled={busy || !stockForm.name} onClick={() => run(async () => {
                await api.post('/owner/stock', {
                  name: stockForm.name.trim(),
                  unit: stockForm.unit.trim(),
                  units_per_case: Number(stockForm.units_per_case),
                  reorder_cases: Number(stockForm.reorder_cases),
                  counted_by: stockForm.counted_by,
                  sale_price_kobo: Math.round(Number(stockForm.sale_price || 0) * 100),
                }, tokens.get());
                setStockForm({ ...stockForm, name: '' });
              })} className="btn sm:col-span-3">Add supply</button>
            </div>
          </Card>

          <Card title="Everything in stock">
            {(stock?.items || []).length ? stock.items.map((i: any) => (
              <Row key={i.id} title={i.name} sub={`${i.quantity} ${i.unit || 'units'}, cases of ${i.units_per_case}, reorder at ${i.reorder_cases}`} right={i.sale_price_kobo ? kobo(i.sale_price_kobo) : ''} />
            )) : <Empty>No stock items yet.</Empty>}
          </Card>
        </div>
      )}

      {!loading && tab === 'team' && (
        <div className="mt-5 space-y-5">
          <Card title="Team members">
            {team.length ? team.map((p: any) => (
              <Row key={p.id} title={p.name || p.email} sub={`${p.role || 'staff'}, ${p.phone || 'no phone'}`} right={p.active === false ? 'Inactive' : 'Active'} />
            )) : <Empty>No team members yet.</Empty>}
          </Card>

          <Card title="Add a staff member">
            <div className="grid gap-3 sm:grid-cols-3">
              <input className="input" placeholder="Name" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} />
              <input className="input" placeholder="Email" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
              <input className="input" placeholder="Phone" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} />
              <input className="input" type="password" placeholder="Password" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} />
              <input className="input" inputMode="numeric" maxLength={4} placeholder="4-digit PIN" value={staffForm.pin} onChange={(e) => setStaffForm({ ...staffForm, pin: e.target.value.replace(/\D/g, '') })} />
              <button type="button" disabled={busy || !staffForm.name || !staffForm.email || !staffForm.password || staffForm.pin.length !== 4} onClick={() => run(async () => {
                await api.post('/admin/team', {
                  name: staffForm.name.trim(),
                  email: staffForm.email.trim(),
                  phone: staffForm.phone.trim(),
                  password: staffForm.password,
                  pin: staffForm.pin,
                }, tokens.get());
                setStaffForm({ name: '', email: '', phone: '', password: '', pin: '' });
              })} className="btn sm:col-span-3">Add staff</button>
            </div>
          </Card>

          <Card title="Free staff washes" hint="Each host gets this many washes per week. It resets on Monday.">
            <div className="flex items-center gap-3">
              <input
                className="input max-w-[8rem]"
                type="number"
                value={offers?.free_washes_per_week ?? 3}
                onChange={(e) => setOffers({ ...offers, free_washes_per_week: Number(e.target.value) })}
              />
              <button type="button" disabled={busy} onClick={() => run(() => api.put('/owner/offers', { free_washes_per_week: Number(offers?.free_washes_per_week || 0) }, tokens.get()))} className="btn">Save</button>
            </div>
          </Card>

          <Card title="Handover rules" hint="The next host ticks every rule before they accept the handover.">
            {(offers?.handover_rules || []).map((r: any, i: number) => (
              <div key={r.id || i} className="flex items-start gap-3 border-t border-line py-3 first:border-0 first:pt-0">
                <span className="text-sm font-semibold text-accent">{i + 1}.</span>
                <p className="flex-1 text-sm text-ink">{r.text}</p>
              </div>
            ))}
            <div className="mt-4 flex gap-2">
              <input className="input" placeholder="New rule" value={ruleText} onChange={(e) => setRuleText(e.target.value)} />
              <button type="button" disabled={busy || !ruleText.trim()} onClick={() => run(async () => {
                const rules = [...(offers?.handover_rules || []).map((r: any) => ({ id: r.id, text: r.text })), { text: ruleText.trim() }];
                await api.put('/owner/offers', { handover_rules: rules }, tokens.get());
                setRuleText('');
              })} className="btn">Add rule</button>
            </div>
          </Card>
        </div>
      )}

      {!loading && tab === 'machines' && (
        <div className="mt-5 space-y-5">
          <Card title="Care history">
            {care.length ? care.slice().reverse().map((c: any) => (
              <Row key={c.id} title={`${c.machine_name || 'Machine'}, ${c.kind}`} sub={`${c.host || 'Host'}, ${dateLabel(c.created_at)}. ${c.note || ''}`} />
            )) : <Empty>No care logged yet.</Empty>}
          </Card>

          <Card title="Log machine care">
            <div className="grid gap-3 sm:grid-cols-3">
              <select className="input" value={careForm.machine_id} onChange={(e) => setCareForm({ ...careForm, machine_id: e.target.value })}>
                <option value="">Choose a machine</option>
                {machines.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <select className="input" value={careForm.kind} onChange={(e) => setCareForm({ ...careForm, kind: e.target.value })}>
                {['Drum and door seal', 'Lint filter', 'Detergent drawer', 'Descaled', 'Technician service', 'Repaired', 'Other'].map((k) => <option key={k}>{k}</option>)}
              </select>
              <input className="input" placeholder="Note" value={careForm.note} onChange={(e) => setCareForm({ ...careForm, note: e.target.value })} />
              <button type="button" disabled={busy || !careForm.machine_id} onClick={() => run(async () => {
                await api.post('/owner/machines/care', { ...careForm }, tokens.get());
                setCareForm({ ...careForm, note: '' });
              })} className="btn sm:col-span-3">Save care log</button>
            </div>
          </Card>
        </div>
      )}

      {!loading && tab === 'offers' && (
        <div className="mt-5 space-y-5">
          {!isSuper && (
            <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">
              Only a super admin can change discount, promo and loyalty rules. You can view them here.
            </p>
          )}
          <Card title="Discount" hint="Staff need your PIN to apply this at the counter.">
            <div className="grid gap-3 sm:grid-cols-3">
              <input className="input" type="number" placeholder="Discount percent" value={offers?.discount_percent ?? 10} onChange={(e) => setOffers({ ...offers, discount_percent: Number(e.target.value) })} />
              <input className="input" placeholder="Discount PIN" value={offers?.discount_pin ?? ''} onChange={(e) => setOffers({ ...offers, discount_pin: e.target.value })} />
              <button type="button" disabled={busy || !isSuper} onClick={() => run(() => api.put('/owner/offers', {
                discount_percent: Number(offers?.discount_percent || 0),
                discount_pin: String(offers?.discount_pin || ''),
              }, tokens.get()))} className="btn">Save discount</button>
            </div>
          </Card>

          <Card title="Promos" hint="A running promo comes off automatically. The bigger promo wins when two overlap.">
            {(offers?.promos || []).map((p: any) => (
              <Row key={p.id} title={p.name} sub={`${p.percent} percent, ${p.applies_to}, ${p.active ? 'on' : 'off'}`} right={`${dateLabel(p.starts_at)} to ${dateLabel(p.ends_at)}`} />
            ))}
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <input className="input" placeholder="Promo name" value={promoForm.name} onChange={(e) => setPromoForm({ ...promoForm, name: e.target.value })} />
              <input className="input" type="number" placeholder="Percent off" value={promoForm.percent} onChange={(e) => setPromoForm({ ...promoForm, percent: e.target.value })} />
              <select className="input" value={promoForm.applies_to} onChange={(e) => setPromoForm({ ...promoForm, applies_to: e.target.value })}>
                {['self_service', 'dropoff', 'cafe', 'shop'].map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}
              </select>
              <input className="input" type="datetime-local" value={promoForm.starts_at} onChange={(e) => setPromoForm({ ...promoForm, starts_at: e.target.value })} />
              <input className="input" type="datetime-local" value={promoForm.ends_at} onChange={(e) => setPromoForm({ ...promoForm, ends_at: e.target.value })} />
              <button type="button" disabled={busy || !isSuper || !promoForm.name || !promoForm.starts_at || !promoForm.ends_at} onClick={() => run(async () => {
                const promos = [...(offers?.promos || []).map((p: any) => ({ id: p.id, name: p.name, percent: p.percent, starts_at: p.starts_at, ends_at: p.ends_at, applies_to: p.applies_to, active: p.active })), {
                  name: promoForm.name.trim(),
                  percent: Number(promoForm.percent),
                  starts_at: new Date(promoForm.starts_at).toISOString(),
                  ends_at: new Date(promoForm.ends_at).toISOString(),
                  applies_to: promoForm.applies_to,
                  active: true,
                }];
                await api.put('/owner/offers', { promos }, tokens.get());
                setPromoForm({ ...promoForm, name: '' });
              })} className="btn">Add promo</button>
            </div>
          </Card>

          <Card title="Loyalty milestones" hint="Free washes come off before the promo and the discount.">
            {(offers?.milestones || []).map((m: any, i: number) => (
              <Row key={m.id || i} title={`At wash ${m.wash_number}, give ${m.free_washes}`} sub={m.repeat_every ? `Then every ${m.repeat_every} washes, give ${m.repeat_free}` : undefined} />
            ))}
          </Card>

          <Card title="Send an update" hint="Goes to customers who agreed to receive news and updates.">
            <div className="grid gap-3">
              <input className="input" placeholder="Subject" value={news.subject} onChange={(e) => setNews({ ...news, subject: e.target.value })} />
              <textarea className="input min-h-24" placeholder="Message" value={news.message} onChange={(e) => setNews({ ...news, message: e.target.value })} />
              <button
                type="button"
                disabled={busy || !isSuper || !news.subject || !news.message}
                onClick={() => run(async () => {
                  await api.post('/owner/newsletter', news, tokens.get());
                  setNews({ subject: '', message: '' });
                })}
                className="btn"
              >
                Send update
              </button>
            </div>
          </Card>

          <Card title="Opening hours" hint="These times drive the queue and the hours shown on the website.">
            <div className="space-y-2">
              {hours.map((day, index) => (
                <div key={day.weekday} className="grid items-center gap-2 sm:grid-cols-[1fr_repeat(3,minmax(0,1fr))]">
                  <span className="text-sm font-semibold text-ink">{day.day}</span>
                  {(['queue_opens_at', 'washes_start_at', 'closes_at'] as const).map((key) => (
                    <input
                      key={key}
                      type="time"
                      className="input"
                      aria-label={`${day.day} ${key.replaceAll('_', ' ')}`}
                      value={day[key]}
                      onChange={(e) => {
                        const next = hours.slice();
                        next[index] = { ...day, [key]: e.target.value };
                        setHours(next);
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <button type="button" disabled={busy || !hours.length} onClick={() => run(() => api.put('/owner/hours', { days: hours }, tokens.get()))} className="btn mt-4">
              Save hours
            </button>
          </Card>
        </div>
      )}

      {!loading && tab === 'products' && (
        <div className="mt-5 space-y-5">
          <Card title="Wash prices" hint="A price change applies to new orders only.">
            {services.length ? services.filter((s: any) => String(s.kind).includes('wash')).map((s: any) => (
              <Row key={s.id} title={s.name} sub={s.kind} right={kobo(s.unit_price)} />
            )) : <Empty>No wash services yet.</Empty>}
          </Card>

          <Card title="Cafe and shop">
            {services.length ? services.filter((s: any) => !String(s.kind).includes('wash')).map((s: any) => (
              <Row key={s.id} title={s.name} sub={s.kind} right={kobo(s.unit_price)} />
            )) : <Empty>No products yet.</Empty>}
          </Card>

          <Card title="Price changes">
            {priceLog.length ? priceLog.slice().reverse().map((p: any) => (
              <Row key={p.id} title={`${p.entity_type}: ${p.entity_id}`} sub={dateLabel(p.created_at)} right={`${kobo(p.old_kobo)} to ${kobo(p.new_kobo)}`} />
            )) : <Empty>No price changes yet.</Empty>}
          </Card>
        </div>
      )}
    </div>
  );
}
