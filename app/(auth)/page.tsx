// app/(auth)/page.tsx
'use client';

import React, { useActionState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { loginAction } from './actions';

function LoginForm() {
  const [state, formAction, isPending] = useActionState(loginAction, null);
  const searchParams = useSearchParams();
  const isResetSuccess = searchParams.get('reset') === 'success';
  const isSessionExpired = searchParams.get('expired') === '1';

  return (
    <form
      action={formAction}
      className="w-full min-w-0 bg-white border border-gray-100 rounded-xl p-5 sm:p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]"
    >
      <div className="space-y-4 sm:space-y-5">
        {isSessionExpired && !state?.error && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs font-medium leading-relaxed">
            Your session expired due to inactivity. Please log in again.
          </div>
        )}

        {isResetSuccess && !state?.error && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-medium leading-relaxed">
            Password reset successful! You can now log in with your new password.
          </div>
        )}

        {state?.error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium leading-relaxed">
            {state.error}
          </div>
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
            defaultValue={state?.identifier || ''}
            placeholder="Enter your username or email"
            className="w-full min-w-0 px-3.5 sm:px-4 py-2.5 sm:py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-xs sm:text-sm"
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
            placeholder="Enter your password"
            className="w-full min-w-0 px-3.5 sm:px-4 py-2.5 sm:py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-xs sm:text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full bg-[#2a2a2a] text-white text-sm sm:text-base font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50"
        >
          {isPending ? 'Logging in...' : 'Login'}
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
        <h1 className="text-3xl sm:text-4xl font-extrabold italic mb-1.5 sm:mb-2 break-words">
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