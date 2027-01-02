'use client';
import Link from 'next/link';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '../lib/auth';
import { Logo } from '../components/ui';
import { CloseIcon, MenuIcon } from '../components/icons';
import { SignOutButton } from '../components/confirm';

const LINKS = [
  { href: '/#offer', label: 'What we offer' },
  { href: '/#prices', label: 'Prices' },
  { href: '/#how', label: 'How it works' },
  { href: '/#visit', label: 'Visit' },
];

export function Nav() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const pathname = usePathname() || '';
  const authPage = pathname === '/login' || pathname === '/register';

  const dashboard =
    user?.role === 'owner' || user?.role === 'super_admin'
      ? '/admin'
      : user?.role === 'staff' || user?.role === 'manager'
        ? '/staff'
        : null;
  const name = user?.preferred_name || user?.name || user?.email || '';
  const isCustomer = user?.role === 'customer';
  const homeHref = isCustomer ? '/book' : '/';
  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:h-20 sm:px-6">
        <Link href={homeHref} onClick={close} aria-label="SpinEase Laundromat & Café home" className="shrink-0">
          <Logo />
        </Link>

        {!isCustomer && (
          <nav className="hidden items-center gap-7 text-sm text-muted lg:flex">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="transition hover:text-ink">
                {link.label}
              </Link>
            ))}
          </nav>
        )}

        {!authPage && <div className="flex items-center gap-2 sm:gap-4">
          {user ? (
            <>
              {dashboard && (
                <Link
                  href={dashboard}
                  className="hidden text-sm font-semibold text-ink transition hover:text-accent md:inline"
                >
                  Dashboard
                </Link>
              )}
              {!isCustomer && (
                <Link
                  href="/orders"
                  className="hidden text-sm text-muted transition hover:text-ink md:inline"
                >
                  My bookings
                </Link>
              )}
              {!isCustomer && <span className="hidden max-w-[12rem] truncate text-sm text-muted lg:inline">{name}</span>}
              <SignOutButton className="btn btn-ghost btn-sm" />
            </>
          ) : (
            <>
              <Link href="/login" className="whitespace-nowrap text-xs font-medium text-ink transition hover:text-accent sm:text-sm">
                Log in
              </Link>
              <Link href="/register" className="inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-full bg-brass px-3 text-xs font-medium text-white transition hover:bg-[#e85f00] sm:min-h-10 sm:px-5 sm:text-sm">
                Sign up
              </Link>
            </>
          )}
        </div>}

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-white text-ink lg:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
        >
          {open ? <CloseIcon className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-line bg-paper lg:hidden">
          <div className="mx-auto max-w-6xl px-5 py-4 sm:px-6">
            {!isCustomer && (
              <nav className="flex flex-col">
                {LINKS.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={close}
                    className="border-b border-line py-3 text-sm font-medium text-ink last:border-0"
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}

            {!authPage && user && (
              <div className={`flex flex-col gap-2 sm:hidden ${isCustomer ? '' : 'mt-4'}`}>
                {dashboard && (
                  <Link href={dashboard} onClick={close} className="btn btn-ghost">
                    Dashboard
                  </Link>
                )}
                <Link href="/orders" onClick={close} className="btn btn-ghost">
                  My bookings
                </Link>
                <SignOutButton className="btn" onBeforeAsk={close} />
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
