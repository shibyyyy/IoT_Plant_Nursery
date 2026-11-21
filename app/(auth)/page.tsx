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

  return (
    <form
      action={formAction}
      className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]"
    >
      <div className="space-y-5">
        {isResetSuccess && !state?.error && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-medium">
            Password reset successful! You can now log in with your new password.
          </div>
        )}

        {state?.error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium">
            {state.error}
          </div>
        )}

        <div className="space-y-2">
          <label className="text-sm font-medium text-gray-700 block">Username / Email</label>
          <input
            type="text"
            name="username"
            autoComplete="username"
            required
            defaultValue={state?.identifier || ''}
            placeholder="Enter your username or email"
            className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-gray-700 block">Password</label>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            placeholder="Enter your password"
            className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full bg-[#2a2a2a] text-white font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50"
        >
          {isPending ? 'Logging in...' : 'Login'}
        </button>

        <div className="flex items-center justify-end pt-2">
          <Link href="/forgot-password" className="text-sm text-gray-600 hover:text-black underline">
            Forgot password?
          </Link>
        </div>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="max-w-md w-full">
      {/* Headers */}
      <div className="mb-10">
        <h1 className="text-4xl font-extrabold italic mb-2">Welcome Back</h1>
        <p className="text-gray-500 italic">Login to see how your seedlings are doing today</p>
      </div>

      <Suspense
        fallback={
          <div className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)] text-center text-sm text-gray-400">
            Loading...
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}