'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ApiError, api, tokens } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { Logo } from '../../../components/ui';
import { CloseIcon } from '../../../components/icons';

type StaffName = { id: string; name: string };

export default function StaffLogin() {
  const { refresh } = useAuth();
  const [names, setNames] = useState<StaffName[]>([]);
  const [selected, setSelected] = useState<StaffName | null>(null);
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api.get<StaffName[]>('/auth/staff/names')
      .then((rows) => { if (alive) setNames(rows); })
      .catch(() => { if (alive) setNames([]); });
    return () => { alive = false; };
  }, []);

  async function finish(result: any) {
    tokens.save(result.access_token, result.refresh_token);
    await refresh();
    window.location.href = result.role === 'owner' || result.role === 'super_admin' ? '/admin' : '/staff';
  }

  async function signInWithPin() {
    if (!selected || pin.length !== 4) return;
    setBusy(true);
    setError('');
    try {
      await finish(await api.post<any>('/auth/staff/pin-login', { name: selected.name, pin }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not sign you in. Please try again.');
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await finish(await api.post<any>('/auth/staff/login', { email, password }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not sign you in. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function press(key: string) {
    if (key === 'clear') return setPin('');
    if (key === 'back') return setPin((value) => value.slice(0, -1));
    setPin((value) => (value.length < 4 ? value + key : value));
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

  return (
    <div className="mx-auto max-w-md py-4 sm:py-10">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/" aria-label="SpinEase home">
          <Logo />
        </Link>
        <Link href="/" className="text-sm font-medium text-muted transition hover:text-ink">
          Back to site
        </Link>
      </div>

      <div className="rounded-2xl border border-line bg-white p-6 sm:p-8">
        <p className="eyebrow">Staff access</p>
        <h1 className="display mt-3 text-3xl text-ink">Who is on the desk?</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Tap your name, then enter your 4-digit PIN.
        </p>

        <div className="mt-5 flex gap-2 border-b border-line pb-3 text-sm">
          <button type="button" onClick={() => { setMode('pin'); setError(''); }} className={`font-semibold ${mode === 'pin' ? 'text-accent' : 'text-muted'}`}>
            Name and PIN
          </button>
          <span className="text-line">/</span>
          <button type="button" onClick={() => { setMode('password'); setError(''); }} className={`font-semibold ${mode === 'password' ? 'text-accent' : 'text-muted'}`}>
            Email and password
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-[#e7c9c4] bg-[#fbefed] px-3 py-2 text-sm text-[#8d3f36]">
            {error}
          </p>
        )}

        {mode === 'pin' ? (
          <>
            <div className="mt-5 grid grid-cols-2 gap-2">
              {names.length ? names.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => { setSelected(person); setPin(''); setError(''); }}
                  className={`min-h-[64px] rounded-xl border px-3 text-left text-sm font-semibold transition ${
                    selected?.id === person.id ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-white text-ink hover:border-accent/40'
                  }`}
                >
                  {person.name}
                </button>
              )) : (
                <p className="col-span-2 text-sm text-muted">
                  No staff accounts are available yet. Use email and password instead.
                </p>
              )}
            </div>

            <div className="mt-5 flex justify-center gap-3" aria-label="PIN entered">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-3.5 w-3.5 rounded-full border-2 border-accent ${i < pin.length ? 'bg-accent' : ''}`} />
              ))}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2">
              {keys.map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={!selected || busy}
                  onClick={() => press(key)}
                  className="grid min-h-[56px] place-items-center rounded-xl border border-line bg-white text-lg font-semibold text-ink transition hover:bg-accent-soft disabled:opacity-40"
                >
                  {key === 'back' ? <CloseIcon className="h-5 w-5" /> : key === 'clear' ? 'Clear' : key}
                </button>
              ))}
            </div>

            <button type="button" disabled={!selected || pin.length !== 4 || busy} onClick={signInWithPin} className="btn mt-4 w-full">
              {busy ? 'Signing in...' : 'Sign in'}
            </button>
          </>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={signInWithPassword}>
            <div>
              <label htmlFor="email" className="label mb-1.5 block">Work email</label>
              <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            </div>
            <div>
              <label htmlFor="password" className="label mb-1.5 block">Password</label>
              <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <button type="submit" className="btn w-full" disabled={busy || !email || !password}>
              {busy ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
