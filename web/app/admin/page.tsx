'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../lib/auth';
import { ApiError, api, fmtTime, kobo, tokens } from '../../lib/api';
import {
  AlertIcon,
  CardIcon,
  ChartIcon,
  CloseIcon,
  OrdersIcon,
  RegisterIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  TagIcon,
  UserIcon,
  WasherIcon,
} from '../../components/icons';
import { Badge, Empty, ErrorBox, Skeleton, Stat } from '../../components/ui';
import { ConfirmDialog } from '../../components/confirm';
import { CounterPanel } from '../../components/counter-panel';
import { WashMoveDialog, WashRemoveDialog } from '../../components/wash-actions';
import { CAPABILITIES } from '../../lib/capabilities';

type Tab = 'overview' | 'floor' | 'counter' | 'orders' | 'customers' | 'staff' | 'catalogue' | 'settings' | 'audit' | 'payments';

const ADMIN_ROLES = ['owner', 'super_admin'];

const TABS: { id: Tab; label: string; Icon: typeof ChartIcon; hint: string }[] = [
  { id: 'overview', label: 'Overview', Icon: ChartIcon, hint: 'The whole business at a glance.' },
  { id: 'floor', label: 'Live floor', Icon: WasherIcon, hint: 'Machines, queue, and the work in motion.' },
  { id: 'counter', label: 'Counter', Icon: RegisterIcon, hint: 'Create orders, sell drinks, and take payment.' },
  { id: 'orders', label: 'Orders', Icon: OrdersIcon, hint: 'Every booking and walk-in, in one ledger.' },
  { id: 'customers', label: 'Customers', Icon: UserIcon, hint: 'Profiles, spend, and contact details.' },
  { id: 'staff', label: 'Staff', Icon: ShieldIcon, hint: 'Staff accounts and operational permissions.' },
  { id: 'catalogue', label: 'Catalogue', Icon: TagIcon, hint: 'Services, prices, washers, and dryers.' },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon, hint: 'Opening hours and business rules.' },
  { id: 'audit', label: 'Audit trail', Icon: AlertIcon, hint: 'Every sensitive action, recorded.' },
  { id: 'payments', label: 'Payments', Icon: CardIcon, hint: 'Cash, transfers, cards, and refunds.' },
];

const ORDER_STATUSES = [
  'Possible wash',
  'Ongoing',
  'Completed',
  'Missed',
  'Cancelled',
];

function dateTime(value: string | null | undefined) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-NG', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function dateOnly(value: string | null | undefined) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [overview, setOverview] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [team, setTeam] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [settingsData, setSettingsData] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [capabilityCatalog, setCapabilityCatalog] = useState<any[]>(CAPABILITIES);

  const [orderQuery, setOrderQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [orderTag, setOrderTag] = useState('');
  const [orderFrom, setOrderFrom] = useState('');
  const [orderTo, setOrderTo] = useState('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [paymentQuery, setPaymentQuery] = useState('');
  const [paymentKind, setPaymentKind] = useState('');
  const [auditQuery, setAuditQuery] = useState('');

  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [editingCustomer, setEditingCustomer] = useState<any>(null);
  const [editingTeam, setEditingTeam] = useState<any>(null);
  const [editingService, setEditingService] = useState<any>(null);
  const [deletingService, setDeletingService] = useState<any>(null);
  const [editingMachine, setEditingMachine] = useState<any>(null);
  const [deletingMachine, setDeletingMachine] = useState<any>(null);
  const [refundPayment, setRefundPayment] = useState<any>(null);
  const [machinePick, setMachinePick] = useState<Record<string, string>>({});
  const [movingWash, setMovingWash] = useState<any>(null);
  const [removingWash, setRemovingWash] = useState<any>(null);

  const allowed = Boolean(user && ADMIN_ROLES.includes(user.role || ''));
  const canWrite = user?.role === 'super_admin';

  const loadTab = useCallback(async (target: Tab, query = '') => {
    const t = tokens.get();
    if (!t) return;
    setLoading(true);
    setError('');
    try {
      if (target === 'overview' || target === 'floor') {
        setOverview(await api.get<any>('/admin/overview', t));
      } else if (target === 'orders') {
        const params = new URLSearchParams({ limit: '250' });
        if (query) params.set('q', query);
        if (orderStatus) params.set('status', orderStatus);
        if (orderTag) params.set('tag', orderTag);
        if (orderFrom) params.set('from', orderFrom);
        if (orderTo) params.set('to', orderTo);
        setOrders(await api.get<any[]>(`/admin/orders?${params.toString()}`, t));
      } else if (target === 'customers') {
        setCustomers(
          await api.get<any[]>(`/admin/customers?limit=150${query ? `&q=${encodeURIComponent(query)}` : ''}`, t),
        );
      } else if (target === 'staff') {
        const [rows, catalog] = await Promise.all([
          api.get<any[]>('/admin/team', t),
          api.get<any[]>('/admin/capabilities', t),
        ]);
        setTeam(rows);
        setCapabilityCatalog(catalog.length ? catalog : CAPABILITIES);
      } else if (target === 'catalogue') {
        const [s, m] = await Promise.all([
          api.get<any[]>('/admin/services', t),
          api.get<any[]>('/admin/machines', t),
        ]);
        setServices(s);
        setMachines(m);
      } else if (target === 'settings') {
        setSettingsData(await api.get<any>('/admin/settings', t));
      } else if (target === 'payments') {
        setPayments(
          await api.get<any[]>(
            `/admin/payments?limit=200${query ? `&q=${encodeURIComponent(query)}` : ''}`,
            t,
          ),
        );
      } else if (target === 'audit') {
        setAudit(
          await api.get<any[]>(
            `/admin/audit?limit=200${query ? `&action=${encodeURIComponent(query)}` : ''}`,
            t,
          ),
        );
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not load this view. Please try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderStatus, orderTag, orderFrom, orderTo]);

  useEffect(() => {
    if (!allowed) return;
    loadTab(tab);
  }, [allowed, tab, loadTab]);

  async function perform(
    path: string,
    body: unknown,
    method: 'post' | 'patch' | 'put' | 'delete' = 'post',
    after?: () => Promise<void> | void,
  ): Promise<any | null> {
    const t = tokens.get();
    setBusy(path);
    setError('');
    setNotice('');
    try {
      let result: any = { ok: true };
      if (method === 'post') result = await api.post(path, body, t);
      else if (method === 'patch') result = await api.patch(path, body, t);
      else if (method === 'put') result = await api.put(path, body, t);
      else result = await api.del(path, t);
      setNotice('Change saved.');
      await loadTab(tab);
      if (after) await after();
      return result ?? { ok: true };
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That change could not be saved. Please try again.');
      return null;
    } finally {
      setBusy('');
    }
  }

  async function openOrder(id: string) {
    try {
      setSelectedOrder(await api.get<any>(`/admin/orders/${id}`, tokens.get()));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not open that order. Please try again.');
    }
  }

  const current = TABS.find((item) => item.id === tab) || TABS[0];

  if (authLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="mx-auto max-w-xl py-16">
        <div className="card text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent">
            <AlertIcon className="h-7 w-7" />
          </span>
          <h1 className="display mt-5 text-3xl text-ink">Owner access only.</h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            Sign in with the store owner account to open the super admin console.
          </p>
          <Link href="/staff/login" className="btn mt-6">
            Go to staff sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rise">
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:items-start">
        <aside className="sticky top-[var(--internal-nav-height)] z-30 -mx-3 min-w-0 border-b border-line/70 bg-paper/95 px-3 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:top-[calc(var(--internal-nav-height)_+_1rem)] lg:z-auto lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 lg:flex-col lg:overflow-visible">
            {TABS.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold transition lg:w-full ${
                    active
                      ? 'bg-ink text-white'
                      : 'text-muted hover:bg-accent-soft hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="mt-4 hidden rounded-2xl border border-line bg-white p-4 lg:block">
            <div className="flex items-center gap-2 text-xs font-semibold text-muted">
              <span className="dot bg-[#38a169] live-dot" />
              Live connection
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              Data refreshes when you switch views. Use refresh for the newest numbers.
            </p>
            <button
              type="button"
              className="btn btn-ghost btn-sm mt-3 w-full"
              onClick={() => loadTab(tab)}
              disabled={loading}
            >
              {loading ? 'Refreshing...' : 'Refresh now'}
            </button>
          </div>
        </aside>

        <section className="min-w-0">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Super admin</p>
              <h1 className="display mt-2 text-3xl text-ink sm:text-4xl">{current.label}</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{current.hint}</p>
            </div>
            <div className="flex items-center gap-2">
              {overview?.store && (
                <span className="badge border border-line bg-white text-muted">
                  <span className="dot bg-[#38a169]" />
                  {overview.store.status}
                </span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => loadTab(tab)}
                disabled={loading}
              >
                {loading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <ErrorBox message={error} retry={() => loadTab(tab)} />
            </div>
          )}
          {notice && (
            <p role="status" className="mb-4 rounded-xl border border-[#bfe3d2] bg-[#eefaf3] px-4 py-3 text-sm text-[#256b47]">
              {notice}
            </p>
          )}

          {loading && !overview && tab === 'overview' ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((n) => (
                <Skeleton key={n} className="h-32" />
              ))}
            </div>
          ) : tab === 'overview' ? (
            <OverviewTab data={overview} onOpenOrder={openOrder} />
          ) : tab === 'floor' ? (
            <FloorTab
              data={overview}
              machines={overview?.machines || []}
              busy={busy}
              canWrite={canWrite}
              machinePick={machinePick}
              setMachinePick={setMachinePick}
              perform={perform}
              onOpenOrder={openOrder}
              onMove={setMovingWash}
              onRemove={setRemovingWash}
            />
          ) : tab === 'counter' ? (
            <CounterPanel />
          ) : tab === 'orders' ? (
            <OrdersTab
              rows={orders}
              query={orderQuery}
              setQuery={setOrderQuery}
              status={orderStatus}
              setStatus={setOrderStatus}
              tag={orderTag}
              setTag={setOrderTag}
              fromDate={orderFrom}
              setFromDate={setOrderFrom}
              toDate={orderTo}
              setToDate={setOrderTo}
              onSearch={() => loadTab('orders', orderQuery)}
              onOpen={openOrder}
            />
          ) : tab === 'customers' ? (
            <CustomersTab
              rows={customers}
              query={customerQuery}
              setQuery={setCustomerQuery}
              onSearch={() => loadTab('customers', customerQuery)}
              canEdit={canWrite}
              onEdit={setEditingCustomer}
            />
          ) : tab === 'staff' ? (
            <TeamTab
              rows={team}
              actorRole={user?.role || 'owner'}
              canManage={canWrite}
              onAdd={() => setEditingTeam({ new: true })}
              onEdit={setEditingTeam}
              onToggle={(member) =>
                perform(`/admin/team/${member.id}`, { is_active: !member.active }, 'patch')
              }
              busy={busy}
            />
          ) : tab === 'catalogue' ? (
            <CatalogueTab
              services={services}
              machines={machines}
              busy={busy}
              canWrite={canWrite}
              onEditService={setEditingService}
              onAddService={() => setEditingService({ new: true })}
              onDeleteService={setDeletingService}
              onEditMachine={setEditingMachine}
              onAddMachine={() => setEditingMachine({ new: true })}
              onDeleteMachine={setDeletingMachine}
              onMachineStatus={(machine, status) =>
                perform(`/admin/machines/${machine.id}`, { status, reason: 'Updated from admin' }, 'patch')
              }
            />
          ) : tab === 'settings' ? (
            <SettingsTab
              data={settingsData}
              busy={busy}
              canWrite={canWrite}
              onSave={(body) => perform('/admin/settings', body, 'put')}
              onChangePassword={(body) => perform('/auth/change-password', body)}
            />
          ) : tab === 'audit' ? (
            <AuditTab
              rows={audit}
              query={auditQuery}
              setQuery={setAuditQuery}
              onSearch={() => loadTab('audit', auditQuery)}
            />
          ) : (
            <PaymentsTab
              rows={payments}
              query={paymentQuery}
              setQuery={setPaymentQuery}
              kind={paymentKind}
              setKind={setPaymentKind}
              onSearch={() => loadTab('payments', paymentQuery)}
              onRefund={setRefundPayment}
            />
          )}
        </section>
      </div>

      {selectedOrder && (
        <OrderDialog
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          busy={busy}
          onAction={async (path, body) => {
            await perform(path, body, 'post', async () => {
              await openOrder(selectedOrder.id);
            });
          }}
        />
      )}

      {editingCustomer && (
        <CustomerDialog
          key={editingCustomer.id}
          customer={editingCustomer}
          busy={busy}
          onClose={() => setEditingCustomer(null)}
          onSave={async (body: any) => {
            await perform(`/admin/customers/${editingCustomer.id}`, body, 'patch');
            setEditingCustomer(null);
          }}
        />
      )}

      {editingTeam && (
        <TeamDialog
          key={editingTeam.id || 'new'}
          member={editingTeam}
          actorRole={user?.role || 'owner'}
          capabilities={capabilityCatalog}
          busy={busy}
          onClose={() => setEditingTeam(null)}
          onSave={async (body: any) => {
            if (editingTeam.new) {
              await perform('/admin/team', body, 'post');
            } else {
              await perform(`/admin/team/${editingTeam.id}`, body, 'patch');
            }
            setEditingTeam(null);
          }}
        />
      )}

      {editingService && (
        <ServiceDialog
          key={editingService.id || 'new-service'}
          service={editingService}
          busy={busy}
          onClose={() => setEditingService(null)}
          onSave={async (body: any) => {
            if (editingService.new) {
              await perform('/admin/services', body, 'post');
            } else {
              await perform(`/admin/services/${editingService.id}`, body, 'patch');
            }
            setEditingService(null);
          }}
        />
      )}

      {deletingService && (
        <ConfirmDialog
          open
          title={`Delete ${deletingService.name}?`}
          message="This removes the item from the public store. If it has already been sold, it is hidden instead so past orders keep their records. You can restore a hidden item with Show hidden."
          confirmLabel="Delete item"
          cancelLabel="Keep item"
          tone="danger"
          busy={Boolean(busy)}
          onCancel={() => setDeletingService(null)}
          onConfirm={async () => {
            const result = await perform(
              `/admin/services/${deletingService.id}`,
              undefined,
              'delete',
            );
            if (result) {
              setNotice(
                result.archived
                  ? 'Item removed from the store. Past orders keep its name and price.'
                  : 'Item deleted.',
              );
              setDeletingService(null);
            }
          }}
        />
      )}

      {editingMachine && (
        <MachineDialog
          key={editingMachine.id || 'new-machine'}
          machine={editingMachine}
          busy={busy}
          onClose={() => setEditingMachine(null)}
          onSave={async (body: any) => {
            if (editingMachine.new) {
              await perform('/admin/machines', body, 'post');
            } else {
              await perform(`/admin/machines/${editingMachine.id}`, body, 'patch');
            }
            setEditingMachine(null);
          }}
        />
      )}

      {deletingMachine && (
        <ConfirmDialog
          open
          title={`Remove ${deletingMachine.label}?`}
          message="This takes the machine off the floor roster. Past wash records stay, but the machine cannot be used again. A machine with work in progress cannot be removed."
          confirmLabel="Remove machine"
          cancelLabel="Keep machine"
          tone="danger"
          busy={Boolean(busy)}
          onCancel={() => setDeletingMachine(null)}
          onConfirm={async () => {
            const result = await perform(`/admin/machines/${deletingMachine.id}`, undefined, 'delete');
            if (result) setDeletingMachine(null);
          }}
        />
      )}

      {refundPayment && (
        <RefundDialog
          key={refundPayment.id}
          payment={refundPayment}
          busy={busy}
          onClose={() => setRefundPayment(null)}
          onSave={async (body: any) => {
            await perform(`/payments/${refundPayment.id}/refund`, body, 'post');
            setRefundPayment(null);
          }}
        />
      )}

      {movingWash && (
        <WashMoveDialog
          wash={movingWash}
          machines={overview?.machines || []}
          busy={Boolean(busy)}
          onClose={() => setMovingWash(null)}
          onSave={async (body) => {
            await perform(`/wash-units/${movingWash.id}/move`, body, 'post');
            setMovingWash(null);
          }}
        />
      )}

      {removingWash && (
        <WashRemoveDialog
          wash={removingWash}
          busy={Boolean(busy)}
          onClose={() => setRemovingWash(null)}
          onSave={async (body) => {
            await perform(`/wash-units/${removingWash.id}/remove`, body, 'post');
            setRemovingWash(null);
          }}
        />
      )}
    </div>
  );
}

function OverviewTab({ data, onOpenOrder }: { data: any; onOpenOrder: (id: string) => void }) {
  if (!data) return <Empty title="No overview yet" sub="Refresh to load the business snapshot." />;
  const stats = data.stats || {};
  const alerts = data.alerts || [];
  const queue = (data.who_is_washing || []).slice(0, 6);
  const machines = data.machines || [];
  const methods = Object.entries(data.payments_by_method || {});
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Collected today" value={kobo(stats.collected_kobo)} hint="Payments received today" tone="aqua" />
        <Stat label="Outstanding" value={kobo(stats.outstanding_kobo)} hint="Started washes not yet paid" tone="amber" />
        <Stat label="Orders today" value={stats.orders_today ?? 0} hint="Paid orders and walk-ins today" />
        <Stat label="Queue" value={stats.queue_units ?? 0} hint={`Today's queue · ${stats.washers_available ?? 0} washers free`} tone="rose" />
      </div>

      {alerts.length > 0 && (
        <div className="grid gap-2 md:grid-cols-2">
          {alerts.slice(0, 4).map((alert: any, index: number) => (
            <div
              key={`${alert.title}-${index}`}
              className={`flex gap-3 rounded-2xl border p-4 ${
                alert.tone === 'danger'
                  ? 'border-[#e8c3bd] bg-[#fdf1ef]'
                  : 'border-[#ead9b8] bg-[#fdf7ea]'
              }`}
            >
              <AlertIcon className={`mt-0.5 h-5 w-5 shrink-0 ${alert.tone === 'danger' ? 'text-[#a44b3d]' : 'text-[#a87925]'}`} />
              <div>
                <p className="text-sm font-semibold text-ink">{alert.title}</p>
                <p className="mt-1 text-xs leading-5 text-muted">{alert.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <div className="card">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Live queue</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">Who is washing now</h2>
            </div>
            <span className="badge bg-accent-soft text-accent">{queue.length} active</span>
          </div>
          {queue.length === 0 ? (
            <p className="py-6 text-sm text-muted">No active queue units yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-clean min-w-[520px]">
                <thead>
                  <tr>
                    <th>Unit</th>
                    <th>Customer</th>
                    <th>Machine</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((row: any) => (
                    <tr key={row.id}>
                      <td className="font-semibold text-ink">{row.unit_no}</td>
                      <td>{row.customer}</td>
                      <td className="text-muted">{row.machine || '-'}</td>
                      <td><Badge status={row.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <p className="eyebrow">Payments</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Today by method</h2>
          {methods.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No confirmed payments yet today.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {methods.map(([method, amount]) => (
                <div key={method} className="flex items-center justify-between gap-3 text-sm">
                  <span className="capitalize text-muted">{method.replaceAll('_', ' ')}</span>
                  <span className="font-semibold tabular-nums text-ink">{kobo(Number(amount))}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-line pt-4 text-sm">
            <div>
              <p className="label">Customers</p>
              <p className="mt-1 font-semibold text-ink">{stats.customers_total ?? 0}</p>
            </div>
            <div>
              <p className="label">New today</p>
              <p className="mt-1 font-semibold text-ink">{stats.new_customers_today ?? 0}</p>
            </div>
            <div>
              <p className="label">Staff active</p>
              <p className="mt-1 font-semibold text-ink">{stats.active_staff ?? 0}</p>
            </div>
            <div>
              <p className="label">Dryers free</p>
              <p className="mt-1 font-semibold text-ink">{stats.dryers_available ?? 0}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
        <div className="card">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="eyebrow">Orders</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">Newest first</h2>
            </div>
            <span className="badge bg-accent-soft text-accent">{data.recent_orders?.length || 0}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="table-clean min-w-[560px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {(data.recent_orders || []).map((order: any) => (
                  <tr key={order.id}>
                    <td>
                      <button className="font-semibold text-accent hover:underline" onClick={() => onOpenOrder(order.id)}>
                        #{order.order_no}
                      </button>
                    </td>
                    <td>{order.customer}</td>
                    <td><Badge status={order.status} /></td>
                    <td className="text-right font-semibold tabular-nums">{kobo(order.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <p className="eyebrow">Audit</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Recent activity</h2>
          <div className="mt-4 space-y-3">
            {(data.activity || []).slice(0, 7).map((row: any, index: number) => (
              <div key={`${row.action}-${index}`} className="flex gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{row.action.replaceAll('.', ' ')}</p>
                  <p className="truncate text-xs text-muted">{row.actor} · {row.entity}</p>
                  <p className="text-[11px] text-muted">{dateTime(row.at)}</p>
                </div>
              </div>
            ))}
            {(data.activity || []).length === 0 && <p className="text-sm text-muted">No activity yet.</p>}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <p className="eyebrow">Floor</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Machine health</h2>
          <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
            {machines.map((machine: any) => (
              <div
                key={machine.id}
                className={`rounded-xl border p-2 text-center ${
                  machine.status === 'available'
                    ? 'border-[#c8e6d4] bg-[#f0faf4]'
                    : machine.status === 'running'
                      ? 'border-[#bfe4ec] bg-[#eef9fc]'
                      : 'border-[#e8c3bd] bg-[#fdf1ef]'
                }`}
                title={`${machine.label} · ${machine.status}`}
              >
                <p className="text-xs font-bold text-ink">{machine.label}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-muted">{machine.status}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <p className="eyebrow">Messages</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Latest notifications</h2>
          <div className="mt-4 space-y-3">
            {(data.notifications || []).slice(0, 5).map((row: any, index: number) => (
              <div key={`${row.template}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">{row.customer}</p>
                  <p className="truncate text-xs text-muted">{row.template}</p>
                </div>
                <span className="badge bg-accent-soft text-accent">{row.status}</span>
              </div>
            ))}
            {(data.notifications || []).length === 0 && <p className="text-sm text-muted">No notifications yet.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function FloorTab({
  data,
  machines,
  busy,
  canWrite,
  machinePick,
  setMachinePick,
  perform,
  onOpenOrder,
  onMove,
  onRemove,
}: {
  data: any;
  machines: any[];
  busy: string;
  canWrite: boolean;
  machinePick: Record<string, string>;
  setMachinePick: (value: Record<string, string>) => void;
  perform: (path: string, body: unknown, method?: 'post' | 'patch' | 'put', after?: () => Promise<void> | void) => Promise<void>;
  onOpenOrder: (id: string) => void;
  onMove: (wash: any) => void;
  onRemove: (wash: any) => void;
}) {
  const queue = data?.live_queue || [];
  const washers = machines.filter((m) => m.kind === 'washer' && m.status === 'available');
  const dryers = machines.filter((m) => m.kind === 'dryer' && m.status === 'available');
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Active units" value={queue.length} hint="Queued, washing, drying, or ready" tone="aqua" />
        <Stat label="Washers free" value={washers.length} hint="Ready for the next load" />
        <Stat label="Dryers free" value={dryers.length} hint="Ready for the next load" tone="amber" />
        <Stat label="Store" value={data?.store?.status || 'open'} hint={`${data?.store?.queue_opens_at || '-'} to ${data?.store?.queue_closes_at || '-'}`} tone="rose" />
      </div>

      <div className="card">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Queue control</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Move the day forward</h2>
            <p className="mt-1 text-xs text-muted">
              {canWrite
                ? 'Pick a free machine or let the console use the first one. Every action is audited.'
                : 'Only a super admin can move the floor forward. This view is read only.'}
            </p>
          </div>
          <span className="badge bg-accent-soft text-accent">{queue.length} in view</span>
        </div>
        {queue.length === 0 ? (
          <Empty title="The floor is clear" sub="New queue units will appear here as soon as they are booked." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-clean min-w-[980px]">
              <thead>
                <tr>
                  <th>Unit</th>
                  <th>Customer</th>
                  <th>Order</th>
                  <th>Machine</th>
                  <th>Status</th>
                  <th>Est. start</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((row: any) => {
                  const washerPath = `/wash-units/${row.id}/start`;
                  const dryerPath = `/wash-units/${row.id}/start-dry`;
                  const canStart = row.status === 'queued' || row.status === 'grace';
                  const canDry = row.status === 'wash_done';
                  const canReady = row.status === 'drying';
                  const canCollect = row.status === 'ready';
                  return (
                    <tr key={row.id}>
                      <td className="font-semibold text-ink">{row.unit_no}</td>
                      <td>{row.customer}</td>
                      <td>
                        {row.order_no ? (
                          <button className="text-accent hover:underline" onClick={() => onOpenOrder(row.order_id)}>
                            #{row.order_no}
                          </button>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="text-muted">{row.machine || '-'}</td>
                      <td><Badge status={row.status} /></td>
                      <td className="tabular-nums">{fmtTime(row.est_start)}</td>
                      <td>
                        {canWrite ? (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {canStart && (
                            <>
                              <select
                                className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs"
                                value={machinePick[row.id] || ''}
                                onChange={(event) =>
                                  setMachinePick({ ...machinePick, [row.id]: event.target.value })
                                }
                                aria-label={`Washer for ${row.unit_no}`}
                              >
                                <option value="">Auto</option>
                                {washers.map((m) => (
                                  <option key={m.id} value={m.id}>{m.label}</option>
                                ))}
                              </select>
                              <button
                                className="btn btn-sm !px-3 !py-1.5 !text-xs"
                                disabled={Boolean(busy) || washers.length === 0}
                                onClick={() => perform(washerPath, { machine_id: machinePick[row.id] || washers[0]?.id })}
                              >
                                Start
                              </button>
                            </>
                          )}
                          {canDry && (
                            <>
                              <select
                                className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs"
                                value={machinePick[row.id] || ''}
                                onChange={(event) =>
                                  setMachinePick({ ...machinePick, [row.id]: event.target.value })
                                }
                                aria-label={`Dryer for ${row.unit_no}`}
                              >
                                <option value="">Auto</option>
                                {dryers.map((m) => (
                                  <option key={m.id} value={m.id}>{m.label}</option>
                                ))}
                              </select>
                              <button
                                className="btn btn-sm !px-3 !py-1.5 !text-xs"
                                disabled={Boolean(busy) || dryers.length === 0}
                                onClick={() => perform(dryerPath, { machine_id: machinePick[row.id] || dryers[0]?.id })}
                              >
                                Dry
                              </button>
                            </>
                          )}
                          {canReady && (
                            <button
                              className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                              disabled={Boolean(busy)}
                              onClick={() => perform(`/wash-units/${row.id}/dry-complete`, {})}
                            >
                              Ready
                            </button>
                          )}
                          {canCollect && (
                            <button
                              className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                              disabled={Boolean(busy)}
                              onClick={() => perform(`/wash-units/${row.id}/collect`, {})}
                            >
                              Collect
                            </button>
                          )}
                          {canStart && (
                            <button
                              className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                              disabled={Boolean(busy)}
                              onClick={() => {
                                if (window.confirm(`Move ${row.unit_no} to the back of the queue?`)) {
                                  perform(`/wash-units/${row.id}/skip`, { reason: 'Moved by admin' });
                                }
                              }}
                            >
                              Skip
                            </button>
                          )}
                          {!['collected', 'cancelled'].includes(row.status) && (
                            <>
                              <button
                                className="btn btn-ghost btn-sm !px-3 !py-1.5 !text-xs"
                                disabled={Boolean(busy)}
                                onClick={() => onMove(row)}
                              >
                                Move
                              </button>
                              <button
                                className="btn btn-ghost btn-sm !border-[#e0b9b3] !px-3 !py-1.5 !text-xs !text-[#8e4338]"
                                disabled={Boolean(busy)}
                                onClick={() => onRemove(row)}
                              >
                                Remove
                              </button>
                            </>
                          )}
                        </div>
                        ) : (
                          <span className="text-xs text-muted">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {machines.map((machine: any) => (
          <div key={machine.id} className="card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-ink">{machine.label}</p>
                <p className="mt-1 text-xs uppercase tracking-wide text-muted">{machine.kind}</p>
              </div>
              <Badge status={machine.status} />
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">
              {machine.current_customer
                ? `${machine.current_customer} · ${machine.current_unit}`
                : 'No active load'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {machine.busy_until ? `Busy until ${fmtTime(machine.busy_until)}` : 'Ready now'}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function OrdersTab({
  rows,
  query,
  setQuery,
  status,
  setStatus,
  tag,
  setTag,
  fromDate,
  setFromDate,
  toDate,
  setToDate,
  onSearch,
  onOpen,
}: {
  rows: any[];
  query: string;
  setQuery: (value: string) => void;
  status: string;
  setStatus: (value: string) => void;
  tag: string;
  setTag: (value: string) => void;
  fromDate: string;
  setFromDate: (value: string) => void;
  toDate: string;
  setToDate: (value: string) => void;
  onSearch: () => void;
  onOpen: (id: string) => void;
}) {
  const shown = useMemo(
    () => rows.filter((row) => !status || row.display_status === status),
    [rows, status],
  );
  return (
    <div className="space-y-4">
      <div className="card space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="input pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && onSearch()}
              placeholder="Search order number, name, phone, or email"
            />
          </div>
          <select className="input sm:w-48" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select className="input sm:w-36" value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">All types</option>
            <option value="SS">SS (Self-service)</option>
            <option value="DO">DO (Drop-off)</option>
          </select>
          <button className="btn" onClick={onSearch}>Search</button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>From</span>
          <input type="date" className="input !w-40 !py-2 !text-xs" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <span>To</span>
          <input type="date" className="input !w-40 !py-2 !text-xs" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          {(fromDate || toDate) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFromDate(''); setToDate(''); }}>
              Back to today
            </button>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty title="No orders found" sub="Try a different search or status filter." />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[960px]">
            <thead>
              <tr>
                <th className="pl-5">Order</th>
                <th>Type</th>
                <th>Customer</th>
                <th>Channel</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="text-right">Total</th>
                <th className="text-right">Balance</th>
                <th className="text-right pr-5">Created</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} className="cursor-pointer hover:bg-accent-soft/40" onClick={() => onOpen(row.id)}>
                  <td className="pl-5 font-semibold text-accent">#{row.order_no}</td>
                  <td><span className="badge bg-accent-soft text-accent">{row.tag || 'SS'}</span></td>
                  <td>
                    <p className="font-semibold text-ink">{row.customer}</p>
                    <p className="text-xs text-muted">{row.phone || row.email || '-'}</p>
                  </td>
                  <td className="text-muted">{row.channel_label || 'Walk-in'}</td>
                  <td><Badge status={row.display_status}>{row.display_status}</Badge></td>
                  <td><Badge status={row.payment_status === 'paid' ? 'paid' : 'unpaid'}>{row.payment_status === 'paid' ? 'Paid' : 'Unpaid'}</Badge></td>
                  <td className="text-right font-semibold tabular-nums">{kobo(row.total)}</td>
                  <td className="text-right tabular-nums">{kobo(row.balance)}</td>
                  <td className="text-right pr-5 text-xs text-muted">{dateTime(row.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CustomersTab({
  rows,
  query,
  setQuery,
  onSearch,
  canEdit,
  onEdit,
}: {
  rows: any[];
  query: string;
  setQuery: (value: string) => void;
  onSearch: () => void;
  canEdit: boolean;
  onEdit: (customer: any) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="input pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && onSearch()}
              placeholder="Search name, phone, email, or customer code"
            />
          </div>
          <button className="btn" onClick={onSearch}>Search</button>
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty title="No customers found" sub="Try another search, or register a customer at the counter." />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[780px]">
            <thead>
              <tr>
                <th className="pl-5">Customer</th>
                <th>Contact</th>
                <th>Segment</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Spend</th>
                <th>Last order</th>
                <th className="text-right pr-5">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="pl-5">
                    <p className="font-semibold text-ink">{row.name}</p>
                    <p className="text-xs text-muted">{row.customer_code}</p>
                  </td>
                  <td>
                    <p className="text-sm">{row.phone || '-'}</p>
                    <p className="text-xs text-muted">{row.email || 'No email'}</p>
                  </td>
                  <td><span className="badge bg-accent-soft capitalize text-accent">{row.segment}</span></td>
                  <td className="text-right tabular-nums">{row.orders}</td>
                  <td className="text-right font-semibold tabular-nums">{kobo(row.spend)}</td>
                  <td className="text-xs text-muted">{row.last_order_at ? dateOnly(row.last_order_at) : 'Never'}</td>
                  <td className="text-right pr-5">
                    {canEdit ? (
                      <button className="btn btn-ghost btn-sm" onClick={() => onEdit(row)}>Edit</button>
                    ) : (
                      <span className="text-xs text-muted">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TeamTab({
  rows,
  actorRole,
  canManage,
  onAdd,
  onEdit,
  onToggle,
  busy,
}: {
  rows: any[];
  actorRole: string;
  canManage: boolean;
  onAdd: () => void;
  onEdit: (member: any) => void;
  onToggle: (member: any) => void;
  busy: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {rows.filter((row) => row.active).length} active accounts. Only a super admin can add staff and choose exactly what each person can do.
        </p>
        {canManage && <button className="btn" onClick={onAdd}>Add Staff</button>}
      </div>
      {rows.length === 0 ? (
        <Empty title="No staff accounts yet" sub="Add the first staff account and choose their permissions." />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[820px]">
            <thead>
              <tr>
                <th className="pl-5">Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Access</th>
                <th>Status</th>
                <th>PIN</th>
                <th className="text-right pr-5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="pl-5 font-semibold text-ink">{row.name || 'Staff member'}</td>
                  <td className="text-muted">{row.email}</td>
                  <td>
                    <span className="badge bg-accent-soft capitalize text-accent">
                      {row.role.replaceAll('_', ' ')}
                    </span>
                  </td>
                  <td className="text-xs text-muted">
                    {row.full_access
                      ? 'Full access'
                      : `${(row.capabilities || []).length} of 8 permissions`}
                  </td>
                  <td>
                    <span className={`badge ${row.active ? 'bg-[#e5f5e9] text-[#2d6b43]' : 'bg-[#f4e7e5] text-[#8e4338]'}`}>
                      {row.active ? 'Active' : 'Paused'}
                    </span>
                  </td>
                  <td className="text-muted">{row.has_pin ? 'Set' : 'None'}</td>
                  <td className="text-right pr-5">
                    {canManage ? (
                      <div className="flex justify-end gap-1.5">
                        <button className="btn btn-ghost btn-sm" onClick={() => onEdit(row)}>Edit</button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={Boolean(busy)}
                          onClick={() => onToggle(row)}
                        >
                          {row.active ? 'Pause' : 'Activate'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">
        Signed in as {actorRole.replaceAll('_', ' ')}. Passwords and PINs are hashed and never shown.
      </p>
    </div>
  );
}

function CatalogueTab({
  services,
  machines,
  busy,
  canWrite,
  onEditService,
  onAddService,
  onDeleteService,
  onEditMachine,
  onAddMachine,
  onDeleteMachine,
  onMachineStatus,
}: {
  services: any[];
  machines: any[];
  busy: string;
  canWrite: boolean;
  onEditService: (service: any) => void;
  onAddService: () => void;
  onDeleteService: (service: any) => void;
  onEditMachine: (machine: any) => void;
  onAddMachine: () => void;
  onDeleteMachine: (machine: any) => void;
  onMachineStatus: (machine: any, status: string) => void;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const hiddenCount = services.filter((service) => !service.is_active).length;
  const shown = useMemo(
    () => services.filter((service) => showHidden || service.is_active),
    [services, showHidden],
  );

  return (
    <div className="space-y-5">
      <div className="card !p-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="eyebrow">Catalogue</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Products, prices and availability</h2>
            <p className="mt-1 text-xs leading-5 text-muted">
              Active products appear in the public store. Hidden products stay out of the store.
              Only a super admin can delete an item.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hiddenCount > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowHidden((value) => !value)}
              >
                {showHidden ? 'Hide hidden' : `Show hidden (${hiddenCount})`}
              </button>
            )}
            {canWrite && (
              <button className="btn btn-ghost btn-sm" onClick={onAddService}>
                Add item
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="table-clean min-w-[680px]">
            <thead>
              <tr>
                <th className="pl-5">Item</th>
                <th>Type</th>
                <th>Status</th>
                <th className="text-right">Price</th>
                <th className="text-right pr-5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-muted">
                    No items to show. Add an item or show hidden products.
                  </td>
                </tr>
              ) : (
                shown.map((service) => (
                  <tr key={service.id}>
                    <td className="pl-5 font-semibold text-ink">{service.name}</td>
                    <td className="capitalize text-muted">{service.kind.replaceAll('_', ' ')}</td>
                    <td>
                      <span className={`badge ${service.is_active ? 'bg-[#e5f5e9] text-[#2d6b43]' : 'bg-[#f4e7e5] text-[#8e4338]'}`}>
                        {service.is_active ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td className="text-right font-semibold tabular-nums">{kobo(service.unit_price)}</td>
                    <td className="pr-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canWrite ? (
                          <>
                            <button className="btn btn-ghost btn-sm" onClick={() => onEditService(service)}>
                              Edit
                            </button>
                            {['self_service_wash', 'dropoff_wash'].includes(service.kind) ? (
                              <span
                                className="px-2 text-[11px] text-muted"
                                title="Booking services cannot be deleted because the wash flow depends on them."
                              >
                                Used by booking
                              </span>
                            ) : (
                              <button
                                className="btn btn-ghost btn-sm !text-[#8d3f36]"
                                onClick={() => onDeleteService(service)}
                              >
                                Delete
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted">View only</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card !p-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="eyebrow">Machines</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">The floor roster</h2>
          </div>
          {canWrite && <button className="btn btn-ghost btn-sm" onClick={onAddMachine}>Add machine</button>}
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {machines.map((machine) => (
            <div key={machine.id} className="rounded-2xl border border-line bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-ink">{machine.label}</p>
                  <p className="text-xs uppercase tracking-wide text-muted">{machine.kind}</p>
                </div>
                <Badge status={machine.status} />
              </div>
              <p className="mt-3 text-xs text-muted">
                {machine.current_customer ? `${machine.current_customer} · ${machine.current_unit}` : 'No active load'}
              </p>
              {canWrite ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <select
                    className="input !py-2 !text-xs"
                    value={machine.status}
                    disabled={Boolean(busy)}
                    onChange={(event) => onMachineStatus(machine, event.target.value)}
                  >
                    <option value="available">Available</option>
                    <option value="running">Running</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="error">Error</option>
                  </select>
                  <button className="btn btn-ghost btn-sm shrink-0" onClick={() => onEditMachine(machine)}>
                    Edit
                  </button>
                  <button
                    className="btn btn-ghost btn-sm shrink-0 !border-[#e0b9b3] !text-[#8d3f36]"
                    disabled={Boolean(busy)}
                    onClick={() => onDeleteMachine(machine)}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted">View only</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsTab({
  data,
  busy,
  canWrite,
  onSave,
  onChangePassword,
}: {
  data: any;
  busy: string;
  canWrite: boolean;
  onSave: (body: any) => void;
  onChangePassword: (body: any) => Promise<any | null>;
}) {
  const [form, setForm] = useState<any>({
    settings: {},
    day: {},
  });
  const [passwordForm, setPasswordForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });
  useEffect(() => {
    if (data) setForm({ settings: { ...data.settings }, day: { ...data.day } });
  }, [data]);

  if (!data) return <Empty title="Settings are not loaded" sub="Refresh to try again." />;
  const setSetting = (key: string, value: string) =>
    setForm((current: any) => ({
      ...current,
      settings: { ...current.settings, [key]: value === '' ? '' : Number(value) },
    }));
  const setDay = (key: string, value: any) =>
    setForm((current: any) => ({ ...current, day: { ...current.day, [key]: value } }));
  const passwordReady =
    passwordForm.current_password.length > 0 &&
    passwordForm.new_password.length >= 8 &&
    /[A-Za-z]/.test(passwordForm.new_password) &&
    /\d/.test(passwordForm.new_password) &&
    passwordForm.new_password === passwordForm.confirm_password;

  async function submitPassword() {
    if (!passwordReady || busy) return;
    const result = await onChangePassword({
      current_password: passwordForm.current_password,
      new_password: passwordForm.new_password,
    });
    if (result) {
      setPasswordForm({ current_password: '', new_password: '', confirm_password: '' });
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <p className="eyebrow">Business rules</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Cycle timing and pricing</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <NumberField label="Wash minutes" value={form.settings.wash_minutes} disabled={!canWrite} onChange={(v) => setSetting('wash_minutes', v)} />
            <NumberField label="Dry minutes" value={form.settings.dry_minutes} disabled={!canWrite} onChange={(v) => setSetting('dry_minutes', v)} />
            <NumberField label="Grace minutes" value={form.settings.grace_minutes} disabled={!canWrite} onChange={(v) => setSetting('grace_minutes', v)} />
            <NumberField label="Max wait minutes" value={form.settings.max_wait_minutes} disabled={!canWrite} onChange={(v) => setSetting('max_wait_minutes', v)} />
            <NumberField
              label="Wash price"
              prefix="₦"
              disabled={!canWrite}
              value={
                form.settings.wash_price_kobo === '' || form.settings.wash_price_kobo == null
                  ? ''
                  : String(Number(form.settings.wash_price_kobo) / 100)
              }
              step="0.01"
              min="0"
              onChange={(v) => setSetting('wash_price_kobo', v === '' ? '' : String(Math.round(Number(v) * 100)))}
            />
            <NumberField label="Order number start" value={form.settings.order_no_start} disabled={!canWrite} onChange={(v) => setSetting('order_no_start', v)} />
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">
            Enter prices in naira. Customers see the same amount at checkout.
          </p>
        </div>

        <div className="card">
          <p className="eyebrow">Today</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Opening controls</h2>
          <div className="mt-4 space-y-3">
            <Toggle
              label="Accepting self-service bookings"
              checked={Boolean(form.day.accepting_bookings)}
              disabled={!canWrite}
              onChange={(value) => setDay('accepting_bookings', value)}
            />
            <Toggle
              label="Drop-off is open"
              checked={Boolean(form.day.dropoff_open)}
              disabled={!canWrite}
              onChange={(value) => setDay('dropoff_open', value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField label="Drop-off capacity" value={form.day.dropoff_capacity} disabled={!canWrite} onChange={(v) => setDay('dropoff_capacity', v === '' ? '' : Number(v))} />
              <div>
                <label className="label mb-1.5 block">Queue opens</label>
                <input className="input" type="time" disabled={!canWrite} value={form.day.queue_opens_at || ''} onChange={(event) => setDay('queue_opens_at', event.target.value)} />
              </div>
              <div>
                <label className="label mb-1.5 block">Queue closes</label>
                <input className="input" type="time" disabled={!canWrite} value={form.day.queue_closes_at || ''} onChange={(event) => setDay('queue_closes_at', event.target.value)} />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <p className="eyebrow">Account security</p>
        <h2 className="mt-1 text-lg font-semibold text-ink">Change your password</h2>
        <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
          Update the password for your signed-in admin account. Your current password is required.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label mb-1.5 block" htmlFor="current-password">Current password</label>
            <input
              id="current-password"
              className="input"
              type="password"
              autoComplete="current-password"
              value={passwordForm.current_password}
              onChange={(event) => setPasswordForm((current) => ({ ...current, current_password: event.target.value }))}
            />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="new-password">New password</label>
            <input
              id="new-password"
              className="input"
              type="password"
              autoComplete="new-password"
              value={passwordForm.new_password}
              onChange={(event) => setPasswordForm((current) => ({ ...current, new_password: event.target.value }))}
            />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="confirm-password">Confirm new password</label>
            <input
              id="confirm-password"
              className="input"
              type="password"
              autoComplete="new-password"
              value={passwordForm.confirm_password}
              onChange={(event) => setPasswordForm((current) => ({ ...current, confirm_password: event.target.value }))}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs leading-5 text-muted">
            Use at least 8 characters with a letter and a number.
          </p>
          <button className="btn btn-ghost btn-sm" disabled={!passwordReady || Boolean(busy)} onClick={submitPassword}>
            {busy === '/auth/change-password' ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4">
        <p className="text-xs leading-5 text-muted">
          {canWrite
            ? 'Changes apply to new queue calculations. Existing washes keep their current timing.'
            : 'Only a super admin can change prices, hours, or business rules.'}
        </p>
        {canWrite && (
          <button className="btn" disabled={Boolean(busy)} onClick={() => onSave(form)}>
            {busy ? 'Saving...' : 'Save settings'}
          </button>
        )}
      </div>
    </div>
  );
}

function AuditTab({
  rows,
  query,
  setQuery,
  onSearch,
}: {
  rows: any[];
  query: string;
  setQuery: (value: string) => void;
  onSearch: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="input pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && onSearch()}
              placeholder="Filter by action, for example order.cancel"
            />
          </div>
          <button className="btn" onClick={onSearch}>Filter</button>
        </div>
      </div>
      {rows.length === 0 ? (
        <Empty title="No audit entries" sub="Sensitive actions will appear here as the team works." />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[820px]">
            <thead>
              <tr>
                <th className="pl-5">When</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Reason</th>
                <th className="text-right pr-5">IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="pl-5 whitespace-nowrap text-xs text-muted">{dateTime(row.at)}</td>
                  <td className="text-sm">{row.actor}</td>
                  <td className="font-semibold text-ink">{row.action}</td>
                  <td className="text-xs text-muted">{row.entity || '-'}</td>
                  <td className="max-w-[240px] truncate text-xs text-muted">{row.reason || '-'}</td>
                  <td className="text-right pr-5 text-xs text-muted">{row.ip || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PaymentsTab({
  rows,
  query,
  setQuery,
  kind,
  setKind,
  onSearch,
  onRefund,
}: {
  rows: any[];
  query: string;
  setQuery: (value: string) => void;
  kind: string;
  setKind: (value: string) => void;
  onSearch: () => void;
  onRefund: (payment: any) => void;
}) {
  const shown = useMemo(() => rows.filter((row) => !kind || row.kind === kind), [rows, kind]);
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="input pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && onSearch()}
              placeholder="Search order, customer, method, or Paystack reference"
            />
          </div>
          <select className="input sm:w-44" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">All entries</option>
            <option value="payment">Payments</option>
            <option value="refund">Refunds</option>
          </select>
          <button className="btn" onClick={onSearch}>Search</button>
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty title="No payments found" sub="Cash, transfer, and card entries will appear here." />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table-clean min-w-[820px]">
            <thead>
              <tr>
                <th className="pl-5">When</th>
                <th>Order</th>
                <th>Customer</th>
                <th>Method</th>
                <th>Kind</th>
                <th className="text-right">Amount</th>
                <th className="text-right pr-5">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id}>
                  <td className="pl-5 whitespace-nowrap text-xs text-muted">{dateTime(row.paid_at)}</td>
                  <td className="font-semibold text-accent">#{row.order_no || '-'}</td>
                  <td>{row.customer}</td>
                  <td className="capitalize text-muted">{row.method.replaceAll('_', ' ')}</td>
                  <td><span className={`badge ${row.kind === 'refund' ? 'bg-[#f4e7e5] text-[#8e4338]' : 'bg-[#e5f5e9] text-[#2d6b43]'}`}>{row.kind}</span></td>
                  <td className="text-right font-semibold tabular-nums">{kobo(row.amount)}</td>
                  <td className="text-right pr-5">
                    {row.kind === 'payment' && row.status === 'confirmed' ? (
                      <button className="btn btn-ghost btn-sm" onClick={() => onRefund(row)}>Refund</button>
                    ) : (
                      <span className="text-xs text-muted">{row.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function OrderDialog({
  order,
  onClose,
  busy,
  onAction,
}: {
  order: any;
  onClose: () => void;
  busy: string;
  onAction: (path: string, body: any) => Promise<void>;
}) {
  const canCancel = !['collected', 'cancelled', 'expired'].includes(order.status);
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState('cash');
  const [payAmount, setPayAmount] = useState(order.balance > 0 ? String(order.balance / 100) : '');
  const canComplete = !['collected', 'cancelled', 'expired'].includes(order.status) && (order.units_detail || []).length > 0;
  return (
    <Dialog title={`Order #${order.order_no}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Info label="Customer" value={order.customer_detail?.name || order.customer} />
        <Info label="Contact" value={order.customer_detail?.phone || order.phone || '-'} />
        <Info label="Email" value={order.customer_detail?.email || order.email || '-'} />
        <Info label="Channel" value={order.channel?.replaceAll('_', ' ')} />
        <Info label="Status" value={<Badge status={order.status} />} />
        <Info label="Payment" value={<Badge status={order.payment_status} />} />
        <Info label="Total" value={kobo(order.total)} />
        <Info label="Balance" value={kobo(order.balance)} />
      </div>

      <div className="mt-5">
        <p className="label mb-2">Items</p>
        <div className="space-y-1.5">
          {(order.items || []).map((item: any, index: number) => (
            <div key={index} className="flex justify-between gap-3 rounded-lg bg-accent-soft/50 px-3 py-2 text-sm">
              <span>{item.name} × {item.qty}</span>
              <span className="font-semibold tabular-nums">{kobo(item.line_total)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5">
        <p className="label mb-2">Wash units</p>
        <div className="space-y-1.5">
          {(order.units_detail || []).map((unit: any) => (
            <div key={unit.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="font-semibold">{unit.unit_no}</span>
              <span className="text-xs text-muted">{unit.machine || 'No machine'}</span>
              <Badge status={unit.status} />
            </div>
          ))}
          {(order.units_detail || []).length === 0 && <p className="text-sm text-muted">No queue units yet.</p>}
        </div>
      </div>

      <div className="mt-5">
        <p className="label mb-2">Payments</p>
        <div className="space-y-1.5">
          {(order.payments || []).map((payment: any) => (
            <div key={payment.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="capitalize">{payment.method.replaceAll('_', ' ')}</span>
              <span className={`text-xs ${payment.kind === 'refund' ? 'text-[#8e4338]' : 'text-[#2d6b43]'}`}>{payment.kind}</span>
              <span className="font-semibold tabular-nums">{kobo(payment.amount)}</span>
            </div>
          ))}
          {(order.payments || []).length === 0 && <p className="text-sm text-muted">No payments recorded.</p>}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        {order.status === 'booked' && (
          <button
            className="btn btn-ghost btn-sm"
            disabled={Boolean(busy)}
            onClick={() => onAction(`/orders/${order.id}/check-in`, {})}
          >
            Check in
          </button>
        )}
        {order.balance > 0 && order.status !== 'cancelled' && (
          <button
            className="btn btn-sm"
            disabled={Boolean(busy)}
            onClick={() => setPayOpen((open) => !open)}
          >
            {payOpen ? 'Hide payment' : 'Record payment'}
          </button>
        )}
        {canComplete && (
          <button
            className="btn btn-ghost btn-sm"
            disabled={Boolean(busy)}
            onClick={() => onAction(`/orders/${order.id}/complete`, { reason: 'Customer collected the order' })}
          >
            Complete order
          </button>
        )}
        {canCancel && (
          <button
            className="btn btn-ghost btn-sm !border-[#e0b9b3] !text-[#8e4338]"
            disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm(`Cancel order #${order.order_no}? This cannot be undone.`)) {
                onAction(`/orders/${order.id}/cancel`, {});
              }
            }}
          >
            Cancel order
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
      </div>

      {payOpen && order.balance > 0 && (
        <div className="mt-4 rounded-2xl border border-line bg-paper p-4">
          <p className="label mb-2">Record a payment</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label mb-1.5 block" htmlFor="admin-pay-amount">Amount</label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-sm font-semibold text-ink">₦</span>
                <input
                  id="admin-pay-amount"
                  className="input pl-8"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={payAmount}
                  onChange={(event) => setPayAmount(event.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="label mb-1.5 block" htmlFor="admin-pay-method">Method</label>
              <select
                id="admin-pay-method"
                className="input"
                value={payMethod}
                onChange={(event) => setPayMethod(event.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="transfer">Transfer</option>
                <option value="pos">POS terminal</option>
                <option value="card">Card</option>
              </select>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">Balance on this order: {kobo(order.balance)}</p>
            <button
              className="btn btn-sm"
              disabled={Boolean(busy) || Number(payAmount) <= 0}
              onClick={async () => {
                await onAction(`/orders/${order.id}/payments`, {
                  method: payMethod,
                  amount: Math.round(Number(payAmount) * 100),
                });
                setPayOpen(false);
              }}
            >
              {busy ? 'Recording...' : 'Record payment'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function CustomerDialog({
  customer,
  busy,
  onClose,
  onSave,
}: {
  customer: any;
  busy: string;
  onClose: () => void;
  onSave: (body: any) => void;
}) {
  const [form, setForm] = useState({
    first_name: customer.first_name || '',
    last_name: customer.last_name || '',
    preferred_name: customer.preferred_name || '',
    phone: customer.phone || '',
    email: customer.email || '',
    segment: customer.segment || 'new',
  });
  return (
    <Dialog title="Edit customer" onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First name" value={form.first_name} onChange={(v) => setForm({ ...form, first_name: v })} />
        <Field label="Last name" value={form.last_name} onChange={(v) => setForm({ ...form, last_name: v })} />
        <Field label="Display name" value={form.preferred_name} onChange={(v) => setForm({ ...form, preferred_name: v })} />
        <Field label="Phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Field label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
        <div>
          <label className="label mb-1.5 block">Segment</label>
          <select className="input" value={form.segment} onChange={(event) => setForm({ ...form, segment: event.target.value })}>
            <option value="new">New</option>
            <option value="regular">Regular</option>
            <option value="vip">VIP</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => onSave(form)}>
          {busy ? 'Saving...' : 'Save customer'}
        </button>
      </div>
    </Dialog>
  );
}

function TeamDialog({
  member,
  actorRole,
  capabilities,
  busy,
  onClose,
  onSave,
}: {
  member: any;
  actorRole: string;
  capabilities: any[];
  busy: string;
  onClose: () => void;
  onSave: (body: any) => void;
}) {
  const isNew = Boolean(member.new);
  const [form, setForm] = useState({
    name: member.name || '',
    email: member.email || '',
    role: member.role || 'staff',
    password: '',
    pin: '',
    is_active: member.active ?? true,
    capabilities: Array.isArray(member.capabilities) ? member.capabilities : [],
  });
  const roles = ['staff', 'manager', 'owner'];
  if (actorRole === 'super_admin') roles.push('super_admin');
  const isStaff = form.role === 'staff';
  const allSelected = capabilities.every((item) => form.capabilities.includes(item.id));

  function toggleCapability(id: string) {
    setForm((current) => ({
      ...current,
      capabilities: current.capabilities.includes(id)
        ? current.capabilities.filter((value: string) => value !== id)
        : [...current.capabilities, id],
    }));
  }

  return (
    <Dialog title={isNew ? 'Add Staff' : `Edit ${member.name || member.email}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
        <Field label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} disabled={!isNew} />
        <div>
          <label className="label mb-1.5 block">Role</label>
          <select className="input" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} disabled={!isNew && member.id === member.self}>
            {roles.map((role) => <option key={role} value={role}>{role.replaceAll('_', ' ')}</option>)}
          </select>
        </div>
        <Field
          label={isNew ? 'Initial password' : 'New password (optional)'}
          value={form.password}
          onChange={(v) => setForm({ ...form, password: v })}
          type="password"
        />
        <Field
          label={isNew ? 'Manager PIN (optional)' : 'New PIN (optional)'}
          value={form.pin}
          onChange={(v) => setForm({ ...form, pin: v })}
          type="password"
        />
        {!isNew && (
          <div className="flex items-center gap-2 pt-6">
            <input
              id="team-active"
              type="checkbox"
              checked={form.is_active}
              onChange={(event) => setForm({ ...form, is_active: event.target.checked })}
              className="h-4 w-4 rounded border-line text-accent"
            />
            <label htmlFor="team-active" className="text-sm text-ink">Account is active</label>
          </div>
        )}
      </div>

      <div className="mt-5 rounded-2xl border border-line bg-paper p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label">Operational permissions</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              {isStaff
                ? 'Choose exactly what this staff account can do at the counter and on the floor.'
                : 'Managers, owners, and super admins always have every permission.'}
            </p>
          </div>
          {isStaff && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                setForm({
                  ...form,
                  capabilities: allSelected ? [] : capabilities.map((item) => item.id),
                })
              }
            >
              {allSelected ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>

        {isStaff ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {capabilities.map((item) => {
              const checked = form.capabilities.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                    checked ? 'border-accent bg-white' : 'border-line bg-white/60 hover:border-accent/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCapability(item.id)}
                    className="mt-0.5 h-4 w-4 rounded border-line text-accent"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{item.label}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted">{item.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#bfe3d2] bg-[#eefaf3] px-3 py-2 text-sm text-[#256b47]">
            <ShieldIcon className="h-4 w-4" />
            Full operational access included with this role.
          </div>
        )}
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-sm"
          disabled={Boolean(busy)}
          onClick={() => {
            const body: any = {
              name: form.name,
              role: form.role,
              is_active: form.is_active,
              password: form.password || undefined,
              pin: form.pin || undefined,
            };
            if (isNew) body.email = form.email;
            if (form.role === 'staff') body.capabilities = form.capabilities;
            onSave(body);
          }}
        >
          {busy ? 'Saving...' : isNew ? 'Create staff account' : 'Save staff'}
        </button>
      </div>
    </Dialog>
  );
}

function ServiceDialog({
  service,
  busy,
  onClose,
  onSave,
}: {
  service: any;
  busy: string;
  onClose: () => void;
  onSave: (body: any) => void;
}) {
  const isNew = Boolean(service.new);
  const [form, setForm] = useState({
    name: service.name || '',
    kind: service.kind || 'retail',
    price: service.unit_price != null ? String(service.unit_price / 100) : '',
    is_active: service.is_active ?? true,
  });
  const price = Number(form.price);
  const priceValid = form.price !== '' && Number.isFinite(price) && price >= 0;
  const canSave = form.name.trim().length > 0 && priceValid;
  return (
    <Dialog title={isNew ? 'Add item' : `Edit ${service.name}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Item name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
        <div>
          <label className="label mb-1.5 block">Type</label>
          <select className="input" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
            <option value="self_service_wash">Self-service wash</option>
            <option value="dropoff_wash">Drop-off wash</option>
            <option value="retail">Retail essential</option>
            <option value="drink">Drink</option>
            <option value="coffee">Coffee</option>
            <option value="other">Other product</option>
          </select>
          <p className="mt-1.5 text-[11px] leading-5 text-muted">
            Retail, drink, coffee, and other products appear in the public store.
          </p>
        </div>
        <Field
          label="Price"
          value={form.price}
          onChange={(v) => setForm({ ...form, price: v })}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          prefix="₦"
        />
        <div className="flex items-center gap-2 pt-6">
          <input
            id="service-active"
            type="checkbox"
            checked={form.is_active}
            onChange={(event) => setForm({ ...form, is_active: event.target.checked })}
            className="h-4 w-4 rounded border-line text-accent"
          />
          <label htmlFor="service-active" className="text-sm text-ink">Visible to customers</label>
        </div>
      </div>
      <p className="mt-3 text-xs leading-5 text-muted">
        Enter the amount in naira, for example 500 or 500.50.
      </p>
      {!canSave && (
        <p className="mt-2 text-xs text-[#8d3f36]">
          Add an item name and a price of zero or more before saving.
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-sm"
          disabled={Boolean(busy) || !canSave}
          onClick={() =>
            onSave({
              name: form.name.trim(),
              kind: form.kind,
              unit_price: Math.round(price * 100),
              is_active: form.is_active,
            })
          }
        >
          {busy ? 'Saving...' : isNew ? 'Add item' : 'Save item'}
        </button>
      </div>
    </Dialog>
  );
}

function MachineDialog({
  machine,
  busy,
  onClose,
  onSave,
}: {
  machine: any;
  busy: string;
  onClose: () => void;
  onSave: (body: any) => void;
}) {
  const isNew = Boolean(machine.new);
  const [form, setForm] = useState({
    label: machine.label || '',
    kind: machine.kind || 'washer',
    status: machine.status || 'available',
  });
  return (
    <Dialog title={isNew ? 'Add machine' : `Edit ${machine.label}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label" value={form.label} onChange={(v) => setForm({ ...form, label: v })} />
        <div>
          <label className="label mb-1.5 block">Kind</label>
          <select className="input" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
            <option value="washer">Washer</option>
            <option value="dryer">Dryer</option>
          </select>
        </div>
        <div>
          <label className="label mb-1.5 block">Status</label>
          <select className="input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            <option value="available">Available</option>
            <option value="running">Running</option>
            <option value="maintenance">Maintenance</option>
            <option value="error">Error</option>
          </select>
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => onSave(form)}>
          {busy ? 'Saving...' : 'Save machine'}
        </button>
      </div>
    </Dialog>
  );
}

function RefundDialog({
  payment,
  busy,
  onClose,
  onSave,
}: {
  payment: any;
  busy: string;
  onClose: () => void;
  onSave: (body: any) => void;
}) {
  const [amount, setAmount] = useState(String(payment.amount / 100));
  const [reason, setReason] = useState('');
  return (
    <Dialog title={`Refund order #${payment.order_no}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Refund amount"
          value={amount}
          onChange={setAmount}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          prefix="₦"
        />
        <div>
          <label className="label mb-1.5 block">Reason</label>
          <input className="input" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Optional note for the audit trail" />
        </div>
      </div>
      <p className="mt-3 text-xs leading-5 text-muted">
        The original payment was {kobo(payment.amount)} via {payment.method?.replaceAll('_', ' ')}.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-sm"
          disabled={Boolean(busy)}
          onClick={() => onSave({ amount: Math.round(Number(amount || 0) * 100), reason })}
        >
          {busy ? 'Refunding...' : 'Record refund'}
        </button>
      </div>
    </Dialog>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-3 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-line bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="display text-2xl text-ink">{title}</h2>
          <button className="grid h-9 w-9 place-items-center rounded-full border border-line text-muted transition hover:border-accent hover:text-accent" onClick={onClose} aria-label="Close">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-[#f8fbfb] px-3 py-2.5">
      <p className="label">{label}</p>
      <div className="mt-1 text-sm font-semibold text-ink">{value}</div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  disabled = false,
  prefix,
  inputMode,
  step,
  min,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  disabled?: boolean;
  prefix?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  step?: string;
  min?: string;
}) {
  const input = (
    <input
      className={prefix ? 'input pl-8' : 'input'}
      type={type}
      inputMode={inputMode}
      step={step}
      min={min}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  return (
    <div>
      <label className="label mb-1.5 block">{label}</label>
      {prefix ? (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-sm font-semibold text-ink">
            {prefix}
          </span>
          {input}
        </div>
      ) : (
        input
      )}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  step,
  min,
  prefix,
  disabled = false,
}: {
  label: string;
  value: any;
  onChange: (value: string) => void;
  step?: string;
  min?: string;
  prefix?: string;
  disabled?: boolean;
}) {
  const input = (
    <input
      className={prefix ? 'input pl-8' : 'input'}
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      disabled={disabled}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  return (
    <div>
      <label className="label mb-1.5 block">{label}</label>
      {prefix ? (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-sm font-semibold text-ink">
            {prefix}
          </span>
          {input}
        </div>
      ) : (
        input
      )}
    </div>
  );
}

function Toggle({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center justify-between gap-3 rounded-xl border border-line bg-[#f8fbfb] px-3 py-2.5 ${disabled ? '' : 'cursor-pointer'}`}>
      <span className="text-sm text-ink">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-line text-accent"
      />
    </label>
  );
}
