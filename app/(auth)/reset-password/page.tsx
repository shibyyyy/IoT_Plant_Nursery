// app/(auth)/reset-password/page.tsx
'use client';

import React, { useActionState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { resetPasswordAction } from '../actions';

function ResetPasswordForm() {
  const [state, formAction, isPending] = useActionState(resetPasswordAction, null);
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  if (!token) {
    return (
      <div className="text-center p-8 bg-white rounded-xl shadow-[0_0_40px_rgba(0,0,0,0.05)] border border-gray-100">
        <h2 className="text-xl font-bold text-red-600 mb-2">Invalid Link</h2>
        <p className="text-sm text-gray-500 mb-6">
          This password reset link is invalid or missing a secure token.
        </p>
        <Link
          href="/forgot-password"
          className="text-sm font-semibold text-white bg-black px-4 py-2 rounded-md"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]"
    >
      <div className="space-y-4">
        {state?.error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium space-y-1.5">
            <p>{state.error}</p>
            {state.isSamePassword && (
              <Link
                href="/"
                className="inline-block font-bold underline text-red-700 hover:text-red-900"
              >
                Log in again &rarr;
              </Link>
            )}
          </div>
        )}

        {/* Hidden input to pass the token to the server action */}
        <input type="hidden" name="token" value={token} />

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 block">New Password</label>
          <input
            type="password"
            name="password"
            required
            minLength={8}
            maxLength={64}
            placeholder="Enter new password"
            className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 transition-all text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 block">Confirm Password</label>
          <input
            type="password"
            name="confirmPassword"
            required
            minLength={8}
            maxLength={64}
            placeholder="Confirm new password"
            className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 transition-all text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full bg-[#2a2a2a] text-white font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50"
        >
          {isPending ? 'Saving...' : 'Reset Password'}
        </button>
      </div>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="max-w-md w-full">
      <div className="mb-10">
        <h1 className="text-4xl font-extrabold italic mb-2">Set New Password</h1>
        <p className="text-gray-500 italic">Enter a strong password for your account</p>
      </div>

      <Suspense
        fallback={
          <div className="text-center p-8 bg-white rounded-xl shadow border border-gray-100">
            Loading...
          </div>
        }
      >
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}