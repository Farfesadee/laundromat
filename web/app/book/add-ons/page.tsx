'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ApiError, api, kobo } from '../../../lib/api';
import { ErrorBox, PageHeader, Skeleton, Steps } from '../../../components/ui';
import { BackLink } from '../../../components/back-link';
import { ArrowRightIcon } from '../../../components/icons';

export const dynamic = 'force-dynamic';

function Inner() {
  const sp = useSearchParams();
  const washes = Number(sp.get('washes') || 0);
  const hasBasket = washes > 0 || Boolean(packages);
  const packages = sp.get('packages') || '';
  const serviceType = sp.get('type') || 'self_service';
  const [items, setItems] = useState<any[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.services()
      .then(s => setItems(s.filter(i => i.kind === 'retail')))
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id: string, d: number) =>
    setCart(c => ({ ...c, [id]: Math.max(0, (c[id] || 0) + d) }));
  const qs = Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => `${id}:${q}`).join(',');

  return (
    <div className="max-w-md mx-auto">
      <BackLink href="/book" label="Back to services" />
      <PageHeader
        kicker="Extras"
        title="Laundry essentials"
        sub={hasBasket ? `${washes} wash${washes === 1 ? '' : 'es'} in your basket.` : 'Detergent, softener and essentials for your wash.'}
      />
      <Steps steps={['Washes', 'Extras', 'Pay', 'Track']} current={1} />
      {loading ? <><Skeleton /><Skeleton className="mt-2" /></> :
        error ? <ErrorBox message={error} retry={() => window.location.reload()} /> :
        <div className="card space-y-2">
          {items.length === 0 && <p className="py-4 text-sm text-slate-500">No essentials available right now.</p>}
          {items.map(i => (
            <div key={i.id} className="flex justify-between items-center rounded-xl border border-slate-100 p-3">
              <div><p className="font-bold">{i.name}</p><p className="text-sm text-slate-500">{kobo(i.unit_price)}</p></div>
              <div className="flex items-center gap-2">
                <button className="btn-ghost btn !w-9 !p-2" onClick={() => toggle(i.id, -1)}>−</button>
                <b className="w-5 text-center">{cart[i.id] || 0}</b>
                <button className="btn !w-9 !p-2" onClick={() => toggle(i.id, 1)}>+</button>
              </div>
            </div>
          ))}
          <Link className="btn w-full !mt-4" href={`/checkout?washes=${washes}&type=${serviceType}&packages=${encodeURIComponent(packages)}&addons=${encodeURIComponent(qs)}`}>Continue to payment</Link>
          <Link className="inline-flex items-center gap-1 text-sm text-slate-500" href={`/checkout?washes=${washes}&type=${serviceType}&packages=${encodeURIComponent(packages)}`}>Skip extras <ArrowRightIcon className="w-4 h-4" /></Link>
        </div>}
    </div>
  );
}

export default function AddOns() {
  return (<Suspense><Inner /></Suspense>);
}
