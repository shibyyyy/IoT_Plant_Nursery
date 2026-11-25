// app/(auth)/layout.tsx
'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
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
    <div className="min-h-screen bg-white text-black font-sans flex flex-col md:flex-row overflow-x-hidden">
      {/* Custom animations */}
      <style>{`
        @keyframes slideInLeft {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(0); }
        }
        @keyframes slideInTop {
          0% { transform: translateY(-100%); }
          100% { transform: translateY(0); }
        }
        @keyframes fadeIn {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-slide-panel {
          animation: slideInTop 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
        }
        @media (min-width: 768px) {
          .animate-slide-panel {
            animation: slideInLeft 0.8s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
          }
        }
        .animate-fade-in {
          animation: fadeIn 0.6s ease-out forwards;
        }
      `}</style>

      {/* Top Brand Header on Mobile / Left Panel on Desktop */}
      <div
        className={`flex flex-col relative w-full md:w-1/2 bg-[#1da055] shadow-md md:shadow-2xl z-10 px-6 py-4 md:p-10 lg:p-16 text-white md:min-h-screen justify-center rounded-b-2xl md:rounded-none shrink-0 ${
          shouldSlide ? 'animate-slide-panel' : ''
        }`}
      >
        {/* Mobile Header: Clean Logo + Sproutly */}
        <div className="flex md:hidden items-center justify-center gap-3">
          <div className="bg-black p-1.5 rounded-xl w-10 h-10 flex items-center justify-center shadow-sm shrink-0">
            <Image
              src="/assets/layer1.png"
              alt="Sproutly Logo"
              width={32}
              height={32}
              className="object-contain w-full h-full"
              priority
            />
          </div>
          <span className="text-xl font-extrabold tracking-tight text-white">Sproutly</span>
        </div>

        {/* Desktop Content */}
        <div className="hidden md:flex flex-col items-center justify-center max-w-md mx-auto text-left w-full my-auto">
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
            Grow healthier seedlings,
            <br /> together.
          </h2>
          <p className="text-green-100 italic">
            Monitor your seedlings, get alerts, and manage your team in one place
          </p>
        </div>
      </div>

      {/* Bottom Form Area on Mobile / Right Column on Desktop */}
      <div
        key={pathname}
        className="w-full md:w-1/2 flex-1 flex items-center justify-center px-4 py-6 sm:p-8 bg-white animate-fade-in"
      >
        {children}
      </div>
    </div>
  );
}