'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../lib/auth';
import { hasCapability } from '../lib/capabilities';
import { Logo } from './ui';
import { SignOutButton } from './confirm';
import { ClockIcon, UserIcon, RegisterIcon, BasketIcon, ChartIcon, StoreIcon } from './icons';

type NavLink = { href: string; label: string; Icon: typeof ChartIcon };

const ADMIN_LINKS: NavLink[] = [
  { href: '/owner', label: 'Owner', Icon: ChartIcon },
  { href: '/admin', label: 'Console', Icon: ChartIcon },
  { href: '/staff/pos', label: 'Counter', Icon: RegisterIcon },
  { href: '/staff/queue', label: 'Queue', Icon: ClockIcon },
  { href: '/staff/customers', label: 'Customers', Icon: UserIcon },
  { href: '/store', label: 'View store', Icon: StoreIcon },
];

const STAFF_LINKS: NavLink[] = [
  { href: '/staff', label: 'Now', Icon: ChartIcon },
  { href: '/staff/queue', label: 'Today', Icon: ClockIcon },
  { href: '/staff/drop-off', label: 'Drop-off', Icon: BasketIcon },
  { href: '/staff/pos', label: 'Sell', Icon: RegisterIcon },
  { href: '/staff/reports', label: 'Reports', Icon: ChartIcon },
  { href: '/staff/customers', label: 'Customers', Icon: UserIcon },
  { href: '/store', label: 'View store', Icon: StoreIcon },
];

function visibleForStaff(link: NavLink, capabilities: string[]) {
  if (link.href === '/staff') return true;
  if (link.href === '/staff/queue') {
    return (
      hasCapability(capabilities, 'queue.manage') ||
      hasCapability(capabilities, 'wash.move') ||
      hasCapability(capabilities, 'wash.remove')
    );
  }
  if (link.href === '/staff/pos') {
    return (
      hasCapability(capabilities, 'orders.create') ||
      hasCapability(capabilities, 'pos.sell') ||
      hasCapability(capabilities, 'payments.collect')
    );
  }
  if (link.href === '/staff/customers') {
    return hasCapability(capabilities, 'checkin.manage');
  }
  if (link.href === '/staff/drop-off') {
    return hasCapability(capabilities, 'orders.create');
  }
  return true;
}

export function InternalNav() {
  const { user } = useAuth();
  const pathname = usePathname() || '';
  const isAdmin = user?.role === 'owner' || user?.role === 'super_admin';
  const capabilities = user?.capabilities || [];
  const links = isAdmin ? ADMIN_LINKS : STAFF_LINKS.filter((link) => visibleForStaff(link, capabilities));
  const name = user?.preferred_name || user?.name || user?.email || '';
  const home = isAdmin ? '/admin' : '/staff';

  const active = (href: string) => {
    if (href === '/') return false;
    if (href === '/staff' || href === '/admin') return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={home} aria-label="SpinEase staff home" className="shrink-0">
            <Logo />
          </Link>
          <span className="hidden rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-accent sm:inline">
            {isAdmin ? 'Admin' : 'Staff'}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="hidden max-w-[12rem] truncate text-sm text-muted md:inline">{name}</span>
          <SignOutButton redirect="/staff/login" />
        </div>
      </div>
      <nav aria-label="Staff sections" className="border-t border-line/70">
        <div className="no-scrollbar mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-3 py-2 sm:px-5">
          {links.map(({ href, label, Icon }) => {
            const isActive = active(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={isActive ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-accent text-white'
                    : 'text-muted hover:bg-accent-soft hover:text-accent'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
