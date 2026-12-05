import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Store | SpinEase',
  description:
    'Browse coffee, drinks, and laundry essentials. Build a basket, pay online or at the counter, and collect at the store.',
};

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return children;
}
