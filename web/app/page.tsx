'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { ChevronLeftIcon, ChevronRightIcon, DryerIcon, InstagramIcon, TikTokIcon, WasherIcon } from '../components/icons';

const PHOTOS = [
  { src: '/images/service-self-wash.jpg', alt: 'Speed Queen washers', caption: "Breathe. We've got the spin." },
  { src: '/images/service-cafe.jpg', alt: 'A hot coffee in a blue SpinEase cup', caption: 'The dryer is warm. The coffee is warmer.' },
  { src: '/images/artifact-laptop.jpg', alt: 'A man working on a laptop in the lounge', caption: 'Work a little. Wait a little less.' },
  { src: '/images/service-dropoff.jpg', alt: 'Folded towels in a blue laundry basket', caption: 'Warm things are coming.' },
  { src: '/images/artifact-woman.jpg', alt: 'A woman smiling at her phone on the sofa', caption: 'Stay a while. Your clothes will wait for you.' },
  { src: '/images/spinease-lounge.jpg', alt: 'The bright lounge with sofas, plants and big windows', caption: 'Come as you are. Leave a little lighter.' },
];

const MAIN_OFFERS = [
  {
    src: '/images/service-self-wash.jpg',
    alt: 'Speed Queen washers',
    title: 'Self-service wash',
    text: '₦4,000 a wash, 10 to 25 clothes, dry included, up to 10kg a load.',
  },
  {
    src: '/images/service-dropoff.jpg',
    alt: 'Clean towels in a blue laundry basket',
    title: 'Drop-off',
    text: 'From ₦5,500. 2 washes ₦10,500, washed and dried for you.',
  },
];

const EXTRA_OFFERS = [
  {
    src: '/images/service-cafe.jpg',
    alt: 'A hot coffee in a blue SpinEase cup',
    title: 'Café',
    text: 'Espresso to iced latte, and cold drinks from the fridge.',
    tone: 'deep',
  },
  {
    src: '/images/service-essentials.jpg',
    alt: 'A display of detergent sachets, softener, stain remover, bleach, sponges, pegs and laundry bags',
    title: 'Wash essentials',
    text: 'Detergent, bleach, stain treatment and softener, in case you forgot.',
    tone: 'pale',
  },
];

const MACHINE_NUMBERS = [
  { kind: 'WASHER', number: '1', caption: 'Washer 1 · Qty 1', Icon: WasherIcon },
  { kind: 'WASHER', number: '2', caption: 'Washer 2 · Qty 1', Icon: WasherIcon },
  { kind: 'WASHER', number: '3', caption: 'Washer 3 · Qty 1', Icon: WasherIcon },
  { kind: 'DRYER', number: 'A', caption: 'Dryer A · Qty 1', Icon: DryerIcon },
  { kind: 'DRYER', number: 'B', caption: 'Dryer B · Qty 1', Icon: DryerIcon },
];

const STEPS = [
  {
    title: 'Know',
    text: 'See the live queue and your wait from home.',
    icon: (
      <>
        <rect x="18" y="6" width="28" height="52" rx="5" />
        <path d="M28 52h8" />
        <path d="M24 22h16M24 29h10" />
        <circle cx="40" cy="38" r="4" fill="#FF7111" stroke="none" />
      </>
    ),
  },
  {
    title: 'Join the queue',
    text: 'Online, pay first and you’re in. Walk in, pay at the counter after your wash.',
    icon: (
      <>
        <path d="M10 18h44v8a6 6 0 0 0 0 12v8H10v-8a6 6 0 0 0 0-12z" />
        <path d="M24 24v16" strokeDasharray="2 4" />
        <path d="M32 32h12" />
        <circle cx="46" cy="18" r="4" fill="#FF7111" stroke="none" />
      </>
    ),
  },
  {
    title: 'Wash and dry',
    text: 'A 30-minute wash and a 20-minute dry.',
    icon: (
      <>
        <rect x="10" y="4" width="44" height="56" rx="6" />
        <path d="M10 14h44" />
        <circle cx="46" cy="9" r="2.4" fill="#FF7111" stroke="none" />
        <circle cx="32" cy="36" r="15" />
        <path d="M22 38c4-5 8 3 13-1s6-3 7-2" />
        <circle cx="36" cy="28" r="1.6" fill="#08A4F8" stroke="none" />
        <circle cx="39" cy="32" r="1.2" fill="#08A4F8" stroke="none" />
      </>
    ),
  },
  {
    title: 'Unwind',
    text: 'Stay for coffee and Wi-Fi, or leave and come back when we message you.',
    icon: (
      <>
        <path d="M14 28h30v12a14 14 0 0 1-14 14h-2a14 14 0 0 1-14-14z" />
        <path d="M44 32h4a6 6 0 0 1 0 12h-5" />
        <path d="M24 20c-2-3 2-5 0-9M32 20c-2-3 2-5 0-9" />
        <circle cx="29" cy="36" r="3" fill="#FF7111" stroke="none" />
      </>
    ),
  },
];

const RULES = [
  'Be here 10 minutes before your turn. Not here when called? We move to the next person.',
  "The queue closes at the last wash of the day, so nobody waits for a slot that won't come.",
  "Online orders join the queue only once payment goes through. After that, they can't be cancelled. Walk-ins pay at the counter after their wash.",
];

function formatHour(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match) return value || '-';
  const hour = Number(match[1]);
  const minutes = match[2];
  const suffix = hour >= 12 ? 'pm' : 'am';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return minutes === '00' ? `${display}${suffix}` : `${display}:${minutes}${suffix}`;
}

function lastWashHour(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match) return '-';
  const hour = (Number(match[1]) - 1 + 24) % 24;
  return formatHour(`${String(hour).padStart(2, '0')}:${match[2]}`);
}

export default function Home() {
  const strip = useRef<HTMLDivElement>(null);
  const [wait, setWait] = useState('about 35 min');
  const [weekHours, setWeekHours] = useState({ queue_opens_at: '07:00', washes_start_at: '09:00', closes_at: '21:00' });
  const [sundayHours, setSundayHours] = useState({ queue_opens_at: '09:00', washes_start_at: '10:00', closes_at: '20:00' });

  useEffect(() => {
    let alive = true;
    api.estimate(1)
      .then((data) => {
        if (!alive || data.wait_minutes == null) return;
        setWait(`about ${data.wait_minutes} min`);
      })
      .catch(() => {});
    api.get<{ days: any[] }>('/store/hours')
      .then((data) => {
        if (!alive || !data.days?.length) return;
        setWeekHours(data.days[0]);
        setSundayHours(data.days[6] || data.days[0]);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  function step(direction: number) {
    const node = strip.current;
    if (!node) return;
    const first = node.querySelector('figure') as HTMLElement | null;
    const width = first ? first.getBoundingClientRect().width + 14 : 300;
    node.scrollBy({ left: direction * width, behavior: 'smooth' });
  }

  return (
    <div>
      <section className="bg-[#004fce] px-[max(5vw,16px)] pb-16 pt-8 text-white sm:pb-24 sm:pt-12">
        <div className="mx-auto grid max-w-[1240px] items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
          <div className="order-1 lg:col-start-1 lg:row-start-1">
            <h1 className="font-semibold leading-[1.02] tracking-[-0.02em] text-white text-[clamp(44px,6.6vw,84px)]">
              <span className="block">Wash.</span>
              <span className="block">Dry.</span>
              <span className="block">Unwind.</span>
            </h1>
            <p className="mt-6 max-w-[22em] text-[clamp(18px,1.6vw,21px)] font-light leading-[1.65] text-white">
              Fresh laundry. Good coffee. Shomolu.
            </p>
            <p className="mt-3 flex items-center gap-2.5 text-sm font-light text-white/90">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brass" />
              Your clothes spin. You breathe.
            </p>
          </div>

          <div className="relative order-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:order-none">
            <img
              src="/images/hero-laundromat.jpg"
              alt="A woman relaxing on a blue sofa with her phone while washers turn behind her"
              className="aspect-[4/4.3] w-full rounded-[28px] object-cover object-[60%_30%]"
            />
            <div className="absolute bottom-7 left-3 w-[220px] rounded-[20px] bg-white p-4 text-center shadow-[0_14px_34px_rgba(4,21,54,0.16)] sm:-left-7 sm:bottom-7 sm:w-[250px]">
              <p className="text-[13px] font-light text-slate">Estimated wait</p>
              <p className="mt-1 text-[30px] font-semibold leading-[1.1] text-accent">{wait}</p>
            </div>
          </div>

          <div className="order-3 mt-2 flex flex-wrap gap-3 lg:col-start-1 lg:row-start-2 lg:mt-0 lg:order-none">
            <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-full bg-brass px-6 text-base font-medium text-white transition hover:bg-[#e6640d]">
              Log in to join the queue
            </Link>
            <Link href="#prices" className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-white px-6 text-base font-medium text-white transition hover:bg-white hover:text-[#004fce]">
              See prices
            </Link>
          </div>
        </div>
      </section>

      <div ref={strip} className="flex snap-x gap-3.5 overflow-x-auto bg-[#00338a] px-[max(5vw,16px)] pb-2 pt-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Photos of SpinEase">
        {PHOTOS.map((photo) => (
          <figure key={photo.src} className="snap-start" style={{ flex: '0 0 clamp(200px,22vw,290px)' }}>
            <img src={photo.src} alt={photo.alt} loading="lazy" className="aspect-square w-full rounded-[20px] object-cover" />
            <figcaption className="px-1 pt-2.5 text-sm font-light text-white">{photo.caption}</figcaption>
          </figure>
        ))}
      </div>
      <div className="flex justify-end gap-2.5 bg-[#00338a] px-[max(5vw,16px)] pb-12 pt-2">
        <button type="button" onClick={() => step(-1)} aria-label="Previous photos" className="grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-white bg-white text-[#00338a]">
          <ChevronLeftIcon className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => step(1)} aria-label="Next photos" className="grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-white bg-white text-[#00338a]">
          <ChevronRightIcon className="h-5 w-5" />
        </button>
      </div>

      <section id="offer" className="bg-[#d9e5fd] px-[max(5vw,16px)] py-16 sm:py-24">
        <div className="mx-auto max-w-[1240px]">
          <h2 className="text-[clamp(30px,4.2vw,46px)] font-medium leading-[1.08] tracking-[-0.02em] text-ink">
            Do it yourself, or leave it with us.
          </h2>
          <div className="mt-9 grid gap-5 sm:grid-cols-2">
            {MAIN_OFFERS.map((item) => (
              <article key={item.title} className="overflow-hidden rounded-[24px] bg-white">
                <img src={item.src} alt={item.alt} loading="lazy" className="aspect-[16/10] w-full object-cover" />
                <div className="px-6 pb-7 pt-5">
                  <h3 className="text-[21px] font-medium leading-[1.3] text-ink">{item.title}</h3>
                  <p className="mt-2 text-sm font-light leading-[1.65] text-slate">{item.text}</p>
                  <Link href="/login" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-brass px-5 text-sm font-medium text-white transition hover:bg-[#e6640d]">
                    Log in to join the queue
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-white px-[max(5vw,16px)] py-12 sm:py-16">
        <div className="mx-auto grid max-w-[1240px] gap-5 sm:grid-cols-2">
          {EXTRA_OFFERS.map((item) => (
            <article
              key={item.title}
              className={`overflow-hidden rounded-[24px] ${item.tone === 'deep' ? 'bg-[#00338a] text-white' : 'bg-[#d9e5fd] text-ink'}`}
            >
              <img src={item.src} alt={item.alt} loading="lazy" className="aspect-[16/10] w-full object-cover" />
              <div className="px-6 pb-7 pt-5">
                <h3 className="text-[21px] font-medium leading-[1.3]">{item.title}</h3>
                <p className={`mt-2 text-sm font-light leading-[1.65] ${item.tone === 'deep' ? 'text-white/85' : 'text-slate'}`}>
                  {item.text}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="prices" className="bg-brass px-[max(5vw,16px)] py-16 text-white sm:py-24">
        <div className="mx-auto max-w-[1240px]">
          <h2 className="text-[clamp(30px,4.2vw,46px)] font-medium leading-[1.08] tracking-[-0.02em] text-white">
            Simple prices. Softer with every load.
          </h2>
          <div className="mt-8 max-w-[760px] overflow-hidden rounded-[24px] bg-white text-ink">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b-2 border-ink text-sm font-semibold text-ink">
                  <th className="p-4 text-left sm:px-5" />
                  <th className="p-4 text-right sm:px-5">Self-service</th>
                  <th className="p-4 text-right sm:px-5">Drop-off</th>
                </tr>
              </thead>
              <tbody className="text-sm font-light">
                <tr className="border-t border-lavender">
                  <th className="whitespace-nowrap p-4 text-left font-normal sm:px-5">1 wash</th>
                  <td className="p-4 text-right sm:px-5"><b className="block text-[22px] font-semibold text-ink">₦4,000</b></td>
                  <td className="p-4 text-right sm:px-5"><b className="block text-[22px] font-semibold text-ink">₦5,500</b></td>
                </tr>
                <tr className="border-t border-lavender">
                  <th className="whitespace-nowrap p-4 text-left font-normal sm:px-5">2 washes</th>
                  <td className="p-4 text-right sm:px-5"><b className="block text-[22px] font-semibold text-ink">₦7,600</b><small className="whitespace-nowrap text-xs text-slate">₦3,800 each</small></td>
                  <td className="p-4 text-right sm:px-5"><b className="block text-[22px] font-semibold text-ink">₦10,500</b><small className="whitespace-nowrap text-xs text-slate">₦5,250 each</small></td>
                </tr>
                <tr className="border-t border-lavender">
                  <th className="whitespace-nowrap p-4 text-left font-normal sm:px-5">3 washes</th>
                  <td className="p-4 text-right sm:px-5"><b className="block text-[22px] font-semibold text-ink">₦10,500</b><small className="whitespace-nowrap text-xs text-slate">₦3,500 each</small></td>
                  <td className="p-4 text-right text-slate sm:px-5">Not available</td>
                </tr>
                <tr className="border-t border-lavender bg-[#d9e5fd]">
                  <td colSpan={3} className="p-4 text-left text-sm font-light text-slate">
                    1 wash = 1 load, about 10 to 25 clothes depending on size. Every wash includes a dry, up to 10kg a load.
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-4 bg-brass px-5 py-4 text-white">
              <p className="max-w-[46em] text-sm font-light">
                Need more? Take as many packages as you like and mix them. Four 3-wash packages is 12 washes for ₦42,000, and three 2-wash drop-offs is 6 washes for ₦31,500. Every wash includes a dry, up to 10kg a load.
              </p>
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#004fce] px-6 text-base font-medium text-white transition hover:bg-[#00338a]">
                Log in to join the queue
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="bg-[#004fce] px-[max(5vw,16px)] py-16 text-white sm:py-24">
        <div className="mx-auto max-w-[1240px]">
          <h2 className="text-[clamp(30px,4.2vw,46px)] font-medium leading-[1.08] tracking-[-0.02em]">
            How it works
          </h2>
          <ol className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((item) => (
              <li key={item.title} className="rounded-[22px] bg-white p-5">
                <svg viewBox="0 0 64 64" fill="none" stroke="#041536" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" className="mb-4 h-16 w-16">
                  {item.icon}
                </svg>
                <h3 className="mb-1.5 text-[19px] font-medium leading-[1.3] text-ink">{item.title}</h3>
                <p className="text-sm font-light leading-[1.65] text-slate">{item.text}</p>
              </li>
            ))}
          </ol>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1.3fr]">
            <div className="rounded-[22px] bg-brass p-6">
              <h3 className="mb-3 text-[19px] font-medium">Hours</h3>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-5 gap-y-1.5 text-sm">
                <dt />
                <dd className="text-right text-xs font-normal text-white/85">Mon to Sat</dd>
                <dd className="text-right text-xs font-normal text-white/85">Sunday</dd>
                <dt className="font-light text-white/90">Book online from</dt>
                <dd className="text-right font-medium">{formatHour(weekHours.queue_opens_at)}</dd>
                <dd className="text-right font-medium">{formatHour(sundayHours.queue_opens_at)}</dd>
                <dt className="font-light text-white/90">Doors open, washes start</dt>
                <dd className="text-right font-medium">{formatHour(weekHours.washes_start_at)}</dd>
                <dd className="text-right font-medium">{formatHour(sundayHours.washes_start_at)}</dd>
                <dt className="font-light text-white/90">Last wash starts</dt>
                <dd className="text-right font-medium">{lastWashHour(weekHours.closes_at)}</dd>
                <dd className="text-right font-medium">{lastWashHour(sundayHours.closes_at)}</dd>
                <dt className="font-light text-white/90">We close</dt>
                <dd className="text-right font-medium">{formatHour(weekHours.closes_at)}</dd>
                <dd className="text-right font-medium">{formatHour(sundayHours.closes_at)}</dd>
              </dl>
            </div>
            <ul className="grid gap-3" aria-label="House rules">
              {RULES.map((rule) => (
                <li key={rule} className="flex items-start gap-3.5 rounded-[18px] bg-[#00338a] p-4 text-white">
                  <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-brass" />
                  <span className="text-sm font-light leading-[1.65]">{rule}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="inside" className="bg-white px-[max(5vw,16px)] py-16 sm:py-20">
        <div className="mx-auto max-w-[1240px]">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass">Inside</p>
          <h2 className="mt-2 text-[clamp(30px,4.2vw,46px)] font-medium leading-[1.08] tracking-[-0.02em] text-ink">
            Washer and dryer numbers
          </h2>
          <div className="mt-8 rounded-[24px] bg-[#f1f5fe] p-5 sm:p-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {MACHINE_NUMBERS.map(({ kind, number, caption, Icon }) => (
                <div key={caption} className="text-center">
                  <div className="relative flex aspect-[3/4] flex-col items-center justify-center rounded-[18px] bg-[#004fce] p-4 text-white">
                    <span className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-brass" />
                    <Icon className="h-8 w-8 text-white/90" />
                    <p className="mt-3 text-sm font-semibold uppercase tracking-[0.12em]">{kind}</p>
                    <p className="mt-1 text-[clamp(52px,6vw,76px)] font-semibold leading-none">{number}</p>
                  </div>
                  <p className="mt-3 text-sm font-medium text-ink">{caption}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="join" className="bg-[#00338a] px-[max(5vw,16px)] py-16 text-white sm:py-24">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <h2 className="text-[clamp(30px,4.2vw,46px)] font-medium leading-[1.08] tracking-[-0.02em]">
              Come by. Stay a while.
            </h2>
            <p className="mt-4 text-[17px] font-light leading-[1.65] text-[#c6d3ef]">
              Tell a friend who still does Saturdays with a bucket.
            </p>
            <div className="mt-7">
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-full bg-brass px-6 text-base font-medium text-white transition hover:bg-[#e6640d]">
                Log in to join the queue
              </Link>
            </div>
            <div className="mt-7 border-t border-lavender/20 pt-6">
              <h3 className="text-[19px] font-medium text-white">Your SpinEase account</h3>
              <p className="mt-1.5 text-sm font-light leading-[1.65] text-[#c6d3ef]">
                Join the queue, book a drop-off, add a coffee, and see every wash and what you&apos;ve spent.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href="/register" className="inline-flex min-h-12 items-center justify-center rounded-full bg-brass px-6 text-base font-medium text-white transition hover:bg-[#e6640d]">Sign up</Link>
                <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-full border border-white px-6 text-base font-medium text-white transition hover:bg-white hover:text-ink">Log in</Link>
              </div>
            </div>
          </div>

          <div id="visit" className="scroll-mt-24 rounded-[26px] bg-white p-6 text-ink sm:p-8">
            <a
              href="https://www.google.com/maps/search/?api=1&query=7+Bajulaye+Street,+Shomolu,+Lagos"
              target="_blank"
              rel="noopener noreferrer"
              className="relative mb-5 block aspect-[2/1] overflow-hidden rounded-[18px] bg-lavender"
              aria-label="7 Bajulaye Street, Shomolu, Lagos. Open in Google Maps"
            >
              <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 h-full w-full">
                <rect width="400" height="200" fill="#D9E5FD" />
                <g fill="none" stroke="#0252AD" strokeOpacity=".14">
                  <circle cx="200" cy="108" r="40" /><circle cx="200" cy="108" r="75" /><circle cx="200" cy="108" r="112" /><circle cx="200" cy="108" r="152" /><circle cx="200" cy="108" r="195" />
                </g>
                <ellipse cx="200" cy="150" rx="22" ry="6" fill="#041536" fillOpacity=".15" />
                <path d="M200 150c-4-14-34-38-34-66a34 34 0 0 1 68 0c0 28-30 52-34 66z" fill="#FF7111" />
                <circle cx="200" cy="84" r="20" fill="#fff" />
                <circle cx="200" cy="84" r="14" fill="none" stroke="#0252AD" strokeWidth="5" />
                <path d="M191 88c3-4 6 2 10-1s5-2 7-1" stroke="#08A4F8" strokeWidth="3" fill="none" strokeLinecap="round" />
              </svg>
              <span className="absolute bottom-3 left-3 rounded-xl bg-white px-3 py-1.5 text-sm font-medium leading-tight">
                7 Bajulaye Street, Shomolu
                <small className="block text-xs font-light text-slate">Tap for the map</small>
              </span>
            </a>
            <h3 className="mb-3.5 text-[19px] font-medium">Visit us</h3>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm font-normal">
              <dt className="font-light text-slate">Where</dt>
              <dd>7 Bajulaye Street,<br />Shomolu, Lagos</dd>
              <dt className="font-light text-slate">Call</dt>
              <dd><a href="tel:+2348031569517" className="font-medium text-accent">+234 803 156 9517</a></dd>
              <dt className="font-light text-slate">Email</dt>
              <dd><a href="mailto:admin@spineaselaundry.com" className="font-medium text-accent">admin@spineaselaundry.com</a></dd>
              <dt className="font-light text-slate">Social</dt>
              <dd className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <a
                  href="https://www.instagram.com/spinease_laundromat/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
                >
                  <InstagramIcon className="h-4 w-4" />
                  Instagram
                </a>
                <a
                  href="https://www.tiktok.com/@spinease.laundromat?_r=1&_t=ZS-9Bt3Fl5vKK5"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
                >
                  <TikTokIcon className="h-4 w-4" />
                  TikTok
                </a>
              </dd>
            </dl>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <a href="https://www.google.com/maps/search/?api=1&query=7+Bajulaye+Street,+Shomolu,+Lagos" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-brass px-5 text-sm font-medium text-white">Open in Google Maps</a>
              <a href="https://www.google.com/maps/dir/?api=1&destination=7+Bajulaye+Street,+Shomolu,+Lagos" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full border border-ink px-5 text-sm font-medium text-ink">Get directions</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
