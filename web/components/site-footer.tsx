import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="border-t border-lavender bg-white px-[max(5vw,16px)] py-10">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-5">
        <img src="/images/spinease-mark.png" alt="SpinEase" className="h-20 w-auto" />
        <p className="text-lg font-normal text-ink">Go gently. Come back soon.</p>
        <p className="text-sm font-light text-slate">
          <Link href="/terms" className="hover:text-accent">Terms</Link>
          {' · '}
          <Link href="/privacy" className="hover:text-accent">Privacy</Link>
          {' · '}
          <Link href="/refunds" className="hover:text-accent">Refund policy</Link>
        </p>
        <p className="text-sm font-light text-slate">
          SpinEase Laundromat &amp; Café · 7 Bajulaye Street, Shomolu, Lagos ·{' '}
          <a href="tel:+2348031569517" className="hover:text-accent">+234 803 156 9517</a>
          {' · '}
          <a href="mailto:admin@spineaselaundry.com" className="hover:text-accent">admin@spineaselaundry.com</a>
          {' · '}© {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  );
}
