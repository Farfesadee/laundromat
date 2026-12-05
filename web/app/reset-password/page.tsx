'use client';
import { Suspense, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ApiError, api } from '../../lib/api';
import { Logo } from '../../components/ui';
import { EyeIcon, EyeOffIcon } from '../../components/icons';

export const dynamic = 'force-dynamic';

function Inner() {
  const sp = useSearchParams();
  const token = sp.get('token') || '';
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/password-reset/confirm', { token, password });
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not reset your password. Please try again.');
    }
    setBusy(false);
  }

  return (
    <div className="min-h-screen bg-[#eef3fe]">
      <header className="border-b border-line bg-white px-5 py-3 sm:px-[4vw]">
        <Link href="/" aria-label="Back to SpinEase home"><Logo /></Link>
      </header>
      <main className="mx-auto max-w-md px-5 py-10 sm:px-[4vw]">
        <div className="card">
          <p className="eyebrow">Account</p>
          <h1 className="display mt-2 text-3xl text-ink">Reset your password.</h1>
          {done ? (
            <div className="mt-5 space-y-4">
              <p className="text-sm leading-6 text-muted">Your password has been changed. You can sign in now.</p>
              <Link href="/login" className="btn w-full">Go to sign in</Link>
            </div>
          ) : (
            <form className="mt-5 grid gap-3" onSubmit={submit}>
              {error && <p role="alert" className="rounded-xl border border-[#e7c9c4] bg-[#fbefed] px-3 py-2 text-sm text-[#8d3f36]">{error}</p>}
              <label className="grid gap-1.5 text-sm text-ink" htmlFor="new-password">
                New password
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    className="input pr-12"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-2 my-auto grid h-9 w-9 place-items-center rounded-lg text-muted"
                  >
                    {showPassword ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                  </button>
                </div>
              </label>
              <button type="submit" disabled={busy || !token || !password} className="btn w-full">
                {busy ? 'Saving...' : 'Set new password'}
              </button>
              {!token && <p className="text-xs text-muted">This link is missing its reset token. Request a new one from the sign in page.</p>}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export default function ResetPassword() {
  return <Suspense><Inner /></Suspense>;
}
