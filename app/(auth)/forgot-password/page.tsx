// app/(auth)/forgot-password/page.tsx
'use client';

import React, { useActionState } from 'react';
import Link from 'next/link';
import { forgotPasswordAction } from '../actions';

export default function ForgotPasswordPage() {
  const [state, formAction, isPending] = useActionState(forgotPasswordAction, null);

  return (
    <div className="max-w-md w-full">
      {/* Mobile Back Button */}
      <div className="md:hidden flex items-center mb-8">
        <Link
          href="/"
          className="flex items-center space-x-2 text-gray-600 hover:text-black transition-colors text-sm font-medium"
        >
          <svg
            className="w-5 h-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Back to login</span>
        </Link>
      </div>

      {/* Headers */}
      <div className="mb-10">
        <h1 className="text-4xl font-extrabold italic mb-2">Reset Password</h1>
        <p className="text-gray-500 italic">
          Enter your email and we&apos;ll send you reset instructions
        </p>
      </div>

      {/* Form using server action */}
      <form
        action={formAction}
        className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]"
      >
        <div className="space-y-5">
          {state?.error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium">
              {state.error}
            </div>
          )}

          {state?.success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-medium">
              {state.message}
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 block">Email Address</label>
            <input
              type="email"
              name="email"
              required
              defaultValue={state?.email || ''}
              disabled={state?.success}
              placeholder="name@example.com"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm disabled:opacity-50 disabled:bg-gray-50"
            />
          </div>

          <button
            type="submit"
            disabled={isPending || state?.success}
            className="w-full bg-[#2a2a2a] text-white font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50"
          >
            {isPending ? 'Sending...' : 'Send Reset Link'}
          </button>

          <div className="pt-4 border-t border-gray-100 text-center">
            <Link
              href="/"
              className="text-sm text-gray-600 hover:text-black font-medium transition-colors flex items-center justify-center gap-1.5"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              Back to Login
            </Link>
          </div>
        </div>
      </form>
    </div>
  );
}