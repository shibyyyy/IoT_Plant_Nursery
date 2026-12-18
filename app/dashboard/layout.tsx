// app/dashboard/layout.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SettingsProvider } from './SettingsContext';
import { supabase as supabaseClient } from '../../utils/supabase';
import { logoutAction } from '../(auth)/actions';
import {
  fetchLayoutUserDataAction,
  refreshSessionActivityAction,
  disconnectEsp32DeviceAction,
  getSavedEsp32LinkAction,
} from './actions';

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ACTIVITY_PING_THROTTLE_MS = 30 * 1000;
const REALTIME_DISCOVERY_CHANNEL = 'esp32-discovery';
const BATTERY_STALE_TIMEOUT_MS = 15 * 1000;

interface NotificationItem {
  NotifID: number;
  created_at: string;
  desc: string;
  AccID: number;
  isRead: boolean;
}

function clearClientConnectedDeviceCookie() {
  if (typeof document !== 'undefined') {
    document.cookie = 'sproutly_connected_device=; path=/; max-age=0; SameSite=Lax';
  }
}

function readClientConnectedDeviceId(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('sproutly_connected_device='));
  if (!match) return null;
  try {
    const raw = decodeURIComponent(match.split('=').slice(1).join('='));
    const parsed = JSON.parse(raw);
    return typeof parsed?.deviceId === 'string' && parsed.deviceId.trim()
      ? parsed.deviceId.trim()
      : null;
  } catch {
    return null;
  }
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showDeactivatedPopup, setShowDeactivatedPopup] = useState(false);
  const [showExpiredPopup, setShowExpiredPopup] = useState(false);
  const [currentDate, setCurrentDate] = useState('');

  const [userRole, setUserRole] = useState<string>('Staff');
  const [userName, setUserName] = useState<string>('Staff');
  const [userProfile, setUserProfile] = useState<string | null>(null);

  const [connectedDeviceId, setConnectedDeviceId] = useState<string | null>(null);
  const [liveBattery, setLiveBattery] = useState<{
    percent: number;
    isCharging: boolean;
    hasReading: boolean;
    updatedAt: number;
  }>({
    percent: 0,
    isCharging: false,
    hasReading: false,
    updatedAt: 0,
  });

  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [recentNotifications, setRecentNotifications] = useState<NotificationItem[]>([]);

  const notificationRef = useRef<HTMLDivElement>(null);
  const isFetchingRef = useRef(false);
  const isLoggingOutRef = useRef(false);
  const markingReadIdsRef = useRef<Set<number>>(new Set());
  const lastUserActivityRef = useRef<number>(Date.now());
  const lastActivityPingRef = useRef<number>(Date.now());
  const connectedDeviceIdRef = useRef<string | null>(null);

  useEffect(() => {
    connectedDeviceIdRef.current = connectedDeviceId;
    if (!connectedDeviceId) {
      setLiveBattery({ percent: 0, isCharging: false, hasReading: false, updatedAt: 0 });
    }
  }, [connectedDeviceId]);

  // Subscribe to real-time 'battery-live' broadcasts across every dashboard panel with auto-recovery
  useEffect(() => {
    let activeChannel: ReturnType<typeof supabaseClient.channel> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isDisposed = false;

    const initialCookieId = readClientConnectedDeviceId();
    if (initialCookieId && !connectedDeviceIdRef.current) {
      connectedDeviceIdRef.current = initialCookieId;
      setConnectedDeviceId(initialCookieId);
    }

    const subscribeToBatteryChannel = () => {
      if (isDisposed) return;

      if (activeChannel) {
        supabaseClient.removeChannel(activeChannel);
        activeChannel = null;
      }

      const channel = supabaseClient.channel(REALTIME_DISCOVERY_CHANNEL, {
        config: {
          broadcast: { ack: false, self: false },
        },
      });

      channel
        .on('broadcast', { event: 'battery-live' }, ({ payload }) => {
          if (!payload) return;
          const incomingId = String(payload.deviceId || '').trim();
          const currentId = connectedDeviceIdRef.current || readClientConnectedDeviceId();

          if (!currentId || incomingId === currentId) {
            if (!connectedDeviceIdRef.current && currentId) {
              connectedDeviceIdRef.current = currentId;
              setConnectedDeviceId(currentId);
            }

            const pct = Math.min(Math.max(Math.round(Number(payload.battery ?? 0)), 0), 100);
            const rawCharging = payload.isCharging ?? payload.charging;
            const isCharging =
              typeof rawCharging === 'boolean'
                ? rawCharging
                : rawCharging === 'true' || rawCharging === 1;

            setLiveBattery({
              percent: Number.isFinite(pct) ? pct : 0,
              isCharging,
              hasReading: true,
              updatedAt: Date.now(),
            });
          }
        })
        .subscribe((status) => {
          if (isDisposed) return;
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
              subscribeToBatteryChannel();
            }, 3000);
          }
        });

      activeChannel = channel;
    };

    subscribeToBatteryChannel();

    const handleResumeConnection = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      subscribeToBatteryChannel();
    };

    // Clear stale charging state if the ESP32 goes offline and stops broadcasting
    const staleCheckInterval = setInterval(() => {
      setLiveBattery((prev) => {
        if (!prev.hasReading || !prev.isCharging) return prev;
        if (Date.now() - prev.updatedAt > BATTERY_STALE_TIMEOUT_MS) {
          return { ...prev, isCharging: false };
        }
        return prev;
      });
    }, 5000);

    window.addEventListener('online', handleResumeConnection);
    document.addEventListener('visibilitychange', handleResumeConnection);

    return () => {
      isDisposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(staleCheckInterval);
      window.removeEventListener('online', handleResumeConnection);
      document.removeEventListener('visibilitychange', handleResumeConnection);
      if (activeChannel) {
        supabaseClient.removeChannel(activeChannel);
      }
    };
  }, []);

  // Keep connected device state synchronized across panels and connect/disconnect events
  useEffect(() => {
    const syncConnectedDevice = async () => {
      if (isLoggingOutRef.current) return;
      const cookieDeviceId = readClientConnectedDeviceId();
      if (cookieDeviceId) {
        setConnectedDeviceId(cookieDeviceId);
      }

      try {
        const res = await getSavedEsp32LinkAction();
        if (res.success) {
          setConnectedDeviceId(res.savedDevice?.deviceId || null);
        }
      } catch {
        if (!cookieDeviceId) {
          setConnectedDeviceId(null);
        }
      }
    };

    const handleDeviceChanged = (event: Event) => {
      const customEvent = event as CustomEvent<{ deviceId?: string } | null>;
      const nextId = customEvent.detail?.deviceId?.trim() || null;
      setConnectedDeviceId(nextId);
      if (!nextId) {
        setLiveBattery({ percent: 0, isCharging: false, hasReading: false, updatedAt: 0 });
      }
    };

    syncConnectedDevice();
    window.addEventListener('sproutly:device-changed', handleDeviceChanged);
    window.addEventListener('focus', syncConnectedDevice);

    return () => {
      window.removeEventListener('sproutly:device-changed', handleDeviceChanged);
      window.removeEventListener('focus', syncConnectedDevice);
    };
  }, [pathname]);

  useEffect(() => {
    setCurrentDate(
      new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    );

    const clearDeviceSession = () => {
      clearClientConnectedDeviceCookie();
      disconnectEsp32DeviceAction().catch(() => {});
      setConnectedDeviceId(null);
      setLiveBattery({ percent: 0, isCharging: false, hasReading: false, updatedAt: 0 });
    };

    const triggerExpiredSession = () => {
      if (isLoggingOutRef.current) return;
      isLoggingOutRef.current = true;
      clearDeviceSession();
      setShowNotifications(false);
      setIsMobileMenuOpen(false);
      setShowExpiredPopup(true);
    };

    const handleUserActivity = () => {
      if (isLoggingOutRef.current) return;
      const now = Date.now();

      if (now - lastUserActivityRef.current >= SESSION_IDLE_TIMEOUT_MS) {
        triggerExpiredSession();
        return;
      }

      lastUserActivityRef.current = now;

      if (now - lastActivityPingRef.current >= ACTIVITY_PING_THROTTLE_MS) {
        lastActivityPingRef.current = now;
        refreshSessionActivityAction()
          .then((res) => {
            if (res?.expired) {
              triggerExpiredSession();
            } else if (res?.unauthenticated && !isLoggingOutRef.current) {
              isLoggingOutRef.current = true;
              clearDeviceSession();
              window.location.replace('/');
            }
          })
          .catch(() => {});
      }
    };

    async function fetchUserDataAndNotifications() {
      if (isFetchingRef.current || isLoggingOutRef.current) return;

      if (Date.now() - lastUserActivityRef.current >= SESSION_IDLE_TIMEOUT_MS) {
        triggerExpiredSession();
        return;
      }

      isFetchingRef.current = true;

      try {
        const layoutData = await fetchLayoutUserDataAction();

        // Show session expired pop-up immediately after 30 minutes of inactivity
        if (layoutData.expired) {
          triggerExpiredSession();
          return;
        }

        // Show deactivated notice pop-up immediately when status turns Deactivated
        if (layoutData.deactivated) {
          if (!isLoggingOutRef.current) {
            isLoggingOutRef.current = true;
            clearDeviceSession();
            setShowNotifications(false);
            setIsMobileMenuOpen(false);
            setShowDeactivatedPopup(true);
          }
          return;
        }

        if (layoutData.unauthenticated) {
          if (!isLoggingOutRef.current) {
            isLoggingOutRef.current = true;
            clearDeviceSession();
            window.location.replace('/');
          }
          return;
        }

        if (layoutData.success && layoutData.userData) {
          const { AccID, username, role, profile } = layoutData.userData;
          setUserRole(role || 'Staff');
          setUserName(username || 'Staff');
          setUserProfile(profile || null);

          const { count, error: notifError } = await supabaseClient
            .from('Notification')
            .select('*', { count: 'exact', head: true })
            .eq('AccID', AccID)
            .eq('isRead', false);

          if (!notifError && count !== null) {
            setUnreadCount(count);
          }

          const { data: notifList, error: listError } = await supabaseClient
            .from('Notification')
            .select('*')
            .eq('AccID', AccID)
            .eq('isRead', false)
            .order('created_at', { ascending: false })
            .limit(20);

          if (!listError && notifList) {
            setRecentNotifications(
              notifList.filter(
                (item) => !item.isRead && !markingReadIdsRef.current.has(item.NotifID)
              )
            );
          }
        }
      } catch (err) {
        console.error('Error fetching user data or notifications:', err);
      } finally {
        isFetchingRef.current = false;
      }
    }

    fetchUserDataAndNotifications();

    const intervalId = setInterval(() => {
      fetchUserDataAndNotifications();
    }, 4000);

    const handleFocus = () => {
      fetchUserDataAndNotifications();
    };

    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
    ];
    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    });

    window.addEventListener('focus', handleFocus);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);

    return () => {
      clearInterval(intervalId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, handleUserActivity);
      });
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [pathname]);

  useEffect(() => {
    setIsMobileMenuOpen(false);
    setShowNotifications(false);
  }, [pathname]);

  const handlePopupMarkAsRead = async (notifID: number, currentIsRead: boolean) => {
    if (currentIsRead || markingReadIdsRef.current.has(notifID)) return;

    markingReadIdsRef.current.add(notifID);
    setRecentNotifications((prev) => prev.filter((item) => item.NotifID !== notifID));
    setUnreadCount((prev) => Math.max(0, prev - 1));

    try {
      const { error } = await supabaseClient
        .from('Notification')
        .update({ isRead: true })
        .eq('NotifID', notifID);

      if (error) {
        console.error('Error marking notification as read:', error);
      }
    } catch (err) {
      console.error('Error marking notification as read:', err);
    } finally {
      markingReadIdsRef.current.delete(notifID);
    }
  };

  const unreadNotifications = recentNotifications.filter((notif) => !notif.isRead);

  const getActiveTabName = () => {
    if (pathname === '/dashboard') return 'Overview';
    if (pathname === '/dashboard/notifications') return 'Notifications';
    if (pathname === '/dashboard/manual-controller') return 'Manual controller';
    if (pathname === '/dashboard/care-activity') return 'Care activity';
    if (pathname === '/dashboard/audit-log') return 'Audit log';
    if (pathname === '/dashboard/user-roles') return 'User & roles';
    if (pathname === '/dashboard/settings') return 'Settings';
    if (pathname === '/dashboard/profile') return 'Profile Settings';
    return 'Overview';
  };

  const baseNavItems = [
    { name: 'Overview', href: '/dashboard' },
    { name: 'Notifications', href: '/dashboard/notifications' },
    { name: 'Manual controller', href: '/dashboard/manual-controller' },
    { name: 'Care activity', href: '/dashboard/care-activity' },
  ];

  const adminNavItems = [
    { name: 'Audit log', href: '/dashboard/audit-log' },
    { name: 'User & roles', href: '/dashboard/user-roles' },
  ];

  const isAdmin = userRole.toLowerCase() === 'admin' || userRole.toLowerCase() === 'administrator';
  const navItems = isAdmin ? [...baseNavItems, ...adminNavItems] : baseNavItems;

  const clampedBattery = Math.min(Math.max(liveBattery.percent, 0), 100);
  const isBatteryCharging = Boolean(
    connectedDeviceId && liveBattery.hasReading && liveBattery.isCharging
  );
  const batteryBarWidth = Number(((clampedBattery / 100) * 20).toFixed(2));
  const batteryFillColor = !liveBattery.hasReading
    ? '#9ca3af'
    : isBatteryCharging
    ? '#16a34a'
    : clampedBattery <= 20
    ? '#dc2626'
    : clampedBattery <= 50
    ? '#d97706'
    : '#16a34a';

  return (
    <SettingsProvider>
      <div className="min-h-screen bg-gray-50/50 text-black font-sans flex relative">
        {/* SESSION EXPIRED NOTICE POP-UP */}
        {showExpiredPopup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="expired-notice-title"
            className="fixed inset-0 z-100 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-md bg-white border border-gray-100 rounded-2xl shadow-2xl p-6 space-y-5">
              <div className="flex items-start space-x-3.5">
                <div className="w-10 h-10 rounded-full bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <div className="space-y-1">
                  <h2
                    id="expired-notice-title"
                    className="text-base sm:text-lg font-extrabold text-gray-900"
                  >
                    Session Expired
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    Your session has expired after 30 minutes of inactivity. Please log in again to
                    continue.
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => window.location.replace('/?expired=1')}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer"
                >
                  OK, Back to Login
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ACCOUNT DEACTIVATED NOTICE POP-UP */}
        {showDeactivatedPopup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="deactivated-notice-title"
            className="fixed inset-0 z-100 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-md bg-white border border-gray-100 rounded-2xl shadow-2xl p-6 space-y-5">
              <div className="flex items-start space-x-3.5">
                <div className="w-10 h-10 rounded-full bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
                <div className="space-y-1">
                  <h2
                    id="deactivated-notice-title"
                    className="text-base sm:text-lg font-extrabold text-gray-900"
                  >
                    Account Deactivated
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    Your account has been deactivated by an administrator. You have been logged out
                    of your session.
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => window.location.replace('/')}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-xs cursor-pointer"
                >
                  OK, Back to Login
                </button>
              </div>
            </div>
          </div>
        )}

        {isMobileMenuOpen && (
          <div
            onClick={() => setIsMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/50 z-30 md:hidden backdrop-blur-xs"
          />
        )}

        <aside
          className={`w-64 bg-[#1da055] text-white flex flex-col justify-between p-6 fixed inset-y-0 left-0 z-40 shadow-xl transform transition-transform duration-300 ease-in-out ${
            isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
          }`}
        >
          <div>
            <div className="flex items-center justify-between mb-8">
              <Image
                src="/assets/logo1.2.png"
                alt="Sproutly Logo"
                width={120}
                height={32}
                className="object-contain h-8 w-auto"
                priority
              />
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="md:hidden text-white p-1.5 hover:bg-black/10 rounded-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="mb-6">
              <p className="text-xs uppercase tracking-wider text-green-200 font-semibold mb-3">
                Workspace
              </p>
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
                      {item.name === 'Notifications' && unreadCount > 0 && (
                        <span className="bg-black/30 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                          {unreadCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div>
              <p className="text-xs uppercase tracking-wider text-green-200 font-semibold mb-3">
                Preferences
              </p>
              <Link
                href="/dashboard/settings"
                className={`w-full flex items-center space-x-3 px-4 py-2.5 rounded-xl font-medium transition-colors text-sm ${
                  pathname === '/dashboard/settings'
                    ? 'bg-black/20 text-white'
                    : 'hover:bg-black/10 text-green-50'
                }`}
              >
                <span>Settings</span>
              </Link>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-green-600">
            <Link
              href="/dashboard/profile"
              className="flex items-center space-x-3 hover:opacity-80 transition-opacity truncate"
            >
              {/* Sidebar Profile Image or Initials */}
              <div className="w-9 h-9 rounded-full bg-white text-[#1da055] font-bold flex items-center justify-center shrink-0 text-xs overflow-hidden shadow-inner">
                {userProfile ? (
                  <img src={userProfile} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  userName.substring(0, 2).toUpperCase()
                )}
              </div>
              <div className="truncate">
                <p className="text-xs font-bold leading-tight truncate">{userName}</p>
                <p className="text-[10px] text-green-100 truncate capitalize">{userRole}</p>
              </div>
            </Link>

            <form
              action={logoutAction}
              onSubmit={() => {
                isLoggingOutRef.current = true;
                clearClientConnectedDeviceCookie();
                setConnectedDeviceId(null);
                setLiveBattery({ percent: 0, isCharging: false, hasReading: false, updatedAt: 0 });
                disconnectEsp32DeviceAction().catch(() => {});
              }}
            >
              <button
                type="submit"
                className="text-green-100 hover:text-white transition-colors shrink-0 ml-2 cursor-pointer bg-transparent border-none p-0 flex items-center"
                title="Logout"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                </svg>
              </button>
            </form>
          </div>
        </aside>

        <div className="flex-1 ml-0 md:ml-64 flex flex-col min-h-screen w-full overflow-x-hidden">
          <header className="h-17 bg-white border-b border-gray-200 flex items-center justify-between px-4 sm:px-8 sticky top-0 z-30">
            <div className="flex items-center space-x-2 text-xs sm:text-sm text-gray-700 font-bold truncate">
              <button
                onClick={() => setIsMobileMenuOpen(true)}
                className="md:hidden p-1.5 rounded-lg hover:bg-gray-100 text-gray-700 focus:outline-none"
                aria-label="Open menu"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                </svg>
              </button>

              <span className="text-base sm:text-lg text-black truncate">{getActiveTabName()}</span>
            </div>

            <div className="flex items-center space-x-2 sm:space-x-3">
              {/* Real-Time Battery Percentage & Dynamic Charging / Stationary Indicator */}
              <div
                aria-live="polite"
                title={
                  !connectedDeviceId
                    ? 'No ESP32 device connected'
                    : liveBattery.hasReading
                    ? isBatteryCharging
                      ? `Battery: ${clampedBattery}% (Charging)`
                      : `Battery: ${clampedBattery}% (Stationary)`
                    : 'Waiting for live battery reading...'
                }
                className={`inline-flex items-center space-x-1.5 sm:space-x-2 px-2.5 sm:px-3 py-1.5 rounded-xl border shadow-inner shrink-0 transition-colors duration-300 ${
                  !connectedDeviceId
                    ? 'bg-gray-100 border-gray-200/60 grayscale opacity-60'
                    : isBatteryCharging
                    ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-400/25'
                    : 'bg-gray-100 border-gray-200/60'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 32 16"
                  className="w-6 h-3.5 sm:w-7 sm:h-4 shrink-0"
                >
                  <defs>
                    <clipPath id="sproutly-battery-clip">
                      <rect
                        x="3"
                        y="4"
                        width={connectedDeviceId ? batteryBarWidth : 0}
                        height="8"
                        rx="1.5"
                      />
                    </clipPath>
                  </defs>

                  <rect
                    x="1"
                    y="2"
                    width="24"
                    height="12"
                    rx="3"
                    fill="none"
                    stroke={isBatteryCharging ? '#15803d' : '#374151'}
                    strokeWidth="1.8"
                  />
                  <rect
                    x="26.5"
                    y="5.5"
                    width="2.5"
                    height="5"
                    rx="1"
                    fill={isBatteryCharging ? '#15803d' : '#374151'}
                  />
                  <rect
                    x="3"
                    y="4"
                    width={connectedDeviceId ? batteryBarWidth : 0}
                    height="8"
                    rx="1.5"
                    fill={connectedDeviceId ? batteryFillColor : '#9ca3af'}
                    className="transition-[width,fill] duration-500 ease-out"
                  />

                  {/* Dynamic charging sweep + bolt ONLY while actively charging */}
                  {isBatteryCharging && (
                    <>
                      <g clipPath="url(#sproutly-battery-clip)">
                        <rect x="-4" y="4" width="7" height="8" fill="#86efac" opacity="0.75">
                          <animate
                            attributeName="x"
                            from="-4"
                            to="23"
                            dur="1.3s"
                            repeatCount="indefinite"
                          />
                        </rect>
                      </g>
                      <polygon
                        points="14.2,2.8 9.8,8.5 13.0,8.5 11.8,13.2 16.2,7.5 13.0,7.5"
                        fill="#facc15"
                        stroke="#1f2937"
                        strokeWidth="0.9"
                        strokeLinejoin="round"
                        className="animate-pulse"
                      />
                    </>
                  )}
                </svg>

                <span
                  className="text-xs font-extrabold tabular-nums"
                  style={{ color: connectedDeviceId ? batteryFillColor : '#6b7280' }}
                >
                  {connectedDeviceId ? clampedBattery : 0}%
                </span>

                {isBatteryCharging && (
                  <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-600 text-white">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-ping" />
                    <span>Charging</span>
                  </span>
                )}
              </div>

              <div className="relative flex items-center space-x-2 sm:space-x-3" ref={notificationRef}>
                {/* Current Date Displayed Beside Notification Bell */}
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-3 py-1.5 rounded-xl border border-gray-200/60 shadow-inner">
                  {currentDate}
                </span>

                <button
                  type="button"
                  onClick={() => setShowNotifications((prev) => !prev)}
                  className="relative p-2 rounded-full hover:bg-gray-100 transition-colors text-gray-600 focus:outline-none cursor-pointer"
                  aria-label="Toggle notifications"
                >
                  <svg
                    className="w-5 h-5 pointer-events-none"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                    />
                  </svg>
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse pointer-events-none"></span>
                  )}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 top-full mt-3 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-gray-100 p-4 z-50 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3 shrink-0">
                      <div className="flex items-center space-x-2">
                        <h3 className="font-bold text-gray-800 text-sm">Notifications</h3>
                        {unreadCount > 0 && (
                          <span className="text-[10px] bg-red-100 text-red-600 font-bold px-2 py-0.5 rounded-full">
                            {unreadCount} unread
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowNotifications(false)}
                        className="text-xs font-semibold text-gray-400 hover:text-black border border-gray-200 px-2.5 py-1 rounded-lg cursor-pointer"
                      >
                        Close
                      </button>
                    </div>

                    <div className="space-y-3 max-h-41.25 overflow-y-auto mb-3 pr-2 overscroll-contain scroll-smooth">
                      {unreadNotifications.length > 0 ? (
                        unreadNotifications.map((notif) => {
                          const dateObj = new Date(notif.created_at);
                          const timeString = isNaN(dateObj.getTime())
                            ? notif.created_at
                            : dateObj.toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              }) +
                              ', ' +
                              dateObj.toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              });

                          return (
                            <div
                              key={notif.NotifID}
                              onClick={() => handlePopupMarkAsRead(notif.NotifID, notif.isRead)}
                              className="p-3 rounded-xl relative transition-colors cursor-pointer border shrink-0 bg-sky-50/60 border-sky-100 hover:bg-sky-50"
                            >
                              <span className="absolute top-3 right-3 w-2 h-2 bg-red-500 rounded-full"></span>
                              <p className="text-xs text-gray-800 font-medium pr-4 leading-snug">
                                {notif.desc}
                              </p>
                              <p className="text-[10px] text-gray-400 mt-1.5">{timeString}</p>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-center py-6">
                          <p className="text-xs text-gray-500">No unread notifications</p>
                        </div>
                      )}
                    </div>

                    <Link
                      href="/dashboard/notifications"
                      onClick={() => setShowNotifications(false)}
                      className="block text-center w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2.5 rounded-xl text-xs transition-colors shrink-0"
                    >
                      See All
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </header>

          {children}
        </div>
      </div>
    </SettingsProvider>
  );
}