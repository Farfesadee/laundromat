'use client';
import { useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { ApiError, api, tokens } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PhoneField, isValidPhoneNumber, normalizePhone } from '../../components/phone-field';
import { CheckCircleIcon, EyeIcon, EyeOffIcon } from '../../components/icons';

type Field = keyof typeof emptyForm;

const emptyForm = {
  name: '',
  call: '',
  phone: '',
  email: '',
  password: '',
};

export default function Register() {
  const { refresh } = useAuth();
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [reminders, setReminders] = useState(true);
  const [marketing, setMarketing] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const rules = [
    { label: 'At least 8 characters', met: form.password.length >= 8 },
    { label: 'Includes a letter', met: /[A-Za-z]/.test(form.password) },
    { label: 'Includes a number', met: /\d/.test(form.password) },
  ];
  const passwordReady = rules.every((rule) => rule.met);

  const set = (key: Field) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setErrors((current) => ({ ...current, [key]: '' }));
    setError('');
  };

  function validate() {
    const next: Partial<Record<Field, string>> = {};
    if (!form.name.trim()) next.name = 'Enter your full name.';
    if (!form.call.trim()) next.call = 'Tell us what to call you.';
    const phone = normalizePhone(form.phone);
    if (!phone || !isValidPhoneNumber(phone)) next.phone = 'Enter a valid phone number.';
    if (!form.email.trim()) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Enter a valid email address.';
    }
    if (!form.password) next.password = 'Create a password.';
    else if (!passwordReady) next.password = 'Meet all three password rules below.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!validate()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.post<any>('/auth/register', {
        first_name: form.name.trim(),
        preferred_name: form.call.trim(),
        phone: normalizePhone(form.phone),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        marketing_opt_in: marketing,
      });
      tokens.save(result.access_token, result.refresh_token);
      await refresh();
      window.location.href = '/book';
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'We could not create your account. Please try again.');
    }
    setBusy(false);
  }

  const fieldClass = (key: Field) =>
    `min-h-12 rounded-[14px] border-[1.5px] bg-white px-3.5 text-base text-ink outline-none focus:border-accent ${
      errors[key] ? 'border-[#c98b84]' : 'border-line'
    }`;

  return (
    <div className="min-h-screen bg-[#eef3fe]">
      <main className="mx-auto max-w-[1240px] px-5 pb-20 pt-6 sm:px-[4vw] sm:pt-10">
        <div className="mx-auto grid max-w-[960px] overflow-hidden rounded-[28px] bg-white md:grid-cols-2">
          <img
            src="/images/artifact-woman.jpg"
            alt="A customer relaxing on the sofa with her phone"
            className="h-[180px] w-full object-cover md:h-full"
          />
          <div className="p-6 sm:p-10">
            <h1 className="text-[clamp(28px,3.4vw,40px)] font-medium leading-[1.1] tracking-[-0.02em] text-ink">
              Come on in.
            </h1>
            <p className="mt-1.5 text-base font-light text-slate">
              One account for the queue, drop-offs, coffee and your wash history.
            </p>

            <form className="mt-6 grid gap-3.5" onSubmit={submit} noValidate>
              <label className="grid gap-1.5 text-sm font-normal text-ink" htmlFor="su-name">
                <span>Full name<span className="text-[#b4553f]"> *</span></span>
                <input id="su-name" className={fieldClass('name')} autoComplete="name" value={form.name} onChange={set('name')} aria-invalid={Boolean(errors.name)} />
                {errors.name && <span className="text-xs text-[#8d3f36]">{errors.name}</span>}
              </label>

              <label className="grid gap-1.5 text-sm font-normal text-ink" htmlFor="su-call">
                <span>What should we call you?<span className="text-[#b4553f]"> *</span></span>
                <input id="su-call" className={fieldClass('call')} autoComplete="nickname" placeholder="Tolu, Aunty Bisi, Mr T..." value={form.call} onChange={set('call')} aria-invalid={Boolean(errors.call)} />
                {errors.call && <span className="text-xs text-[#8d3f36]">{errors.call}</span>}
              </label>

              <PhoneField
                id="su-phone"
                label="Phone number"
                value={form.phone}
                onChange={(value) => {
                  setForm((current) => ({ ...current, phone: value }));
                  setErrors((current) => ({ ...current, phone: '' }));
                }}
                placeholder="0810 114 3265"
                error={errors.phone}
                required
              />

              <label className="grid gap-1.5 text-sm font-normal text-ink" htmlFor="su-email">
                <span>Email<span className="text-[#b4553f]"> *</span></span>
                <input id="su-email" type="email" className={fieldClass('email')} autoComplete="email" value={form.email} onChange={set('email')} aria-invalid={Boolean(errors.email)} />
                {errors.email && <span className="text-xs text-[#8d3f36]">{errors.email}</span>}
              </label>

              <div className="grid gap-1.5">
                <label className="text-sm font-normal text-ink" htmlFor="su-pw">
                  Password<span className="text-[#b4553f]"> *</span>
                </label>
                <div className="relative w-full">
                  <input
                    id="su-pw"
                    type={showPassword ? 'text' : 'password'}
                    className={`${fieldClass('password')} w-full pr-12`}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={set('password')}
                    aria-invalid={Boolean(errors.password)}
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
                {errors.password && <span className="text-xs text-[#8d3f36]">{errors.password}</span>}
                <ul className="mt-1 grid gap-1" aria-label="Password requirements">
                  {rules.map((rule) => (
                    <li key={rule.label} className={`flex items-center gap-2 text-xs ${rule.met ? 'text-[#0a7a4f]' : 'text-slate'}`}>
                      {rule.met ? (
                        <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-line" />
                      )}
                      {rule.label}
                    </li>
                  ))}
                </ul>
              </div>

              <label className="flex items-center gap-2.5 text-sm font-light text-slate" htmlFor="su-news">
                <input id="su-news" type="checkbox" checked={reminders} onChange={(e) => setReminders(e.target.checked)} className="h-5 w-5 shrink-0 accent-accent" />
                Send me gentle reminders when my laundry is ready
              </label>
              <label className="flex items-center gap-2.5 text-sm font-light text-slate" htmlFor="su-updates">
                <input id="su-updates" type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="h-5 w-5 shrink-0 accent-accent" />
                Send me news and updates from SpinEase
              </label>
              <p className="text-xs font-light text-slate">
                By creating an account you agree to our <Link href="/terms" className="text-accent hover:underline">Terms</Link> and <Link href="/privacy" className="text-accent hover:underline">Privacy policy</Link>.
              </p>
              {error && (
                <p role="alert" className="rounded-xl border border-[#e7c9c4] bg-[#fbefed] px-3 py-2 text-sm text-[#8d3f36]">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center justify-center rounded-full bg-brass px-6 text-base font-medium text-white transition hover:bg-[#e85f00] disabled:opacity-50">
                {busy ? 'Creating account...' : 'Create account'}
              </button>
            </form>

            <p className="mt-4 text-sm font-light text-slate">
              Already have an account? <Link href="/login" className="font-medium text-accent hover:underline">Log in</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
