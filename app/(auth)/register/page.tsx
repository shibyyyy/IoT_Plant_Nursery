// app/(auth)/register/page.tsx
'use client';

import React, { useActionState, useState } from 'react';
import Link from 'next/link';
import { registerAction } from '../actions';

export default function RegisterPage() {
  const [state, formAction, isPending] = useActionState(registerAction, null);
  const [password, setPassword] = useState('');

  // Password Strength Evaluator
  const getPasswordStrength = (pass: string) => {
    if (!pass) return { label: '', color: 'bg-gray-200', width: 'w-0' };
    
    let score = 0;
    if (pass.length >= 8) score += 1;
    if (/[a-z]/.test(pass) && /[A-Z]/.test(pass)) score += 1;
    if (/\d/.test(pass)) score += 1;
    if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(pass)) score += 1;

    if (score <= 1) return { label: 'Password Strength: Weak', color: 'bg-red-500', width: 'w-1/3' };
    if (score === 2 || score === 3) return { label: 'Password Strength: Moderate', color: 'bg-amber-500', width: 'w-2/3' };
    if (score >= 4) return { label: 'Password Strength: Strong', color: 'bg-emerald-500', width: 'w-full' };
    
    return { label: '', color: 'bg-gray-200', width: 'w-0' };
  };

  const strength = getPasswordStrength(password);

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
      <div className="mb-8">
        <h1 className="text-4xl font-extrabold italic mb-2">Create Account</h1>
        <p className="text-gray-500 italic">Register to start managing your seedling nursery</p>
      </div>

      {/* Form using server action */}
      <form action={formAction} className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]">
        <div className="space-y-4">
          
          {state?.error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-medium">
              {state.error}
            </div>
          )}

          {/* Username Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Username <span className="text-xs text-gray-400 font-normal ml-1">(8-12 chars)</span></label>
            <input 
              type="text" 
              name="username"
              required
              minLength={8}
              maxLength={12}
              placeholder="Enter your username"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
            />
          </div>

          {/* Email Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Email</label>
            <input 
              type="email" 
              name="email"
              required
              placeholder="Enter your email"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
            />
          </div>

          {/* Password Input */}
          <div className="space-y-1.5 relative">
            <label className="text-sm font-medium text-gray-700 block">Password</label>
            <input 
              type="password" 
              name="password"
              required
              minLength={8}
              maxLength={64}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
            />
            
            {/* Dynamic Password Strength Indicator */}
            {password && (
              <div className="pt-2">
                <div className="flex justify-between items-center mb-1 text-[10px] font-bold tracking-wide uppercase">
                  <span className={`${strength.label === 'Password Strength: Weak' ? 'text-red-600' : strength.label === 'Password Strength: Moderate' ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {strength.label}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden flex">
                  <div className={`h-full ${strength.width} ${strength.color} transition-all duration-300 ease-out`}></div>
                </div>
              </div>
            )}
          </div>

          {/* Confirm Password Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Confirm Password</label>
            <input 
              type="password" 
              name="confirmPassword"
              required
              placeholder="Confirm your password"
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all text-sm"
            />
          </div>

          {/* Register Button */}
          <button 
            type="submit" 
            disabled={isPending}
            className="w-full bg-[#2a2a2a] text-white font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors cursor-pointer disabled:opacity-50"
          >
            {isPending ? 'Creating Account...' : 'Register'}
          </button>

          {/* Login Redirect Prompt */}
          <div className="pt-4 border-t border-gray-100 text-center">
            <p className="text-sm text-gray-600">
              Already have an account?{' '}
              <Link href="/login" className="text-[#1da055] font-semibold hover:underline">
                Login
              </Link>
            </p>
          </div>

        </div>
      </form>
    </div>
  );
}