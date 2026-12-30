'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ApiError, api, kobo, tokens } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBox, Skeleton } from '../../components/ui';
import { ConfirmDialog } from '../../components/confirm';
import { PhoneField, isValidPhoneNumber } from '../../components/phone-field';
import {
  ArrowRightIcon,
  BasketIcon,
  BoxIcon,
  CardIcon,
  CheckCircleIcon,
  CoffeeIcon,
  DropIcon,
  MinusIcon,
  PlusIcon,
  StoreIcon,
  TagIcon,
  TrashIcon,
} from '../../components/icons';

type StoreItem = {
  id: string;
  kind: string;
  name: string;
  unit_price: number;
};

type CartLine = StoreItem & { qty: number };

type PaymentMethod = 'paystack' | 'monnify' | 'counter';

const CART_KEY = 'laundromat_store_cart_v1';
const MAX_QTY = 50;
const KIND_ORDER = ['coffee', 'drink', 'retail', 'other'];

const KIND_META: Record<
  string,
  { label: string; blurb: string; Icon: typeof CoffeeIcon; tone: string }
> = {
  coffee: {
    label: 'Coffee',
    blurb: 'Freshly brewed in store and ready at the counter.',
    Icon: CoffeeIcon,
    tone: 'bg-[#fdf1dc] text-[#93641f]',
  },
  drink: {
    label: 'Drinks',
    blurb: 'Chilled, sealed, and easy to carry while you wait.',
    Icon: DropIcon,
    tone: 'bg-accent-soft text-accent',
  },
  retail: {
    label: 'Essentials',
    blurb: 'Laundry supplies and useful extras for wash day.',
    Icon: BoxIcon,
    tone: 'bg-[#e6f6ed] text-[#2f7048]',
  },
  other: {
    label: 'Other',
    blurb: 'A little something extra from the counter.',
    Icon: TagIcon,
    tone: 'bg-[#eef2f3] text-[#5e7278]',
  },
};

const FALLBACK_META = {
  label: 'Product',
  blurb: 'Available at the counter.',
  Icon: StoreIcon,
  tone: 'bg-[#eef2f3] text-[#5e7278]',
};

function metaFor(kind: string) {
  return KIND_META[kind] || FALLBACK_META;
}

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `store-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function validEmail(value: string) {
  const email = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function QtyStepper({
  qty,
  label,
  onChange,
  compact = false,
}: {
  qty: number;
  label: string;
  onChange: (next: number) => void;
  compact?: boolean;
}) {
  return (
    <div className="inline-flex items-center rounded-full border border-line bg-white">
      <button
        type="button"
        onClick={() => onChange(qty - 1)}
        className={`grid place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-accent ${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        }`}
        aria-label={`Remove one ${label}`}
      >
        <MinusIcon className="h-4 w-4" />
      </button>
      <span
        className={`min-w-6 text-center text-sm font-semibold tabular-nums text-ink ${
          compact ? 'px-1' : 'px-1.5'
        }`}
        aria-live="polite"
      >
        {qty}
      </span>
      <button
        type="button"
        onClick={() => onChange(qty + 1)}
        disabled={qty >= MAX_QTY}
        className={`grid place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 ${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        }`}
        aria-label={`Add one ${label}`}
      >
        <PlusIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function StorePage() {
  const { user, loading: authLoading } = useAuth();
  const internalPreview = Boolean(
    user && ['owner', 'super_admin', 'staff', 'manager'].includes(user.role || ''),
  );
  const dashboard =
    user?.role === 'owner' || user?.role === 'super_admin' ? '/admin' : '/staff';
  const [items, setItems] = useState<StoreItem[]>([]);
  const [paymentsOnline, setPaymentsOnline] = useState(false);
  const [onlineProviders, setOnlineProviders] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartReady, setCartReady] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('counter');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [done, setDone] = useState<any>(null);

  const idempotencyKey = useRef('');
  const cartSignatureSeen = useRef('');

  async function loadCatalogue() {
    setLoading(true);
    setError('');
    const [catalogue, status] = await Promise.allSettled([
      api.storeCatalogue(),
      api.storeStatus(),
    ]);
    if (catalogue.status === 'fulfilled') {
      setItems(catalogue.value);
      setCatalogueLoaded(true);
    } else {
      setCatalogueLoaded(false);
      setError(
        catalogue.reason instanceof ApiError
          ? catalogue.reason.message
          : 'We could not load the store. Please try again.',
      );
    }
    if (status.status === 'fulfilled') {
      const providers: string[] = status.value.online_providers || (status.value.payments_online ? ['paystack'] : []);
      setPaymentsOnline(Boolean(status.value.payments_online));
      setOnlineProviders(providers);
      setMethod(
        providers.includes('paystack') ? 'paystack'
          : providers.includes('monnify') ? 'monnify' : 'counter',
      );
    } else {
      setPaymentsOnline(false);
      setOnlineProviders([]);
      setMethod('counter');
    }
    setLoading(false);
  }

  useEffect(() => {
    loadCatalogue();
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const next: Record<string, number> = {};
          for (const [id, qty] of Object.entries(parsed)) {
            const n = Math.floor(Number(qty));
            if (id && Number.isFinite(n) && n > 0) next[id] = Math.min(MAX_QTY, n);
          }
          setCart(next);
        }
      }
    } catch {
      // A damaged saved basket is simply ignored.
    }
    setCartReady(true);
  }, []);

  useEffect(() => {
    if (!cartReady) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Storage can be unavailable in private windows. The page still works.
    }
  }, [cart, cartReady]);

  useEffect(() => {
    if (!catalogueLoaded) return;
    setCart((previous) => {
      const available = new Set(items.map((item) => item.id));
      let changed = false;
      const next: Record<string, number> = {};
      for (const [id, qty] of Object.entries(previous)) {
        if (!available.has(id) || qty <= 0) {
          changed = true;
          continue;
        }
        const clamped = Math.min(MAX_QTY, qty);
        if (clamped !== qty) changed = true;
        next[id] = clamped;
      }
      return changed ? next : previous;
    });
  }, [catalogueLoaded, items]);

  useEffect(() => {
    if (!user) return;
    const label = user.preferred_name || user.name || '';
    setName((current) => current || label);
    setEmail((current) => current || user.email || '');
    setPhone((current) => current || user.phone || '');
  }, [user]);

  const lines = useMemo<CartLine[]>(
    () =>
      items
        .filter((item) => (cart[item.id] || 0) > 0)
        .map((item) => ({ ...item, qty: cart[item.id] })),
    [items, cart],
  );
  const total = useMemo(
    () => lines.reduce((sum, line) => sum + line.unit_price * line.qty, 0),
    [lines],
  );
  const itemCount = useMemo(
    () => lines.reduce((sum, line) => sum + line.qty, 0),
    [lines],
  );
  const cartSignature = useMemo(
    () => lines.map((line) => `${line.id}:${line.qty}`).join('|'),
    [lines],
  );

  useEffect(() => {
    if (cartSignatureSeen.current === cartSignature) return;
    cartSignatureSeen.current = cartSignature;
    idempotencyKey.current = '';
  }, [cartSignature]);

  const availableKinds = useMemo(
    () => KIND_ORDER.filter((kind) => items.some((item) => item.kind === kind)),
    [items],
  );
  const visibleItems = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => item.kind === filter)),
    [items, filter],
  );
  const groups = useMemo(
    () =>
      KIND_ORDER.map((kind) => ({
        kind,
        meta: metaFor(kind),
        rows: visibleItems.filter((item) => item.kind === kind),
      })).filter((group) => group.rows.length > 0),
    [visibleItems],
  );

  function setQuantity(id: string, qty: number) {
    setCart((previous) => {
      const next = { ...previous };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(MAX_QTY, Math.floor(qty));
      return next;
    });
  }

  function addItem(item: StoreItem) {
    setQuantity(item.id, (cart[item.id] || 0) + 1);
  }

  function clearCart() {
    setCart({});
    setCheckoutOpen(false);
    setConfirmClear(false);
    setDone(null);
    setFormError('');
  }

  function openCheckout() {
    if (!user || lines.length === 0 || done) return;
    setFormError('');
    setCheckoutOpen(true);
  }

  async function placeOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!user) {
      setFormError('Sign in to place this order. Your basket will still be here.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one item before checking out.');
      return;
    }
    if (!name.trim()) {
      setFormError('Enter the name we should use for this order.');
      return;
    }
    if (!phone || !isValidPhoneNumber(phone)) {
      setFormError('Enter a valid phone number so the counter can reach you.');
      return;
    }
    const online = method !== 'counter' && paymentsOnline;
    if (online && !validEmail(email)) {
      setFormError('Enter a valid email address for your online receipt.');
      return;
    }

    setBusy(true);
    setFormError('');
    if (!idempotencyKey.current) idempotencyKey.current = newIdempotencyKey();

    try {
      const order = await api.post<any>(
        '/orders',
        {
          phone,
          preferred_name: name.trim(),
          email: email.trim() || undefined,
          washes: 0,
          type: 'retail',
          channel: online ? 'online' : 'in_store',
          items: lines.map((line) => ({ service_id: line.id, qty: line.qty })),
          idempotency_key: idempotencyKey.current,
        },
        tokens.get(),
      );

      if (!online) {
        setDone({ ...order, cardAttempt: false, payUrl: null });
        setCart({});
        setCheckoutOpen(false);
        return;
      }

      const provider = method === 'monnify' ? 'Monnify' : 'Paystack';
      try {
        const init = await api.post<any>(
          method === 'monnify' ? '/payments/monnify/initialize' : '/payments/paystack/initialize',
          { order_id: order.id, email: email.trim(), name: name.trim() },
          tokens.get(),
        );
        setDone({
          ...order,
          cardAttempt: true,
          provider,
          payUrl: init.checkout_url || init.authorization_url,
          reference: init.reference,
        });
      } catch (e) {
        setDone({
          ...order,
          cardAttempt: true,
          payUrl: null,
          payError:
            e instanceof ApiError
              ? e.message
              : 'Card payment could not start. Your order is reserved and can be paid at the counter.',
        });
      }
      setCart({});
      setCheckoutOpen(false);
    } catch (e) {
      setFormError(
        e instanceof ApiError
          ? e.message
          : 'We could not place this order. Please check your basket and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function retryCardPayment() {
    if (!done || !validEmail(email)) {
      setFormError('Enter a valid email address for your online receipt.');
      setCheckoutOpen(true);
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const init = await api.post<any>(
        done.provider === 'Monnify' ? '/payments/monnify/initialize' : '/payments/paystack/initialize',
        { order_id: done.id, email: email.trim(), name: name.trim() },
        tokens.get(),
      );
      setDone({
        ...done,
        payUrl: init.authorization_url,
        reference: init.reference,
        payError: '',
      });
    } catch (e) {
      setFormError(
        e instanceof ApiError
          ? e.message
          : 'Card payment could not start. Please pay at the counter.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pb-8">
      {internalPreview && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cfe2e5] bg-[#eaf6f8] px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-ink">Store preview</p>
            <p className="mt-0.5 text-xs leading-5 text-muted">
              This is the public storefront. Customer checkout is off while you are signed in as staff.
            </p>
          </div>
          <Link href={dashboard} className="btn btn-ghost btn-sm">
            Back to dashboard
          </Link>
        </div>
      )}

      <section className="border-b border-line pb-8">
        <p className="eyebrow">The store</p>
        <div className="mt-3 grid gap-5 lg:grid-cols-[1.3fr_0.7fr] lg:items-end">
          <div>
            <h1 className="display max-w-3xl text-4xl leading-tight text-ink sm:text-5xl">
              Coffee, drinks and laundry essentials.
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-muted sm:text-base">
              Build a basket from what is on the shelf today. Prices are set by the store, your
              order is reserved at checkout, and you collect it at the counter.
            </p>
          </div>
          <div className="grid gap-2 text-xs text-muted sm:grid-cols-3 lg:grid-cols-1">
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-2">
              <BasketIcon className="h-4 w-4 text-accent" />
              Pick up at the counter
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-2">
              <StoreIcon className="h-4 w-4 text-accent" />
              Live catalogue and prices
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-2">
              <CardIcon className="h-4 w-4 text-accent" />
              {paymentsOnline ? 'Card or pay at counter' : 'Pay at the counter'}
            </span>
          </div>
        </div>
      </section>

      <div
        className={`mt-8 grid items-start gap-6 ${
          internalPreview ? '' : 'lg:grid-cols-[minmax(0,1fr)_360px]'
        }`}
      >
        <section aria-labelledby="shelf-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">On the shelf</p>
              <h2 id="shelf-heading" className="mt-1 text-xl font-semibold text-ink">
                {filter === 'all'
                  ? 'Everything available today'
                  : `${metaFor(filter).label} available today`}
              </h2>
            </div>
            {items.length > 0 && (
              <p className="text-xs text-muted">
                {items.length} {items.length === 1 ? 'item' : 'items'} in the store
              </p>
            )}
          </div>

          {availableKinds.length > 0 && (
            <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                  filter === 'all'
                    ? 'border-ink bg-ink text-white'
                    : 'border-line bg-white text-muted hover:border-accent/40 hover:text-accent'
                }`}
                aria-pressed={filter === 'all'}
              >
                All
              </button>
              {availableKinds.map((kind) => {
                const meta = metaFor(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setFilter(kind)}
                    className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                      filter === kind
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-white text-muted hover:border-accent/40 hover:text-accent'
                    }`}
                    aria-pressed={filter === kind}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          )}

          {loading ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {[0, 1, 2, 3].map((n) => (
                <Skeleton key={n} className="h-52" />
              ))}
            </div>
          ) : error ? (
            <div className="mt-5">
              <ErrorBox message={error} retry={loadCatalogue} />
            </div>
          ) : items.length === 0 ? (
            <div className="card mt-5 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent-soft text-accent">
                <StoreIcon className="h-6 w-6" />
              </span>
              <p className="mt-3 font-semibold text-ink">The shelf is being restocked.</p>
              <p className="mt-1 text-sm text-muted">
                Check back shortly, or ask the counter what is available today.
              </p>
            </div>
          ) : groups.length === 0 ? (
            <div className="card mt-5 py-10 text-center">
              <p className="font-semibold text-ink">Nothing in this category.</p>
              <button type="button" className="btn btn-ghost mt-4" onClick={() => setFilter('all')}>
                Show everything
              </button>
            </div>
          ) : (
            <div className="mt-6 space-y-8">
              {groups.map(({ kind, meta, rows }) => (
                <div key={kind}>
                  {filter === 'all' && (
                    <div className="mb-3 flex items-center gap-3">
                      <span className={`grid h-9 w-9 place-items-center rounded-full ${meta.tone}`}>
                        <meta.Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-ink">{meta.label}</h3>
                        <p className="text-xs text-muted">{meta.blurb}</p>
                      </div>
                    </div>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {rows.map((item) => {
                      const itemMeta = metaFor(item.kind);
                      const qty = cart[item.id] || 0;
                      return (
                        <article key={item.id} className="card card-hover flex flex-col">
                          <div className="flex items-start justify-between gap-3">
                            <span
                              className={`grid h-11 w-11 place-items-center rounded-full ${itemMeta.tone}`}
                            >
                              <itemMeta.Icon className="h-5 w-5" />
                            </span>
                            <span className="badge border border-line bg-white text-muted">
                              {itemMeta.label}
                            </span>
                          </div>
                          <h4 className="mt-4 text-lg font-semibold text-ink">{item.name}</h4>
                          <p className="mt-1 flex-1 text-sm leading-6 text-muted">{itemMeta.blurb}</p>
                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
                            <p className="font-semibold tabular-nums text-ink">
                              {kobo(item.unit_price)}
                            </p>
                            {internalPreview ? (
                              <span className="badge border border-line bg-white text-muted">
                                View only
                              </span>
                            ) : qty > 0 ? (
                              <QtyStepper
                                qty={qty}
                                label={item.name}
                                onChange={(next) => setQuantity(item.id, next)}
                              />
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => addItem(item)}
                                aria-label={`Add ${item.name} to basket`}
                              >
                                <PlusIcon className="h-4 w-4" />
                                Add
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {!internalPreview && (
          <aside className="lg:sticky lg:top-24" aria-label="Basket and checkout">
            <div className="card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Your basket</p>
                <h2 className="mt-1 text-lg font-semibold text-ink">
                  {itemCount === 0
                    ? 'Nothing added yet'
                    : `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`}
                </h2>
              </div>
              <span className="grid h-10 w-10 place-items-center rounded-full bg-accent-soft text-accent">
                <BasketIcon className="h-5 w-5" />
              </span>
            </div>

            {lines.length === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-line bg-paper/60 p-5 text-center">
                <p className="text-sm font-semibold text-ink">Your basket is empty.</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Add a coffee, a cold drink, or a laundry essential to get started.
                </p>
              </div>
            ) : (
              <>
                <ul className="mt-4 space-y-3">
                  {lines.map((line) => (
                    <li key={line.id} className="border-b border-line pb-3 last:border-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{line.name}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            {kobo(line.unit_price)} each
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                          {kobo(line.unit_price * line.qty)}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <QtyStepper
                          compact
                          qty={line.qty}
                          label={line.name}
                          onChange={(next) => setQuantity(line.id, next)}
                        />
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-muted transition hover:text-[#8d3f36]"
                          onClick={() => setQuantity(line.id, 0)}
                          aria-label={`Remove ${line.name} from basket`}
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 rounded-xl bg-paper/70 p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-muted">Subtotal</span>
                    <span className="font-semibold tabular-nums text-ink">{kobo(total)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-base">
                    <span className="font-semibold text-ink">Total</span>
                    <span className="font-semibold tabular-nums text-ink">{kobo(total)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="mt-3 w-full text-center text-xs font-semibold text-muted transition hover:text-[#8d3f36]"
                  onClick={() => setConfirmClear(true)}
                >
                  Clear basket
                </button>
              </>
            )}

            {done ? (
              <div
                className="mt-5 rounded-xl border border-[#bfe3d2] bg-[#eefaf3] p-4"
                role="status"
                aria-live="polite"
              >
                <div className="flex items-center gap-2 text-[#256b47]">
                  <CheckCircleIcon className="h-5 w-5 shrink-0" />
                  <p className="text-sm font-semibold">Order #{done.order_no} is reserved.</p>
                </div>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Total {kobo(done.total)}. {done.payUrl
                    ? 'Complete the card payment to confirm it.'
                    : 'Pay at the counter when you collect.'}
                </p>
                {done.payError && (
                  <p className="mt-2 rounded-lg border border-[#ead9b8] bg-[#fdf7ea] px-3 py-2 text-xs leading-5 text-[#7a5a2a]">
                    {done.payError}
                  </p>
                )}
                {done.payUrl ? (
                  <a className="btn mt-3 w-full" href={done.payUrl}>
                    Pay {kobo(done.total)} with {done.provider || 'Paystack'}
                    <ArrowRightIcon className="h-4 w-4" />
                  </a>
                ) : done.cardAttempt ? (
                  <button
                    type="button"
                    className="btn mt-3 w-full"
                    onClick={retryCardPayment}
                    disabled={busy}
                  >
                    {busy ? 'Starting payment...' : 'Try card payment again'}
                  </button>
                ) : null}
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  <Link href="/orders" className="btn btn-ghost btn-sm">
                    View my orders
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setDone(null);
                      setFormError('');
                    }}
                  >
                    Keep shopping
                  </button>
                </div>
                {done.reference && (
                  <p className="mt-2 break-all text-[11px] text-muted">
                    Reference {done.reference}
                  </p>
                )}
              </div>
            ) : (
              <>
                {authLoading ? (
                  <p className="mt-5 text-sm text-muted">Checking your account...</p>
                ) : !user ? (
                  <div className="mt-5 rounded-xl border border-line bg-white p-4">
                    <p className="text-sm font-semibold text-ink">Sign in to check out.</p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      Your basket stays on this device while you sign in.
                    </p>
                    <Link href="/login?next=/store" className="btn mt-3 w-full">
                      Sign in to check out
                    </Link>
                    <p className="mt-3 text-center text-xs text-muted">
                      New here?{' '}
                      <Link href="/register" className="font-semibold text-accent hover:underline">
                        Create an account
                      </Link>
                    </p>
                  </div>
                ) : !checkoutOpen ? (
                  <button
                    type="button"
                    className="btn mt-5 w-full"
                    onClick={openCheckout}
                    disabled={lines.length === 0 || busy}
                  >
                    <CardIcon className="h-4 w-4" />
                    Checkout
                  </button>
                ) : (
                  <form className="mt-5 space-y-3" onSubmit={placeOrder} noValidate>
                    <div>
                      <label htmlFor="store-name" className="label mb-1.5 block">
                        Name for this order
                      </label>
                      <input
                        id="store-name"
                        className="input"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Your name"
                        autoComplete="name"
                      />
                    </div>
                    <PhoneField
                      id="store-phone"
                      label="Phone number"
                      value={phone}
                      onChange={setPhone}
                      hint="The counter can call you about this order."
                      required
                    />
                    <div>
                      <label htmlFor="store-email" className="label mb-1.5 block">
                        Email {method !== 'counter' && paymentsOnline ? '(required for online payment)' : '(optional)'}
                      </label>
                      <input
                        id="store-email"
                        className="input"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                      />
                    </div>

                    <div className="space-y-2">
                      {paymentsOnline && onlineProviders.map((provider) => {
                        const id: PaymentMethod = provider === 'monnify' ? 'monnify' : 'paystack';
                        const label = provider === 'monnify' ? 'Card or transfer (Monnify)' : 'Card (Paystack)';
                        return (
                          <label
                            key={id}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${
                              method === id
                                ? 'border-accent bg-accent-soft'
                                : 'border-line bg-white'
                            }`}
                          >
                            <input
                              type="radio"
                              name="store-payment"
                              className="mt-0.5"
                              checked={method === id}
                              onChange={() => setMethod(id)}
                            />
                            <span>
                              <span className="block font-semibold text-ink">{label}</span>
                              <span className="mt-0.5 block text-xs leading-5 text-muted">
                                Pay now and show your receipt at the counter.
                              </span>
                            </span>
                          </label>
                        );
                      })}
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${
                          method === 'counter' || !paymentsOnline
                            ? 'border-accent bg-accent-soft'
                            : 'border-line bg-white'
                        }`}
                      >
                        <input
                          type="radio"
                          name="store-payment"
                          className="mt-0.5"
                          checked={method === 'counter' || !paymentsOnline}
                          onChange={() => setMethod('counter')}
                        />
                        <span>
                          <span className="block font-semibold text-ink">Pay at the counter</span>
                          <span className="mt-0.5 block text-xs leading-5 text-muted">
                            Reserve now, then pay when you collect your order.
                          </span>
                        </span>
                      </label>
                      {!paymentsOnline && (
                        <p className="text-[11px] leading-5 text-muted">
                          Card payments are not available right now. Pay at the counter when you
                          collect.
                        </p>
                      )}
                    </div>

                    {formError && <ErrorBox message={formError} />}

                    <button
                      type="submit"
                      className="btn w-full"
                      disabled={
                        busy ||
                        lines.length === 0 ||
                        !name.trim() ||
                        !phone ||
                        !isValidPhoneNumber(phone) ||
                        (method !== 'counter' && paymentsOnline && !validEmail(email))
                      }
                    >
                      {busy
                        ? 'Placing order...'
                        : method !== 'counter' && paymentsOnline
                          ? `Pay ${kobo(total)} with ${method === 'monnify' ? 'Monnify' : 'Paystack'}`
                          : `Place order for ${kobo(total)}`}
                    </button>
                    <p className="text-center text-[11px] leading-5 text-muted">
                      {method !== 'counter' && paymentsOnline
                        ? `Payment is confirmed by ${method === 'monnify' ? 'Monnify' : 'Paystack'} before the order is marked paid.`
                        : 'You can pay by cash, transfer, or POS when you collect.'}
                    </p>
                  </form>
                )}
              </>
            )}

              <p className="mt-4 text-center text-[11px] leading-5 text-muted">
                Basket saved on this device. Prices and availability come from the store.
              </p>
            </div>
          </aside>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear basket"
        message="Remove every item from this basket? This cannot be undone."
        confirmLabel="Clear basket"
        cancelLabel="Keep items"
        tone="danger"
        onCancel={() => setConfirmClear(false)}
        onConfirm={clearCart}
      />
    </div>
  );
}
