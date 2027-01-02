'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApiError, api, kobo, tokens } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBox, PageHeader, Steps } from '../../components/ui';
import { BackLink } from '../../components/back-link';
import { ArrowRightIcon } from '../../components/icons';
import { PhoneField, isValidPhoneNumber } from '../../components/phone-field';

export const dynamic = 'force-dynamic';

const PAYSTACK = 'Card (Paystack)';
const MONNIFY = 'Card or transfer (Monnify)';

function Inner() {
  const sp = useSearchParams();
  const washes = Number(sp.get('washes') || 2);
  const type = sp.get('type') || 'self_service';
  const washPackagesParam = sp.get('packages') || '';
  const { user } = useAuth();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [payOnline, setPayOnline] = useState(false);
  const [onlineProviders, setOnlineProviders] = useState<string[]>([]);
  const [method, setMethod] = useState(MONNIFY);
  const [washPrice, setWashPrice] = useState(0);
  const [washPackages, setWashPackages] = useState<any[]>([]);
  const [catalogue, setCatalogue] = useState<any[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<any>(null);

  const addons = useMemo(
    () =>
      (sp.get('addons') || '')
        .split(',')
        .map((pair) => {
          const [serviceId, qty] = pair.split(':');
          return { service_id: serviceId, qty: Number(qty) || 0 };
        })
        .filter((item) => item.service_id && item.qty > 0),
    [sp],
  );

  useEffect(() => {
    api.services().then(s => {
      setCatalogue(s);
      const w = s.find(x => x.kind === 'self_service_wash');
      if (w) setWashPrice(w.unit_price);
    }).catch(() => {});
    api.get<{ packages: any[] }>('/store/packages').then(d => setWashPackages(d.packages || [])).catch(() => {});
    api.storeStatus().then(s => {
      const providers: string[] = s.online_providers || (s.payments_online ? ['paystack'] : []);
      setPayOnline(Boolean(s.payments_online));
      setOnlineProviders(providers);
      if (providers.includes('monnify')) setMethod(MONNIFY);
      else if (providers.includes('paystack')) setMethod(PAYSTACK);
    }).catch(() => {});
    api.storePromos().then(setPromos).catch(() => {});
  }, []);

  useEffect(() => {
    const u = user as any;
    if (u) {
      const fullName = u.preferred_name || [u.first_name, u.last_name].filter(Boolean).join(' ');
      if (fullName && !name) setName(fullName);
      if (u.phone && !phone) setPhone(u.phone);
      if (u.email && !email) setEmail(u.email);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const onlineMethods = [
    ...(onlineProviders.includes('paystack') ? [PAYSTACK] : []),
    ...(onlineProviders.includes('monnify') ? [MONNIFY] : []),
  ];
  const methods = payOnline ? onlineMethods : [];
  const payOnlineNow = payOnline && methods.length > 0;
  const profileComplete = Boolean(user && name && phone);

  const addonLines = useMemo(
    () =>
      addons.map((item) => {
        const service = catalogue.find((row) => row.id === item.service_id);
        return {
          ...item,
          name: service?.name || 'Extra',
          unit_price: service?.unit_price || 0,
          line_total: (service?.unit_price || 0) * item.qty,
        };
      }),
    [addons, catalogue],
  );

  const washLines = useMemo(
    () =>
      washPackagesParam
        .split(',')
        .map((pair) => {
          const [serviceId, qty] = pair.split(':');
          const pkg = washPackages.find((row) => row.id === serviceId);
          const quantity = Number(qty) || 0;
          return pkg && quantity > 0
            ? { service_id: pkg.id, qty: quantity, name: pkg.name, line_total: pkg.unit_price * quantity }
            : null;
        })
        .filter((item): item is { service_id: string; qty: number; name: string; line_total: number } => item !== null),
    [washPackagesParam, washPackages],
  );

  const washTotal = washLines.length
    ? washLines.reduce((sum, item) => sum + item.line_total, 0)
    : washes * washPrice;

  const total = useMemo(
    () => washTotal + addonLines.reduce((sum, item) => sum + item.line_total, 0),
    [washTotal, addonLines],
  );
  const fee = Math.round(total * 0.025);
  const grandTotal = total + fee;

  async function pay() {
    setBusy(true); setError('');
    try {
      const order = await api.post<any>('/orders', {
        phone: phone || undefined, preferred_name: name || undefined, email: email || undefined,
        washes, type, channel: payOnlineNow ? 'online' : 'in_store',
        wash_packages: washLines.map(({ service_id, qty }) => ({ service_id, qty })),
        items: addons,
      }, tokens.get());
      if (method === PAYSTACK) {
        const init = await api.post<any>('/payments/paystack/initialize',
          { order_id: order.id, email }, tokens.get());
        setDone({ ...order, payUrl: init.authorization_url, reference: init.reference, provider: 'Paystack' });
      } else if (method === MONNIFY) {
        const init = await api.post<any>('/payments/monnify/initialize',
          { order_id: order.id, email, name }, tokens.get());
        setDone({ ...order, payUrl: init.checkout_url || init.authorization_url,
                  reference: init.reference, provider: 'Monnify' });
      } else {
        setDone({ ...order, payUrl: null });
      }
    } catch (e) { setError(e instanceof ApiError ? e.message : 'We could not create this order. Please try again.'); }
    setBusy(false);
  }

  return (
    <div className="max-w-md mx-auto">
      <BackLink href="/book" label="Back to booking" />
      <PageHeader kicker="Checkout" title="Order summary" sub="Online bookings are confirmed after verified payment." />
      <Steps steps={['Washes', 'Extras', 'Pay', 'Track']} current={2} />
      <div className="card space-y-3">
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          {washLines.length ? washLines.map((item) => (
            <p key={item.service_id}>{item.qty} × {item.name} <span className="text-slate-400">·</span> <b>{kobo(item.line_total)}</b></p>
          )) : (
            <p>{type === 'dropoff' ? 'Drop-off' : 'Self-service'} washes × {washes} <span className="text-slate-400">·</span> <b>{kobo(washes * washPrice)}</b></p>
          )}
          {addonLines.map((item) => (
            <p key={item.service_id} className="mt-1 text-slate-600">
              {item.qty} × {item.name} <span className="text-slate-400">·</span> <b>{kobo(item.line_total)}</b>
            </p>
          ))}
          {promos.length > 0 && (
            <div className="mt-3 rounded-xl bg-accent-soft p-3 text-accent">
              <p className="font-semibold">{promos[0].name}</p>
              <p className="text-xs">Running now: {promos[0].percent} percent off. The final amount is confirmed when the order is placed.</p>
            </div>
          )}
          <p className="font-extrabold mt-1">Estimated total {kobo(grandTotal)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Includes 2.5% transaction charge ({kobo(fee)})</p>
          {done && (
            <div className="mt-2 rounded-xl bg-accent-soft p-3 text-accent">
              {done.promo_kobo > 0 && <p>Promo: {kobo(done.promo_kobo)} off</p>}
              {done.loyalty_kobo > 0 && <p>Free washes: {kobo(done.loyalty_kobo)} off</p>}
              <p>Transaction charge (2.5%): {kobo(done.fee_kobo)}</p>
              <p className="font-semibold">Order total {kobo(done.total)}</p>
            </div>
          )}
        </div>
        {profileComplete ? (
          <div className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Booking as</p>
            <p className="font-semibold text-ink">{name}</p>
            <p className="text-slate-600">{phone}</p>
          </div>
        ) : (
          <div className="grid gap-3">
            <div><p className="label mb-1">Your name</p><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></div>
            <PhoneField
              id="checkout-phone"
              label="Phone number"
              value={phone}
              onChange={setPhone}
              hint="We use this to contact you about this order."
            />
          </div>
        )}
        <div>
          <p className="label mb-1">Email</p>
          <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
          <p className="text-[11px] text-slate-400 mt-1">Your receipt is sent to this address after payment.</p>
        </div>
        <div className="space-y-1.5">
          {methods.map(m => (
            <label key={m} className={`flex gap-2 items-center rounded-lg border p-3 text-sm cursor-pointer ${method === m ? 'border-accent bg-accent-soft' : 'border-line'}`}>
              <input type="radio" checked={method === m} onChange={() => setMethod(m)} />{m}
            </label>
          ))}
          {!payOnlineNow && (
            <p className="rounded-lg border border-[#e7c9c4] bg-[#fbefed] p-3 text-sm text-[#8d3f36]">
              Online payment is not available right now. Please try again later.
            </p>
          )}
        </div>
        {error && <ErrorBox message={error} />}
        {done ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm">
            <p className="font-bold text-emerald-800">Order #{done.order_no} created</p>
            {done.payUrl
              ? <><p className="mt-1">Complete payment with {done.provider || 'Monnify'}, then track your wash.</p><a className="btn w-full mt-2" href={done.payUrl}>Pay with {done.provider || 'Monnify'}</a></>
              : <p className="mt-1">{done.payError || 'We could not start online payment. Please try again.'}</p>}
            <a className="mt-2 flex items-center justify-center gap-1 text-center font-semibold text-accent" href="/orders">Track my washes <ArrowRightIcon className="w-4 h-4" /></a>
          </div>
        ) : (
          <button className="btn w-full" disabled={busy || !payOnlineNow || !phone || !isValidPhoneNumber(phone) || !name || !email} onClick={pay}>{busy ? 'Creating order…' : `Pay ${kobo(grandTotal)}`}</button>
        )}
        {payOnlineNow && <p className="text-[11px] text-slate-400 text-center">Secure online payment · verified by server webhook</p>}
      </div>
    </div>
  );
}

export default function Checkout() {
  return (<Suspense><Inner /></Suspense>);
}
