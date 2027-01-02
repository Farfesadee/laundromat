'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '../../components/ui';
import { BackLink } from '../../components/back-link';
import { useAuth } from '../../lib/auth';
import { api, tokens } from '../../lib/api';
import {
  ArrowRightIcon,
  BasketIcon,
  CoffeeIcon,
  DropIcon,
  OrdersIcon,
  ShirtIcon,
} from '../../components/icons';

export default function Book() {
  const { user } = useAuth();
  const [missedCount, setMissedCount] = useState(0);

  useEffect(() => {
    if (!user || user.role !== 'customer') return;
    let alive = true;
    const load = () => {
      const t = tokens.get();
      if (!t) return;
      api
        .get<any[]>('/me/orders', t)
        .then((orders) => {
          if (!alive) return;
          const count = orders.reduce(
            (sum, order) =>
              sum + (order.units || []).filter((u: any) => u.can_requeue).length,
            0,
          );
          setMissedCount(count);
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [user]);

  const isCustomer = user?.role === 'customer';

  const cards = [
    {
      h: '/book/self-service',
      t: 'Self-service',
      d: 'Choose your washes, see the live queue and join from home.',
      note: '₦4,000 a wash, dry included',
      Icon: ShirtIcon,
    },
    {
      h: '/book/drop-off',
      t: 'Drop-off',
      d: "Leave it with us. We'll message you when it's ready to collect.",
      note: 'From ₦5,500, washed and dried for you',
      Icon: BasketIcon,
    },
    {
      h: '/book/add-ons',
      t: 'Wash essentials',
      d: 'Add detergent, bleach or softener to your wash.',
      note: 'From ₦350',
      Icon: DropIcon,
    },
    {
      h: '',
      t: 'Coffee and drinks',
      d: "Something to enjoy while your wash runs. Order at the counter when you're in the store.",
      note: '',
      Icon: CoffeeIcon,
    },
    {
      h: '/orders',
      t: 'My bookings',
      d: 'See your washes, your queue place and your orders.',
      note: missedCount > 0
        ? `${missedCount} missed wash${missedCount === 1 ? '' : 'es'} to requeue`
        : '',
      noteTone: 'amber' as const,
      cta: 'View',
      Icon: OrdersIcon,
    },
  ];

  return (
    <div className="max-w-3xl mx-auto">
      {!isCustomer && <BackLink href="/" label="Back to home" />}
      <PageHeader
        kicker="Booking"
        title="What would you like?"
        sub="Same-day washes only. Book from 7am, last wash 7pm. Sundays from 9am, last wash 6pm."
      />
      <div className="grid gap-3">
        {cards.map(({ h, t, d, note, noteTone, cta, Icon }) => {
          const body = (
            <>
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Icon className="w-6 h-6" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-lg text-ink">{t}</p>
                  {h && (
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-accent">
                      {cta || 'Continue'} <ArrowRightIcon className="w-4 h-4" />
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted mt-1">{d}</p>
                {note && (
                  <p className={`text-sm font-semibold mt-2 ${noteTone === 'amber' ? 'text-[#93641f]' : 'text-ink'}`}>
                    {note}
                  </p>
                )}
              </div>
            </>
          );
          return h ? (
            <Link key={t} href={h} className="card card-hover flex items-start gap-4 p-5">
              {body}
            </Link>
          ) : (
            <div key={t} className="card flex items-start gap-4 p-5">
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}
