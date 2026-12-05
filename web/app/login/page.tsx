'use client';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { ApiError, api, tokens } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { isValidPhoneNumber, normalizePhone } from '../../components/phone-field';
import { EyeIcon, EyeOffIcon } from '../../components/icons';

export default function Login() {
  const { refresh } = useAuth();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const messages: Record<string, string> = {
      google_cancelled: 'Google sign in was cancelled. Try again or use your phone and password.',
      google_state: 'That sign in attempt expired. Please try again.',
      google_unavailable: 'Google sign in is not available right now.',
      google_exchange: 'Google could not complete the sign in. Please try again.',
      google_email: 'Google did not return a verified email address. Use your phone and password instead.',
      google_conflict: 'This Google account is linked to a different customer record. Please contact the store.',
    };
    const code = params.get('error');
    if (code && messages[code]) setError(messages[code]);
  }, []);

  async function requestReset() {
    if (!resetEmail.includes('@')) {
      setError('Enter the email address for your account.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/password-reset/request', { email: resetEmail });
      setResetSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not send the reset email. Please try again.');
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = normalizePhone(identity);
    const body = value.includes('@')
      ? { email: value, password }
      : { phone: value, password };
    if (!value.includes('@') && !isValidPhoneNumber(value)) {
      setError('Enter a valid phone number or email address.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api.post<any>('/auth/login', body);
      tokens.save(result.access_token, result.refresh_token);
      await refresh();
      const params = new URLSearchParams(window.location.search);
      const next = params.get('next') || '';
      window.location.href = next.startsWith('/') && !next.startsWith('//') ? next : '/book';
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not sign you in. Please try again.');
    }
    setBusy(false);
  }

  return (
    <div className="min-h-screen bg-[#eef3fe]">
      <main className="mx-auto max-w-[1240px] px-5 pb-20 pt-6 sm:px-[4vw] sm:pt-10">
        <div className="mx-auto grid max-w-[960px] overflow-hidden rounded-[28px] bg-white md:grid-cols-2">
          <img
            src="/images/service-cafe.jpg"
            alt="A hot coffee in a blue SpinEase cup"
            className="h-[180px] w-full object-cover md:h-full"
          />
          <div className="p-6 sm:p-10">
            <h1 className="text-[clamp(28px,3.4vw,40px)] font-medium leading-[1.1] tracking-[-0.02em] text-ink">
              Welcome back.
            </h1>
            <p className="mt-1.5 text-base font-light text-slate">Your corner is just as you left it.</p>

            <form className="mt-6 grid gap-3.5" onSubmit={submit}>
              <label className="grid gap-1.5 text-sm font-normal text-ink" htmlFor="login-id">
                Phone number or email
                <input
                  id="login-id"
                  className="min-h-12 rounded-[14px] border-[1.5px] border-line bg-white px-3.5 text-base text-ink outline-none focus:border-accent"
                  autoComplete="username"
                  required
                  value={identity}
                  onChange={(e) => { setIdentity(e.target.value); setError(''); }}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-normal text-ink" htmlFor="login-password">
                Password
                <div className="relative w-full">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    className="min-h-12 w-full rounded-[14px] border-[1.5px] border-line bg-white px-3.5 pr-12 text-base text-ink outline-none focus:border-accent"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-2 my-auto grid h-10 w-10 place-items-center rounded-lg text-slate transition hover:bg-accent-soft hover:text-accent"
                  >
                    {showPassword ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                  </button>
                </div>
              </label>
              <button type="button" onClick={() => setResetSent(false)} className="justify-self-start py-1 text-sm text-accent hover:underline">
                Forgot your password?
              </button>
              <div className="rounded-xl bg-[#eef3fe] p-3">
                <p className="text-sm font-light text-slate">Enter your email and we will send a reset link.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    type="email"
                    className="input min-h-10 flex-1"
                    placeholder="you@example.com"
                    value={resetEmail}
                    onChange={(e) => { setResetEmail(e.target.value); setResetSent(false); }}
                  />
                  <button type="button" onClick={requestReset} disabled={busy || !resetEmail} className="btn btn-sm">
                    Send reset link
                  </button>
                </div>
                {resetSent && (
                  <p className="mt-2 text-sm text-[#0a7a4f]">If that email has an account, a reset link is on its way.</p>
                )}
              </div>
              {error && (
                <p role="alert" className="rounded-xl border border-[#e7c9c4] bg-[#fbefed] px-3 py-2 text-sm text-[#8d3f36]">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center justify-center rounded-full bg-brass px-6 text-base font-medium text-white transition hover:bg-[#e85f00] disabled:opacity-50">
                {busy ? 'Logging in...' : 'Log in'}
              </button>
            </form>

            <p className="mt-4 text-sm font-light text-slate">
              New here? <Link href="/register" className="font-medium text-accent hover:underline">Create an account</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
