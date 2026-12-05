// app/(auth)/page.tsx
'use client';

import React, { useActionState, useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { loginAction, getLoginLockStatusAction } from './actions';

function LoginForm() {
  const [state, formAction, isPending] = useActionState(loginAction, null);
  const searchParams = useSearchParams();
  const isResetSuccess = searchParams.get('reset') === 'success';
  const isSessionExpired = searchParams.get('expired') === '1';

  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  // Sync active lockdown state from server action responses
  useEffect(() => {
    if (state?.lockedUntil && state.lockedUntil > Date.now()) {
      setLockedUntil(state.lockedUntil);
      setRemainingSeconds(Math.max(1, Math.ceil((state.lockedUntil - Date.now()) / 1000)));
    } else if (state && !state.lockedUntil) {
      setLockedUntil(null);
      setRemainingSeconds(0);
    }
  }, [state]);

  // Restore active lockdown timer if page is refreshed during the 30-second window
  useEffect(() => {
    let isMounted = true;
    getLoginLockStatusAction()
      .then((res) => {
        if (!isMounted) return;
        if (res.lockedUntil && res.lockedUntil > Date.now()) {
          setLockedUntil(res.lockedUntil);
          setRemainingSeconds(Math.max(1, Math.ceil((res.lockedUntil - Date.now()) / 1000)));
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  // Tick down every 250ms while locked out and automatically unlock at 0s
  useEffect(() => {
    if (!lockedUntil) return;

    const updateTimer = () => {
      const diffMs = lockedUntil - Date.now();
      if (diffMs <= 0) {
        setLockedUntil(null);
        setRemainingSeconds(0);
      } else {
        setRemainingSeconds(Math.max(1, Math.ceil(diffMs / 1000)));
      }
    };

    updateTimer();
    const intervalId = window.setInterval(updateTimer, 250);
    return () => window.clearInterval(intervalId);
  }, [lockedUntil]);

  const isLockedDown = remainingSeconds > 0;

  return (
    <form
      action={formAction}
      className="w-full min-w-0 bg-white border border-gray-100 rounded-xl p-5 sm:p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]"
    >
      <div className="space-y-4 sm:space-y-5">
        {isSessionExpired && !state?.error && !isLockedDown && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs font-medium leading-relaxed">
            Your session expired due to inactivity. Please log in again.
          </div>
        )}

        {isResetSuccess && !state?.error && !isLockedDown && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-medium leading-relaxed">
            Password reset successful! You can now log in with your new password.
          </div>
        )}

        {isLockedDown ? (
          <div
            role="alert"
            className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs font-medium leading-relaxed space-y-1"
          >
            <p className="font-bold">Too many failed login attempts</p>
            <p>
              Login is temporarily locked for security. Try again in{' '}
              <span className="font-mono font-extrabold text-red-800">{remainingSeconds}s</span>.
            </p>
          </div>
        ) : (
          state?.error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium leading-relaxed">
              {state.error}
            </div>
          )
        )}

        <div className="space-y-1.5 sm:space-y-2">
          <label className="text-xs sm:text-sm font-medium text-gray-700 block">
            Username / Email
          </label>
          <input
            type="text"
            name="username"
            autoComplete="username"
            required
            disabled={isLockedDown || isPending}
            defaultValue={state?.identifier || ''}
            placeholder="Enter your username or email"
            className="w-full min-w-0 px-3.5 sm:px-4 py-2.5 sm:py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-xs sm:text-sm disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
          />
        </div>

        <div className="space-y-1.5 sm:space-y-2">
          <label className="text-xs sm:text-sm font-medium text-gray-700 block">
            Password
          </label>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            disabled={isLockedDown || isPending}
            placeholder="Enter your password"
            className="w-full min-w-0 px-3.5 sm:px-4 py-2.5 sm:py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-xs sm:text-sm disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
          />
        </div>

        <button
          type="submit"
          disabled={isPending || isLockedDown}
          className="w-full bg-[#2a2a2a] text-white text-sm sm:text-base font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLockedDown
            ? `Try again in ${remainingSeconds}s`
            : isPending
            ? 'Logging in...'
            : 'Login'}
        </button>

        <div className="flex items-center justify-end pt-1 sm:pt-2">
          <Link
            href="/forgot-password"
            className="text-xs sm:text-sm text-gray-600 hover:text-black underline py-1"
          >
            Forgot password?
          </Link>
        </div>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="w-full max-w-md min-w-0 mx-auto px-4 py-6 sm:px-0 sm:py-0">
      {/* Headers */}
      <div className="mb-6 sm:mb-10">
        <h1 className="text-3xl sm:text-4xl font-extrabold italic mb-1.5 sm:mb-2 wrap-break-word">
          Welcome Back
        </h1>
        <p className="text-xs sm:text-base text-gray-500 italic leading-relaxed">
          Login to see how your seedlings are doing today
        </p>
      </div>

      <Suspense
        fallback={
          <div className="w-full bg-white border border-gray-100 rounded-xl p-5 sm:p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)] text-center text-xs sm:text-sm text-gray-400">
            Loading...
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}