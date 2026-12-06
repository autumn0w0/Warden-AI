'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';

type DemoAccountPageProps = {
  mode: 'login' | 'register';
};

export function DemoAccountPage({ mode }: DemoAccountPageProps) {
  const router = useRouter();
  const isRegister = mode === 'register';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push('/');
  }

  return (
    <main className="min-h-screen w-full flex flex-col md:flex-row bg-[#F7F2EB]">
      <section className="w-full md:w-1/2 bg-[#380914] text-white p-8 md:p-14 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg border border-white/30 flex items-center justify-center bg-white/5">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="font-serif text-2xl font-bold tracking-tight">Warden AI</span>
        </div>

        <div className="relative z-10 my-10 space-y-8 max-w-lg">
          <div className="space-y-3">
            <h1 className="font-serif text-4xl lg:text-5xl font-bold tracking-tight leading-[1.15]">
              Know the risk before your AI ships.
            </h1>
            <p className="text-[#E5CBD2] text-sm lg:text-base leading-relaxed">
              Explore AI system audits, risk findings, and audit-ready reports in the Warden AI demo.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/25 p-6">
            <p className="font-serif text-2xl font-bold">Presentation mode</p>
            <p className="mt-2 text-sm leading-relaxed text-[#D8BCC3]">
              No account is created. Form details are not sent or stored; submit to open the demo dashboard.
            </p>
          </div>
        </div>

        <div className="relative z-10 pt-6 border-t border-white/15 grid grid-cols-3 gap-4">
          <div>
            <p className="font-serif text-3xl font-bold">5</p>
            <p className="text-xs text-[#D8BCC3] mt-0.5">risk areas</p>
          </div>
          <div className="border-l border-white/15 pl-4">
            <p className="font-serif text-3xl font-bold">0 to 100</p>
            <p className="text-xs text-[#D8BCC3] mt-0.5">risk score</p>
          </div>
          <div className="border-l border-white/15 pl-4">
            <p className="font-serif text-3xl font-bold">PDF</p>
            <p className="text-xs text-[#D8BCC3] mt-0.5">audit report</p>
          </div>
        </div>
      </section>

      <section className="w-full md:w-1/2 flex items-center justify-center p-8 md:p-14 lg:p-20 bg-[#F7F2EB]">
        <div className="max-w-md w-full space-y-6">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] font-semibold text-[#7A6660]">
              Warden AI demo
            </p>
            <h2 className="font-serif text-3xl lg:text-4xl font-bold tracking-tight text-[#2A0913] mt-2">
              {isRegister ? 'Create your demo profile' : 'Welcome back'}
            </h2>
            <p className="text-sm text-[#7A6660] mt-2">
              {isRegister
                ? 'Enter any details to continue to the presentation.'
                : 'Use the demo form to continue to your workspace.'}
            </p>
          </div>

          <form
            aria-label={isRegister ? 'Demo registration form' : 'Demo login form'}
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            {isRegister && (
              <label className="block space-y-1.5 text-sm font-medium text-[#2A0913]">
                Name
                <input
                  type="text"
                  name="name"
                  autoComplete="name"
                  required
                  className="w-full rounded-xl border border-[#D5C7B8] bg-white px-4 py-3 font-normal outline-none transition focus:border-[#4A101D] focus:ring-2 focus:ring-[#4A101D]/15"
                />
              </label>
            )}
            <label className="block space-y-1.5 text-sm font-medium text-[#2A0913]">
              Email
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                className="w-full rounded-xl border border-[#D5C7B8] bg-white px-4 py-3 font-normal outline-none transition focus:border-[#4A101D] focus:ring-2 focus:ring-[#4A101D]/15"
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-[#2A0913]">
              Password
              <input
                type="password"
                name="password"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                required
                className="w-full rounded-xl border border-[#D5C7B8] bg-white px-4 py-3 font-normal outline-none transition focus:border-[#4A101D] focus:ring-2 focus:ring-[#4A101D]/15"
              />
            </label>

            {isRegister && (
              <label className="block space-y-1.5 text-sm font-medium text-[#2A0913]">
                Confirm password
                <input
                  type="password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  required
                  className="w-full rounded-xl border border-[#D5C7B8] bg-white px-4 py-3 font-normal outline-none transition focus:border-[#4A101D] focus:ring-2 focus:ring-[#4A101D]/15"
                />
              </label>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-[#4A101D] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#5F1525] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A101D]"
            >
              {isRegister ? 'Create demo account' : 'Continue to dashboard'}
            </button>
          </form>

          <p className="text-center text-sm text-[#7A6660]">
            {isRegister ? 'Already have a profile?' : 'New to Warden AI?'}{' '}
            <Link
              href={isRegister ? '/login' : '/register'}
              className="font-semibold text-[#4A101D] underline underline-offset-2"
            >
              {isRegister ? 'Sign in' : 'Create a demo profile'}
            </Link>
          </p>

          <div className="flex items-center justify-center gap-1.5 text-xs text-[#8C7B80] pt-2">
            <ShieldCheck className="w-4 h-4 text-[#6B5A5F]" aria-hidden="true" />
            <span>Demo only: credentials are never transmitted or saved</span>
          </div>
        </div>
      </section>
    </main>
  );
}
