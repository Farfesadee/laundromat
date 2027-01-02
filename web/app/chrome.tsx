'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Nav } from './nav';
import { SiteFooter } from '../components/site-footer';
import { InternalNav } from '../components/internal-nav';
import { useAuth } from '../lib/auth';

function isSection(pathname: string, section: string) {
  return pathname === section || pathname.startsWith(`${section}/`);
}

const INTERNAL_ROLES = ['owner', 'super_admin', 'staff', 'manager'];

export function Chrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { user, loading } = useAuth();

  const internal =
    isSection(pathname, '/admin') || isSection(pathname, '/staff') || isSection(pathname, '/owner');
  const staffLogin = pathname === '/staff/login';
  const internalSurface = internal && !staffLogin;
  const storefront = isSection(pathname, '/store');
  const tvBoard = pathname === '/tv';
  const showFooter = !internal && !storefront && !tvBoard;
  const customerHome = Boolean(user && user.role === 'customer');
  const customerLanding =
    customerHome && (pathname === '/' || pathname === '/login' || pathname === '/register');

  const isOwner = user?.role === 'owner' || user?.role === 'super_admin';
  const internalUser = Boolean(user && INTERNAL_ROLES.includes(user.role || ''));
  const dashboard = isOwner ? '/admin' : '/staff';
  const staffInAdmin = internalUser && pathname === '/admin' && !isOwner;
  const storePreview = internalUser && storefront;
  const returningToDashboard =
    !loading &&
    (staffInAdmin || (internalUser && !internalSurface && !storefront && !tvBoard));

  useEffect(() => {
    if (returningToDashboard) router.replace(dashboard);
    else if (customerLanding) router.replace('/book');
  }, [returningToDashboard, dashboard, customerLanding, router]);

  if (customerLanding) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <div className="text-center">
          <p className="eyebrow">Your account</p>
          <p className="mt-2 text-sm text-muted">Taking you to your bookings.</p>
        </div>
      </main>
    );
  }

  if (returningToDashboard) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <div className="text-center">
          <p className="eyebrow">Staff session</p>
          <p className="mt-2 text-sm text-muted">Taking you back to your dashboard.</p>
        </div>
      </main>
    );
  }

  if (internalSurface || storePreview) {
    return (
      <>
        <InternalNav />
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
          {children}
        </main>
      </>
    );
  }

  return (
    <>
      {!internal && !tvBoard && <Nav />}
      <main
        className={`mx-auto w-full flex-1 px-5 py-6 sm:px-6 sm:py-8 ${
          internal ? 'max-w-4xl' : 'max-w-6xl'
        }`}
      >
        {children}
      </main>
      {showFooter && <SiteFooter />}
    </>
  );
}
