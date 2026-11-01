// app/(auth)/register/page.tsx
import React from 'react';
import Link from 'next/link';

export default function RegisterPage() {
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

      {/* Form */}
      <form className="bg-white border border-gray-100 rounded-xl p-8 shadow-[0_0_40px_rgba(0,0,0,0.05)]">
        <div className="space-y-4">
          
          {/* Username Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Username</label>
            <input 
              type="text" 
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
            />
          </div>

          {/* Email Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Email</label>
            <input 
              type="email" 
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
            />
          </div>

          {/* Password Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Password</label>
            <input 
              type="password" 
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
            />
          </div>

          {/* Confirm Password Input */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 block">Confirm Password</label>
            <input 
              type="password" 
              className="w-full px-4 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
            />
          </div>

          {/* Register Button */}
          <button 
            type="button" 
            className="w-full bg-[#2a2a2a] text-white font-medium py-3 rounded-md mt-2 hover:bg-black transition-colors"
          >
            Register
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