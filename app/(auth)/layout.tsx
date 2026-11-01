// app/(auth)/layout.tsx
'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [shouldSlide, setShouldSlide] = useState(false);

  useEffect(() => {
    // Check if the user clicked login/register from the landing page
    const animateFlag = sessionStorage.getItem('sproutly_animate_slide');

    if (animateFlag === 'true') {
      setShouldSlide(true);
      // Remove it immediately so toggling between login <-> register won't slide again
      sessionStorage.removeItem('sproutly_animate_slide');
    }
  }, []);

  return (
    <div className="min-h-screen bg-white text-black font-sans flex overflow-hidden">
      
      {/* Custom animations */}
      <style>{`
        @keyframes slideInLeft {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(0); }
        }
        @keyframes fadeIn {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-slide-left {
          animation: slideInLeft 0.8s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
        }
        .animate-fade-in {
          animation: fadeIn 0.6s ease-out forwards;
        }
      `}</style>

      {/* Left Column (Green Panel - Slides only when coming from landing page) */}
      <div 
        className={`hidden md:flex flex-col relative w-1/2 bg-[#1da055] shadow-2xl z-10 p-10 lg:p-16 text-white min-h-screen justify-between ${
          shouldSlide ? 'animate-slide-left' : ''
        }`}
      >
        {/* Back Button */}
        <div className="flex items-center">
          <Link 
            href="/" 
            className="flex items-center space-x-2 bg-black/20 hover:bg-black/30 text-white px-4 py-2 rounded-full transition-colors text-sm font-medium"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            <span>Back to home</span>
          </Link>
        </div>

        {/* Center Content */}
        <div className="flex-1 flex flex-col items-center justify-center max-w-md mx-auto text-left w-full my-auto">
          <div className="bg-black p-8 rounded-2xl w-full max-w-[320px] aspect-square flex items-center justify-center shadow-lg mb-10">
            <Image 
              src="/assets/layer1.png" 
              alt="Seedling Graphic" 
              width={250} 
              height={250} 
              className="object-contain w-full h-auto"
              priority
            />
          </div>
          
          <h2 className="text-4xl font-bold leading-tight mb-4">
            Grow healthier seedlings,<br /> together.
          </h2>
          <p className="text-green-100 italic">
            Monitor your seedlings, get alerts, and manage your team in one place
          </p>
        </div>

        <div></div>
      </div>

      {/* Right Column (Forms - Fades smoothly on path changes) */}
      <div key={pathname} className="w-full md:w-1/2 flex items-center justify-center p-8 bg-white animate-fade-in">
        {children}
      </div>

    </div>
  );
}