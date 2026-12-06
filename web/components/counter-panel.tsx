'use client';

import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, kobo, tokens } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hasCapability } from '../lib/capabilities';
import { Badge, ErrorBox, Skeleton } from './ui';
import { BackLink } from './back-link';
import { PhoneField } from './phone-field';
import { BasketIcon, CheckCircleIcon, RegisterIcon, SearchIcon, WasherIcon } from './icons';

type Cart = Record<string, number>;

const PAY_METHODS = [
  { id: 'cash', label: 'Cash', disabled: true },
  { id: 'transfer', label: 'Transfer', disabled: false },
  { id: 'pos', label: 'POS terminal', disabled: false },
  { id: 'card', label: 'Card', disabled: false },
];

function productLabel(kind: string) {
  if (kind === 'coffee') return 'Coffee bar';
  if (kind === 'drink') return 'Drinks';
  return 'Shop';
}

export function CounterPanel() {
  const { user } = useAuth();
  const capabilities = user?.capabilities || [];
  const isAdmin = user?.role === 'owner' || user?.role === 'super_admin';
  const canCreate = isAdmin || hasCapability(capabilities, 'orders.create');
  const canSell = isAdmin || hasCapability(capabilities, 'pos.sell');
  const canPay = isAdmin || hasCapability(capabilities, 'payments.collect');
  const canCheckIn = isAdmin || hasCapability(capabilities, 'checkin.manage');

  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [walkIn, setWalkIn] = useState({ name: '', phone: '', email: '' });

  const [washQty, setWashQty] = useState(1);
  const [cart, setCart] = useState<Cart>({});
  const [method, setMethod] = useState('transfer');
  const [applyDiscount, setApplyDiscount] = useState(false);
  const [discountPin, setDiscountPin] = useState('');
  const [lastOrder, setLastOrder] = useState<any>(null);

  useEffect(() => {
    api
      .services()
      .then(setServices)
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const wash = services.find((item) => item.kind === 'self_service_wash');
  const products = useMemo(
    () => services.filter((item) => !['self_service_wash', 'dropoff_wash'].includes(item.kind)),
    [services],
  );
  const productGroups = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const product of products) {
      const label = productLabel(product.kind);
      groups.set(label, [...(groups.get(label) || []), product]);
    }
    return Array.from(groups.entries());
  }, [products]);

  const washTotal = (wash?.unit_price || 0) * washQty;
  const itemsTotal = products.reduce((total, product) => total + (cart[product.id] || 0) * product.unit_price, 0);
  const total = washTotal + itemsTotal;
  const hasProducts = Object.values(cart).some((qty) => qty > 0);

  function setQty(id: string, delta: number) {
    setCart((current) => {
      const next = Math.max(0, (current[id] || 0) + delta);
      return { ...current, [id]: next };
    });
  }

  async function searchCustomers() {
    const term = query.trim();
    if (!term) {
      setResults([]);
      return;
    }
    setSearching(true);
    setError('');
    try {
      const rows = await api.get<any[]>(`/customers?q=${encodeURIComponent(term)}`, tokens.get());
      setResults(rows);
      if (rows.length === 0) setNotice('No customer found. Add their name and phone below to create a walk-in order.');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not search customers. Please try again.');
    } finally {
      setSearching(false);
    }
  }

  function chooseCustomer(customer: any) {
    setSelected(customer);
    setResults([]);
    setQuery('');
  }

  function resetAfterSale() {
    setCart({});
    setWashQty(0);
    setSelected(null);
    setWalkIn({ name: '', phone: '', email: '' });
    setQuery('');
    setResults([]);
  }

  async function submit() {
    setError('');
    setNotice('');
    if (washQty <= 0 && !hasProducts) {
      setError('Add at least one wash, drink, or product before taking payment.');
      return;
    }
    if (washQty > 0 && !canCreate) {
      setError('Your account cannot create wash orders yet. Ask the owner to grant that permission.');
      return;
    }
    if (hasProducts && !canSell) {
      setError('Your account cannot sell products yet. Ask the owner to grant that permission.');
      return;
    }
    if (!selected && !walkIn.name.trim() && !walkIn.phone.trim()) {
      setError('Choose a customer or enter a name or phone for this walk-in.');
      return;
    }
    setBusy(true);
    try {
      const body: any = {
        washes: washQty,
        type: washQty > 0 ? 'self_service' : 'retail',
        channel: 'in_store',
        items: products
          .filter((product) => (cart[product.id] || 0) > 0)
          .map((product) => ({ service_id: product.id, qty: cart[product.id] })),
      };
      if (selected) {
        body.customer_id = selected.id;
      } else {
        body.preferred_name = walkIn.name.trim() || 'Walk-in';
        body.phone = walkIn.phone;
        body.email = walkIn.email;
      }
      if (applyDiscount) {
        body.apply_discount = true;
        body.discount_pin = discountPin;
      }
      const order = await api.post<any>('/orders', body, tokens.get());

      let paymentStatus = 'unpaid';
      let paidNow = 0;
      if (method !== 'pay_later' && order.total > 0) {
        if (!canPay) {
          throw new Error('Your account cannot record payments yet. The order was created unpaid.');
        }
        const payment = await api.post<any>(
          `/orders/${order.id}/payments`,
          { method, amount: order.total },
          tokens.get(),
        );
        paymentStatus = payment.payment_status || 'paid';
        paidNow = order.total;
      }

      setLastOrder({
        ...order,
        payment_status: paymentStatus,
        paid_now: paidNow,
        customer: selected?.preferred_name || selected?.first_name || walkIn.name || 'Walk-in',
        washes: washQty,
        drinks: products
          .filter((product) => (cart[product.id] || 0) > 0)
          .map((product) => `${cart[product.id]} x ${product.name}`),
      });
      setNotice(
        order.total > 0
          ? `Order #${order.order_no} is ready. ${paidNow > 0 ? 'Payment recorded.' : 'Balance is unpaid.'}`
          : `Order #${order.order_no} created.`,
      );
      resetAfterSale();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'That sale could not be completed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!isAdmin && !canCreate && !canSell) {
    return (
      <div className="card text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent-soft text-accent">
          <RegisterIcon className="h-6 w-6" />
        </span>
        <h2 className="display mt-4 text-2xl text-ink">Counter access not granted yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
          Ask the owner to grant you order, product, or payment permissions from the Staff tab in the admin console.
        </p>
        <BackLink href="/staff" label="Back to overview" />
      </div>
    );
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
      <div className="space-y-4">
        <section className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Customer</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">Who is this for?</h2>
            </div>
            {selected && (
              <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>
                Change customer
              </button>
            )}
          </div>

          {selected ? (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-accent-soft/50 px-4 py-3">
              <div>
                <p className="font-semibold text-ink">{selected.preferred_name || selected.first_name || 'Customer'}</p>
                <p className="text-xs text-muted">{selected.phone || selected.email || selected.customer_code}</p>
              </div>
              <CheckCircleIcon className="h-5 w-5 text-accent" />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    className="input pl-10"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && searchCustomers()}
                    placeholder="Search phone, name, or customer code"
                    aria-label="Search customers"
                  />
                </div>
                <button className="btn btn-ghost" onClick={searchCustomers} disabled={searching}>
                  {searching ? 'Searching...' : 'Search'}
                </button>
              </div>
              {results.length > 0 && (
                <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {results.map((customer) => (
                    <button
                      key={customer.id}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-accent-soft/50"
                      onClick={() => chooseCustomer(customer)}
                    >
                      <span>
                        <span className="block text-sm font-semibold text-ink">
                          {customer.preferred_name || customer.first_name || 'Customer'}
                        </span>
                        <span className="block text-xs text-muted">{customer.phone || customer.email || customer.customer_code}</span>
                      </span>
                      <span className="text-xs font-semibold text-accent">Use</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label mb-1.5 block" htmlFor="walkin-name">Walk-in name</label>
                  <input
                    id="walkin-name"
                    className="input"
                    value={walkIn.name}
                    onChange={(event) => setWalkIn({ ...walkIn, name: event.target.value })}
                    placeholder="Name on the order"
                  />
                </div>
                <PhoneField
                  id="walkin-phone"
                  label="Walk-in phone"
                  value={walkIn.phone}
                  onChange={(phone) => setWalkIn({ ...walkIn, phone })}
                />
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Wash</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">Add washes to the queue</h2>
            </div>
            <WasherIcon className="h-6 w-6 text-accent" />
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink">Self-service wash</p>
              <p className="text-xs text-muted">{wash ? `${kobo(wash.unit_price)} per wash` : 'Wash price unavailable'}</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                className="grid h-9 w-9 place-items-center rounded-full border border-line text-lg font-semibold text-ink disabled:opacity-40"
                onClick={() => setWashQty((value) => Math.max(0, value - 1))}
                disabled={washQty <= 0 || !canCreate}
                aria-label="Remove one wash"
              >
                -
              </button>
              <span className="w-8 text-center text-lg font-semibold tabular-nums">{washQty}</span>
              <button
                className="grid h-9 w-9 place-items-center rounded-full border border-line text-lg font-semibold text-ink disabled:opacity-40"
                onClick={() => setWashQty((value) => Math.min(20, value + 1))}
                disabled={washQty >= 20 || !canCreate}
                aria-label="Add one wash"
              >
                +
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Coffee and shop</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">Add a drink or product</h2>
            </div>
            <BasketIcon className="h-6 w-6 text-accent" />
          </div>
          {productGroups.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No products are available right now.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {productGroups.map(([label, rows]) => (
                <div key={label}>
                  <p className="label mb-2">{label}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {rows.map((product) => {
                      const qty = cart[product.id] || 0;
                      return (
                        <div
                          key={product.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                            qty > 0 ? 'border-accent bg-accent-soft/40' : 'border-line'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{product.name}</p>
                            <p className="text-xs text-muted">{kobo(product.unit_price)}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              className="grid h-8 w-8 place-items-center rounded-full border border-line text-sm font-semibold disabled:opacity-40"
                              onClick={() => setQty(product.id, -1)}
                              disabled={qty <= 0 || !canSell}
                              aria-label={`Remove one ${product.name}`}
                            >
                              -
                            </button>
                            <span className="w-5 text-center text-sm font-semibold tabular-nums">{qty}</span>
                            <button
                              className="grid h-8 w-8 place-items-center rounded-full border border-line text-sm font-semibold disabled:opacity-40"
                              onClick={() => setQty(product.id, 1)}
                              disabled={!canSell}
                              aria-label={`Add one ${product.name}`}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <aside className="card xl:sticky xl:top-28">
        <p className="eyebrow">This sale</p>
        <h2 className="mt-1 text-lg font-semibold text-ink">Order summary</h2>

        <div className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-muted">{washQty} x wash</span>
            <span className="font-semibold tabular-nums">{kobo(washTotal)}</span>
          </div>
          {products
            .filter((product) => (cart[product.id] || 0) > 0)
            .map((product) => (
              <div key={product.id} className="flex justify-between gap-3">
                <span className="text-muted">{cart[product.id]} x {product.name}</span>
                <span className="font-semibold tabular-nums">{kobo(cart[product.id] * product.unit_price)}</span>
              </div>
            ))}
          <div className="flex justify-between gap-3 border-t border-line pt-3 text-base">
            <span className="font-semibold text-ink">Total</span>
            <span className="font-semibold tabular-nums text-ink">{kobo(total)}</span>
          </div>
          {lastOrder && (lastOrder.promo_kobo > 0 || lastOrder.loyalty_kobo > 0 || lastOrder.discount > 0) && (
            <div className="mt-3 rounded-xl bg-accent-soft p-3 text-xs leading-5 text-accent">
              {lastOrder.promo_name && lastOrder.promo_kobo > 0 && (
                <p>{lastOrder.promo_name}: {kobo(lastOrder.promo_kobo)} off</p>
              )}
              {lastOrder.loyalty_kobo > 0 && (
                <p>{lastOrder.loyalty_washes} free wash{lastOrder.loyalty_washes === 1 ? '' : 'es'}: {kobo(lastOrder.loyalty_kobo)} off</p>
              )}
              {lastOrder.discount > 0 && <p>Owner discount: {kobo(lastOrder.discount)} off</p>}
            </div>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-line p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={applyDiscount}
              onChange={(e) => setApplyDiscount(e.target.checked)}
            />
            Apply discount
          </label>
          {applyDiscount && (
            <input
              className="input mt-2"
              inputMode="numeric"
              maxLength={4}
              placeholder="Owner PIN"
              value={discountPin}
              onChange={(e) => setDiscountPin(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </div>

        <div className="mt-4">
          <p className="label mb-2">Payment</p>
          <div className="grid grid-cols-2 gap-2">
            {PAY_METHODS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setMethod(option.id)}
                disabled={!canPay || option.disabled}
                title={option.disabled ? 'Cash payments are currently unavailable' : undefined}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  option.disabled
                    ? 'border-line bg-[#f5f7fb] text-muted'
                    : method === option.id
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line text-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMethod('pay_later')}
              className={`col-span-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                method === 'pay_later'
                  ? 'border-brass bg-[#fdf1dc] text-[#93641f]'
                  : 'border-line text-muted hover:text-ink'
              }`}
            >
              Pay later
            </button>
          </div>
          {!canPay && (
            <p className="mt-2 text-xs leading-5 text-muted">
              Your account can create the order but cannot record payments yet.
            </p>
          )}
        </div>

        {error && <div className="mt-4"><ErrorBox message={error} /></div>}
        {notice && (
          <p role="status" className="mt-4 rounded-xl border border-[#bfe3d2] bg-[#eefaf3] px-3 py-2 text-xs leading-5 text-[#256b47]">
            {notice}
          </p>
        )}

        <button className="btn mt-4 w-full" onClick={submit} disabled={busy || total < 0}>
          {busy ? 'Completing sale...' : method === 'pay_later' ? 'Create order' : 'Complete sale'}
        </button>
        {canCheckIn && lastOrder && (
          <p className="mt-3 text-xs leading-5 text-muted">
            Order #{lastOrder.order_no} is open. Use the queue screen to check the customer in when they arrive.
          </p>
        )}

        {lastOrder && (
          <div className="mt-4 rounded-xl border border-line bg-paper p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">Last sale</p>
              <Badge status={lastOrder.status} />
            </div>
            <p className="mt-1 text-xs text-muted">{lastOrder.customer}</p>
            <p className="mt-1 text-xs text-muted">
              #{lastOrder.order_no} · {kobo(lastOrder.total)} · {lastOrder.payment_status}
            </p>
            {lastOrder.drinks?.length > 0 && (
              <p className="mt-1 text-xs text-muted">{lastOrder.drinks.join(', ')}</p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
