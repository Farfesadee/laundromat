'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ApiError, api, kobo } from '../../../lib/api';
import { ErrorBox, PageHeader, Steps } from '../../../components/ui';
import { BackLink } from '../../../components/back-link';

type Package = { id: string; kind: string; name: string; washes: number; unit_price: number };

export default function SelfService() {
  const [packages, setPackages] = useState<Package[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [est, setEst] = useState<{ wait_minutes: number | null; accepting: boolean } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api.get<{ packages: Package[] }>('/store/packages')
      .then((data) => {
        if (!live) return;
        const list = data.packages.filter((p) => p.kind === 'self_service_wash' && p.washes >= 1).sort((a, b) => a.washes - b.washes);
        setPackages(list);
        setCart(Object.fromEntries(list.map((p) => [p.id, 0])));
      })
      .catch((e: ApiError) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  const totalWashes = packages.reduce((sum, p) => sum + p.washes * (cart[p.id] || 0), 0);
  const totalPrice = packages.reduce((sum, p) => sum + p.unit_price * (cart[p.id] || 0), 0);

  useEffect(() => {
    let live = true;
    if (totalWashes > 0) {
      api.estimate(totalWashes).then((e) => live && setEst(e)).catch((e: ApiError) => live && setError(e.message));
    }
    return () => { live = false; };
  }, [totalWashes]);

  const qs = packages
    .filter((p) => (cart[p.id] || 0) > 0)
    .map((p) => `${p.id}:${cart[p.id]}`)
    .join(',');

  return (
    <div className="mx-auto max-w-md">
      <BackLink href="/book" label="Back to services" />
      <PageHeader kicker="Self-service" title="How many washes?" sub="Each wash is a 10 kg standard load. Mix as many packages as you need." />
      <Steps steps={['Washes', 'Extras', 'Pay', 'Track']} current={0} />
      <div className="card mt-4">
        {error && <ErrorBox message={error} retry={() => window.location.reload()} />}
        <div className="space-y-3">
          {packages.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-4">
              <div>
                <p className="font-semibold text-ink">{p.name}</p>
                <p className="text-sm text-muted">{kobo(p.unit_price)}</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="btn !h-10 !w-10 !rounded-full !p-0"
                  aria-label={`One less ${p.name}`}
                  onClick={() => setCart((c) => ({ ...c, [p.id]: Math.max(0, (c[p.id] || 0) - 1) }))}
                >
                  −
                </button>
                <b className="w-6 text-center text-xl">{cart[p.id] || 0}</b>
                <button
                  type="button"
                  className="btn !h-10 !w-10 !rounded-full !p-0"
                  aria-label={`One more ${p.name}`}
                  onClick={() => setCart((c) => ({ ...c, [p.id]: Math.min(20, (c[p.id] || 0) + 1) }))}
                >
                  +
                </button>
              </div>
            </div>
          ))}
        </div>

        {totalWashes > 0 && (
          <div className="mt-4 rounded-xl border border-line bg-paper p-4 text-center">
            <p className="text-sm font-semibold text-ink">
              {totalWashes} wash{totalWashes === 1 ? '' : 'es'} · {kobo(totalPrice)}
            </p>
            <p className="label mt-3">Estimated wait</p>
            <p className="text-3xl font-semibold text-ink">~ {est?.wait_minutes ?? '…'} min</p>
            {!est?.accepting && <p className="mt-1 text-sm font-semibold text-rose-600">Today&apos;s queue is currently closed.</p>}
          </div>
        )}

        {totalWashes > 0 && (
          <p className="mt-3 rounded-lg border border-[#e6d7c1] bg-[#f7f1e6] p-2.5 text-xs text-[#7a5a2a]">
            Arrive at least 10 minutes before your estimated turn, or your wash may be skipped.
          </p>
        )}

        <Link
          className={`btn mt-4 w-full ${totalWashes === 0 ? 'pointer-events-none opacity-50' : ''}`}
          href={`/book/add-ons?packages=${encodeURIComponent(qs)}&type=self_service&washes=${totalWashes}`}
        >
          Continue
        </Link>
      </div>
    </div>
  );
}
