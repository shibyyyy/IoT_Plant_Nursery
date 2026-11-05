// app/(auth)/login/page.tsx
'use client';

import React, { useActionState } from 'react';
import Link from 'next/link';
import { loginAction } from '../actions';

export default function LoginPage() {
  const [state, formAction, isPending] = useActionState(loginAction, null);

  return (
    <div className="max-w-md w-full">
      
      {/* Mobile Back Button */}
      <div className="md:hidden flex items-center mb-8">
        <Link 
          href="/" 
          className="flex items-center space-x-2 text-gray-600 hover:text-black transition-colors text-sm font-medium"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Back to home</span>
        </Link>
      </div>

      {/* Headers */}
      <div className="mb-10">
        <h1 className="text-4xl font-extrabold italic mb-2">Welcome Back</h1>
        <p className="text-gray-500 italic">Login to see how your seedlings are doing today</p>
      </div>

      {/* Form using server action */}
      <form action={formAction} className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]">
        <div className="space-y-5">
          
          {state?.error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium">
              {state.error}
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 block">Username</label>
            <input 
              type="text" 
              name="username"
              required
              placeholder="Enter your username"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 block">Password</label>
            <input 
              type="password" 
              name="password"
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

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center space-x-2 cursor-pointer">
              <input 
                type="checkbox" 
                className="w-4 h-4 rounded border-gray-300 text-black focus:ring-black accent-black" 
              />
              <span className="text-sm text-gray-700">Keep me logged in</span>
            </label>
            <a href="/forgot-password" className="text-sm text-gray-600 hover:text-black underline">
              Forgot password?
            </a>
          </div>

          <div className="pt-4 border-t border-gray-100 text-center">
            <p className="text-sm text-gray-600">
              Don't have an account yet?{' '}
              <Link href="/register" className="text-[#1da055] font-semibold hover:underline">
                Register
              </Link>
            </p>
          </div>

        </div>
      </form>
    </div>
  );
}