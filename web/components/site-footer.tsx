import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="bg-[#041536] px-[max(5vw,16px)] py-10 text-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-5">
        <img src="/images/spinease-logo-white.png" alt="SpinEase" className="h-16 w-auto" />
        <p className="text-lg font-normal text-white">Wash. Dry. Unwind.</p>
        <p className="text-sm font-light text-white/80">
          <a
            href="https://www.instagram.com/spinease_laundromat/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-brass"
          >
            Instagram
          </a>
          {' | '}
          <a
            href="https://www.tiktok.com/@spinease.laundromat"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-brass"
          >
            TikTok
          </a>
          : @spinease.laundromat
        </p>
        <p className="text-sm font-light text-white/80">
          <Link href="/terms" className="hover:text-brass">Terms</Link>
          {' · '}
          <Link href="/privacy" className="hover:text-brass">Privacy</Link>
          {' · '}
          <Link href="/refunds" className="hover:text-brass">Refund policy</Link>
        </p>
        <p className="text-sm font-light text-white/80">
          SpinEase Laundromat &amp; Café · 7 Bajulaye Street, Shomolu, Lagos ·{' '}
          <a href="tel:+2348031569517" className="hover:text-brass">+234 803 156 9517</a>
          {' · '}
          <a href="mailto:admin@spineaselaundry.com" className="hover:text-brass">admin@spineaselaundry.com</a>
          {' · '}© {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  );
}
