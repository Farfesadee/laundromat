'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader } from '../../components/ui';
import { ClockIcon, MailIcon, MapPinIcon, PhoneIcon } from '../../components/icons';

function formatHour(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match) return value || '-';
  const hour = Number(match[1]);
  const minutes = match[2];
  const suffix = hour >= 12 ? 'pm' : 'am';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return minutes === '00' ? `${display}${suffix}` : `${display}:${minutes}${suffix}`;
}

const PRICES = [
  { washes: '1 wash', self: '₦4,000', drop: '₦5,500' },
  { washes: '2 washes', self: '₦7,600', drop: '₦10,500' },
  { washes: '3 washes', self: '₦10,500', drop: 'Not available' },
];

const RULES = [
  'Be here ten minutes before your turn. If you are not here when called, we move to the next person.',
  'The queue closes at the last wash of the day, so nobody waits for a slot that will not come.',
  'Online orders join the queue only after payment goes through. After that they cannot be cancelled.',
  'Walk-ins pay at the counter after the wash.',
];

export default function VisitPage() {
  const [weekHours, setWeekHours] = useState({ queue_opens_at: '07:00', washes_start_at: '09:00', closes_at: '21:00' });
  const [sundayHours, setSundayHours] = useState({ queue_opens_at: '09:00', washes_start_at: '10:00', closes_at: '20:00' });

  useEffect(() => {
    let alive = true;
    api.get<{ days: any[] }>('/store/hours')
      .then((data) => {
        if (!alive || !data.days?.length) return;
        setWeekHours(data.days[0]);
        setSundayHours(data.days[6] || data.days[0]);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        kicker="Plan your visit"
        title="Come by. Stay a while."
        sub="SpinEase is at 7 Bajulaye Street, Shomolu, Lagos. Wash, dry and have a coffee while you wait."
      />

      <section className="card">
        <h2 className="text-lg font-semibold text-ink">Simple prices</h2>
        <p className="mt-1 text-sm text-muted">
          Take as many packages as you like and mix them. Every order shows the wash number so you
          know how far along it is.
        </p>
        <div className="mt-5 overflow-x-auto">
          <table className="table-clean">
            <thead>
              <tr>
                <th>Package</th>
                <th>Self-service</th>
                <th>Drop-off</th>
              </tr>
            </thead>
            <tbody>
              {PRICES.map((row) => (
                <tr key={row.washes}>
                  <td className="font-semibold text-ink">{row.washes}</td>
                  <td>{row.self}</td>
                  <td>{row.drop}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-muted">
          1 wash = 1 load, about 10 to 25 clothes depending on size. Every wash includes a dry, up to
          10kg a load. A 2-wash self-service package works out at ₦3,800 per wash. A 3-wash package
          works out at ₦3,500 per wash. A running promo shows in your basket with the amount off.
        </p>
        <Link href="/login" className="btn mt-5">
          Log in to join the queue
        </Link>
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="card">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <ClockIcon className="h-5 w-5 text-accent" />
            Hours
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="table-clean">
              <thead>
                <tr>
                  <th />
                  <th>Monday to Saturday</th>
                  <th>Sunday</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold text-ink">Queue opens</td>
                  <td>{formatHour(weekHours.queue_opens_at)}</td>
                  <td>{formatHour(sundayHours.queue_opens_at)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-ink">Washes start</td>
                  <td>{formatHour(weekHours.washes_start_at)}</td>
                  <td>{formatHour(sundayHours.washes_start_at)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-ink">We close</td>
                  <td>{formatHour(weekHours.closes_at)}</td>
                  <td>{formatHour(sundayHours.closes_at)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <h2 className="text-lg font-semibold text-ink">House rules</h2>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-muted">
            {RULES.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
        </section>
      </div>

      <section>
        <h2 className="display text-2xl text-ink">Photos of SpinEase</h2>
        <p className="mt-1 text-sm text-muted">
          A look around the shop while we get the real pictures ready.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {[
            { src: '/images/service-self-wash.jpg', alt: 'A row of washing machines', caption: 'Breathe. We have the spin.' },
            { src: '/images/service-cafe.jpg', alt: 'A hot coffee in a SpinEase cup', caption: 'The dryer is warm. The coffee is warmer.' },
            { src: '/images/spinease-lounge.jpg', alt: 'The bright lounge with sofas, plants and big windows', caption: 'Work a little. Wait a little less.' },
            { src: '/images/hero-laundromat.jpg', alt: 'A woman relaxing on the sofa with her phone', caption: 'Stay a while. Your clothes will wait for you.' },
          ].map((photo) => (
            <figure key={photo.src} className="overflow-hidden rounded-2xl border border-line bg-white">
              <img src={photo.src} alt={photo.alt} className="h-56 w-full object-cover" loading="lazy" />
              <figcaption className="px-4 py-3 text-sm font-semibold text-ink">{photo.caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="text-lg font-semibold text-ink">Find us</h2>
        <div className="mt-4 space-y-3 text-sm text-muted">
          <p className="flex items-center gap-2">
            <MapPinIcon className="h-4 w-4 shrink-0 text-accent" />
            7 Bajulaye Street, Shomolu, Lagos
          </p>
          <p className="flex items-center gap-2">
            <PhoneIcon className="h-4 w-4 shrink-0 text-accent" />
            <a href="tel:+2348031569517" className="transition hover:text-accent">+234 803 156 9517</a>
          </p>
          <p className="flex items-center gap-2">
            <MailIcon className="h-4 w-4 shrink-0 text-accent" />
            <a href="mailto:admin@spineaselaundry.com" className="transition hover:text-accent">admin@spineaselaundry.com</a>
          </p>
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href="https://www.google.com/maps/search/?api=1&query=7+Bajulaye+Street,+Shomolu,+Lagos"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost"
          >
            Open in Google Maps
          </a>
          <a
            href="https://www.google.com/maps/dir/?api=1&destination=7+Bajulaye+Street,+Shomolu,+Lagos"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost"
          >
            Get directions
          </a>
        </div>
      </section>
    </div>
  );
}
