import 'react-phone-number-input/style.css';
import './globals.css';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { AuthProvider } from '../lib/auth';
import { Chrome } from './chrome';

const poppins = localFont({
  src: [
    { path: '../fonts/Poppins-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../fonts/Poppins-Medium.ttf', weight: '500', style: 'normal' },
    { path: '../fonts/Poppins-SemiBold.ttf', weight: '600', style: 'normal' },
    { path: '../fonts/Poppins-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SpinEase | Laundromat and Cafe',
  description:
    'Self-service laundry and a little cafe in Shomolu. Book a wash, follow the live queue, and collect fresh laundry the same day.',
  openGraph: {
    title: 'SpinEase | Laundromat and Cafe',
    description: 'Fresh laundry, more time for life. SpinEase in Shomolu, Lagos.',
    type: 'website',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${poppins.variable} flex min-h-screen flex-col`}>
        <AuthProvider>
          <Chrome>{children}</Chrome>
        </AuthProvider>
      </body>
    </html>
  );
}
