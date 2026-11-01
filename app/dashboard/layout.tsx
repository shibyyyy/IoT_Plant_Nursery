// app/dashboard/layout.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SettingsProvider } from './SettingsContext';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  
  const [notifications, setNotifications] = useState([
    { id: 1, message: "Water sprinkler activated automatically", time: "Oct 25, 2026 2:34 PM" },
    { id: 2, message: "System running in manual mode", time: "Oct 21, 2026 10:15 AM" }
  ]);

  const notificationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const getActiveTabName = () => {
    if (pathname === '/dashboard') return 'Overview';
    if (pathname === '/dashboard/notifications') return 'Notifications';
    if (pathname === '/dashboard/manual-controller') return 'Manual controller';
    if (pathname === '/dashboard/care-activity') return 'Care activity';
    if (pathname === '/dashboard/settings') return 'Settings';
    if (pathname === '/dashboard/profile') return 'Profile Settings';
    return 'Overview';
  };

  const navItems = [
    { name: 'Overview', href: '/dashboard' },
    { name: 'Notifications', href: '/dashboard/notifications' },
    { name: 'Manual controller', href: '/dashboard/manual-controller' },
    { name: 'Care activity', href: '/dashboard/care-activity' },
  ];

  return (
    <SettingsProvider>
      <div className="min-h-screen bg-gray-50/50 text-black font-sans flex relative">
        
        {/* MOBILE BACKDROP */}
        {isMobileMenuOpen && (
          <div 
            onClick={() => setIsMobileMenuOpen(false)} 
            className="fixed inset-0 bg-black/50 z-30 md:hidden backdrop-blur-xs"
          />
        )}

        {/* SIDEBAR DRAWER */}
        <aside className={`w-64 bg-[#1da055] text-white flex flex-col justify-between p-6 fixed inset-y-0 left-0 z-40 shadow-xl transform transition-transform duration-300 ease-in-out ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}>
          <div>
            <div className="flex items-center justify-between mb-8">
              <Image src="/assets/logo1.2.png" alt="Sproutly Logo" width={120} height={32} className="object-contain h-8 w-auto" priority />
              <button 
                onClick={() => setIsMobileMenuOpen(false)}
                className="md:hidden text-white p-1.5 hover:bg-black/10 rounded-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="mb-6">
              <p className="text-xs uppercase tracking-wider text-green-200 font-semibold mb-3">Workspace</p>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const isActive = pathname === item.href;
                  return (
                    <Link 
                      key={item.name}
                      href={item.href} 
                      className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl font-medium transition-colors ${
                        isActive ? 'bg-black/20 text-white' : 'hover:bg-black/10 text-green-50'
                      }`}
                    >
                      <span className="text-sm">{item.name}</span>
                      {item.name === 'Notifications' && notifications.length > 0 && (
                        <span className="bg-black/30 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                          {notifications.length}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div>
              <p className="text-xs uppercase tracking-wider text-green-200 font-semibold mb-3">Preferences</p>
              <Link href="/dashboard/settings" className={`w-full flex items-center space-x-3 px-4 py-2.5 rounded-xl font-medium transition-colors text-sm ${
                pathname === '/dashboard/settings' ? 'bg-black/20 text-white' : 'hover:bg-black/10 text-green-50'
              }`}>
                <span>Settings</span>
              </Link>
            </div>
          </div>

          {/* BOTTOM PROFILE */}
          <div className="flex items-center justify-between pt-4 border-t border-green-600">
            <Link href="/dashboard/profile" className="flex items-center space-x-3 hover:opacity-80 transition-opacity truncate">
              <div className="w-9 h-9 rounded-full bg-white text-[#1da055] font-bold flex items-center justify-center shrink-0 text-xs">
                MC
              </div>
              <div className="truncate">
                <p className="text-xs font-bold leading-tight truncate">Maria Cruz</p>
                <p className="text-[10px] text-green-100 truncate">Administrator</p>
              </div>
            </Link>

            <Link href="/login" className="text-green-100 hover:text-white transition-colors shrink-0 ml-2" title="Logout">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </Link>
          </div>
        </aside>

        {/* MAIN CONTENT AREA */}
        <div className="flex-1 ml-0 md:ml-64 flex flex-col min-h-screen w-full overflow-x-hidden">
          
          {/* HEADER */}
          <header className="h-[68px] bg-white border-b border-gray-200 flex items-center justify-between px-4 sm:px-8 sticky top-0 z-30">
            <div className="flex items-center space-x-2 text-xs sm:text-sm text-gray-500 font-medium truncate">
              <button 
                onClick={() => setIsMobileMenuOpen(true)}
                className="md:hidden p-1.5 rounded-lg hover:bg-gray-100 text-gray-700 focus:outline-none"
                aria-label="Open menu"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>

              <span className="hidden sm:inline">Administration</span>
              <span className="hidden sm:inline">&gt;</span>
              <span className="text-black font-bold truncate">{getActiveTabName()}</span>
            </div>

            <div className="flex items-center space-x-4">
              <span className="text-xs font-medium text-gray-600 hidden xs:inline">Wed, 21 Oct 2026</span>
              
              <div className="relative flex items-center" ref={notificationRef}>
                <button type="button" onClick={() => setShowNotifications(prev => !prev)} className="relative p-2 rounded-full hover:bg-gray-100 transition-colors text-gray-600 focus:outline-none">
                  <svg className="w-5 h-5 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  </svg>
                  {notifications.length > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full animate-pulse pointer-events-none"></span>}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 top-full mt-3 w-72 sm:w-80 bg-white rounded-2xl shadow-2xl border border-gray-100 p-4 z-50">
                    <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
                      <h3 className="font-bold text-gray-800 text-sm">Notifications</h3>
                      <button type="button" onClick={() => setShowNotifications(false)} className="text-xs font-semibold text-gray-400 hover:text-black border border-gray-200 px-2.5 py-1 rounded-lg">Close</button>
                    </div>
                    {notifications.length > 0 ? (
                      notifications.map(notif => (
                        <div key={notif.id} className="bg-gray-50 border-l-4 border-red-500 p-3 rounded-xl relative mb-3 shadow-sm">
                          <span className="absolute top-3 right-3 w-2 h-2 bg-red-500 rounded-full"></span>
                          <p className="text-xs text-gray-800 font-medium pr-4">{notif.message}</p>
                          <p className="text-[10px] text-gray-400 mt-1">{notif.time}</p>
                        </div>
                      ))
                    ) : (
                      <div className="text-center py-6"><p className="text-xs text-gray-500">No new notifications</p></div>
                    )}
                    <button type="button" className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 rounded-xl text-xs">See All</button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* PAGE CONTENT */}
          {children}
          
        </div>
      </div>
    </SettingsProvider>
  );
}