// app/dashboard/notifications/page.tsx
'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchNotificationsAction,
  markNotificationAsReadAction,
  clearAllNotificationsAction,
} from './actions';

interface NotificationItem {
  NotifID: number;
  created_at: string;
  desc: string;
  AccID: number;
  isRead: boolean;
}

function toLocalDateKey(rawDate: string): string | null {
  const dateObj = new Date(rawDate);
  if (isNaN(dateObj.getTime())) return null;
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function NotificationsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Clear-all confirmation modal state
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const isClearingRef = useRef(false);
  const pendingReadIdsRef = useRef<Set<number>>(new Set());
  const intervalIdRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isRedirectingRef = useRef(false);

  // Pagination state (5 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const loadData = useCallback(async () => {
    if (isClearingRef.current || isRedirectingRef.current) return;
    const res = await fetchNotificationsAction();
    if (isClearingRef.current || isRedirectingRef.current) return;

    if (res.error === 'Not authenticated') {
      isRedirectingRef.current = true;
      if (intervalIdRef.current !== null) {
        clearInterval(intervalIdRef.current);
        intervalIdRef.current = null;
      }
      window.location.href = '/';
      return;
    }

    if (res.notifications) {
      const pendingIds = pendingReadIdsRef.current;
      setNotifications(
        res.notifications.map((item: NotificationItem) =>
          pendingIds.has(item.NotifID) ? { ...item, isRead: true } : item
        )
      );
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadData();

    // Polling interval set to 10 seconds for stability
    intervalIdRef.current = setInterval(() => {
      loadData();
    }, 10000);

    return () => {
      if (intervalIdRef.current !== null) {
        clearInterval(intervalIdRef.current);
        intervalIdRef.current = null;
      }
    };
  }, [loadData]);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedDate]);

  // Allow closing the confirmation dialog with the Escape key
  useEffect(() => {
    if (!isClearModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isClearing) {
        setIsClearModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isClearModalOpen, isClearing]);

  const handleMarkAsRead = async (notifID: number, currentIsRead: boolean) => {
    if (currentIsRead || pendingReadIdsRef.current.has(notifID)) return;

    pendingReadIdsRef.current.add(notifID);
    setActionError(null);

    // Optimistic UI update
    setNotifications((prev) =>
      prev.map((item) => (item.NotifID === notifID ? { ...item, isRead: true } : item))
    );

    try {
      const res = await markNotificationAsReadAction(notifID);
      if (res.error) {
        setActionError(res.error);
        setNotifications((prev) =>
          prev.map((item) => (item.NotifID === notifID ? { ...item, isRead: false } : item))
        );
      }
    } catch {
      setActionError('Failed to update notification status.');
      setNotifications((prev) =>
        prev.map((item) => (item.NotifID === notifID ? { ...item, isRead: false } : item))
      );
    } finally {
      pendingReadIdsRef.current.delete(notifID);
    }
  };

  const handleConfirmClearAll = async () => {
    if (isClearing) return;

    setIsClearing(true);
    isClearingRef.current = true;
    setActionError(null);

    try {
      const res = await clearAllNotificationsAction();

      if (res.error) {
        setActionError(res.error);
        setIsClearModalOpen(false);
        return;
      }

      pendingReadIdsRef.current.clear();
      setNotifications([]);
      setCurrentPage(1);
      setIsClearModalOpen(false);
    } catch {
      setActionError('An unexpected error occurred while clearing notifications.');
      setIsClearModalOpen(false);
    } finally {
      setIsClearing(false);
      isClearingRef.current = false;
    }
  };

  const sortedNotifications = [...notifications].sort((a, b) => {
    if (a.isRead !== b.isRead) {
      return a.isRead ? 1 : -1;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  const filteredNotifications = sortedNotifications.filter((item) => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !normalizedQuery ||
      (item.desc && item.desc.toLowerCase().includes(normalizedQuery)) ||
      String(item.NotifID).includes(normalizedQuery);

    if (!matchesSearch) return false;

    if (selectedDate) {
      return toLocalDateKey(item.created_at) === selectedDate;
    }

    return true;
  });

  // Pagination calculations with out-of-bounds clamping
  const totalPages = Math.ceil(filteredNotifications.length / itemsPerPage) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * itemsPerPage;
  const currentNotifications = filteredNotifications.slice(startIndex, startIndex + itemsPerPage);

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 bg-gray-50/30 min-h-screen flex flex-col justify-between">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
            Notification
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Readings and events that need attention.
          </p>
        </div>

        {/* Error feedback banner if an action fails */}
        {actionError && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium px-4 py-3 rounded-xl flex items-center justify-between">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-500 hover:text-red-700 font-bold ml-4 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Search, Date Filter & Clear Notifications Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-xl">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-gray-400">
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
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </span>
            <input
              type="text"
              maxLength={200}
              placeholder="Search notifications..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl pl-10 pr-4 py-2.5 outline-none focus:ring-2 focus:ring-green-500 transition-shadow shadow-sm placeholder-gray-400 font-medium"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl px-4 py-2.5 outline-none font-bold cursor-pointer focus:ring-2 focus:ring-green-500 transition-shadow shadow-sm"
            />
            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="text-xs text-gray-500 hover:text-red-600 font-semibold px-3 py-2.5 bg-white border border-gray-200 rounded-xl transition-colors cursor-pointer shadow-sm"
                title="Clear date filter"
              >
                Reset date
              </button>
            )}
            {!isLoading && notifications.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setIsClearModalOpen(true);
                }}
                className="inline-flex items-center space-x-1.5 bg-white border border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                <svg
                  className="w-4 h-4 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                <span>Clear notifications</span>
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden divide-y divide-gray-100">
          {isLoading ? (
            <div className="p-12 text-center text-sm text-gray-400 font-medium">
              Loading notifications...
            </div>
          ) : currentNotifications.length === 0 ? (
            <div className="p-12 text-center text-sm text-gray-400 font-medium">
              No notifications found for your account.
            </div>
          ) : (
            currentNotifications.map((item) => {
              const dateObj = new Date(item.created_at);
              const timeString = isNaN(dateObj.getTime())
                ? item.created_at
                : dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              const dateString = isNaN(dateObj.getTime())
                ? ''
                : dateObj.toLocaleDateString([], {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  });

              return (
                <div
                  key={item.NotifID}
                  onClick={() => handleMarkAsRead(item.NotifID, item.isRead)}
                  className={`py-6 px-4 sm:px-6 transition-all duration-300 ease-in-out cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-4 relative ${
                    !item.isRead
                      ? 'bg-sky-50/50 hover:bg-sky-50/80'
                      : 'bg-white hover:bg-gray-50/60'
                  }`}
                >
                  <div className="space-y-1.5 flex-1 pr-2 flex items-start space-x-3">
                    {!item.isRead && (
                      <span className="w-2.5 h-2.5 bg-red-500 rounded-full shrink-0 mt-2"></span>
                    )}

                    <p className="text-base sm:text-lg text-gray-900 font-semibold leading-relaxed">
                      {item.desc}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end text-gray-400 text-xs shrink-0 self-start pt-0.5">
                    <div className="flex items-center">
                      <svg
                        className="w-3.5 h-3.5 mr-1"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <span>{timeString}</span>
                    </div>
                    {dateString && (
                      <span className="text-[10px] text-gray-400 mt-0.5">{dateString}</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Pagination Controls */}
      {!isLoading && filteredNotifications.length > 0 && (
        <div className="flex items-center justify-between pt-4 pb-2 border-t border-gray-200 mt-auto bg-white px-4 sm:px-6 rounded-2xl shadow-sm border">
          <p className="text-xs text-gray-500 font-medium">
            Showing <span className="font-bold text-gray-700">{startIndex + 1}</span> to{' '}
            <span className="font-bold text-gray-700">
              {Math.min(startIndex + itemsPerPage, filteredNotifications.length)}
            </span>{' '}
            of <span className="font-bold text-gray-700">{filteredNotifications.length}</span>{' '}
            entries
          </p>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setCurrentPage((prev) => Math.max(Math.min(prev, totalPages) - 1, 1))}
              disabled={safePage === 1}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                safePage === 1
                  ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 cursor-pointer'
              }`}
            >
              Previous
            </button>
            <span className="text-xs font-bold text-gray-700 px-2">
              Page {safePage} of {totalPages}
            </span>
            <button
              onClick={() =>
                setCurrentPage((prev) => Math.min(Math.min(prev, totalPages) + 1, totalPages))
              }
              disabled={safePage === totalPages}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                safePage === totalPages
                  ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 cursor-pointer'
              }`}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Pop-up Modal */}
      {isClearModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-notif-modal-title"
          onClick={() => {
            if (!isClearing) setIsClearModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border border-gray-100 rounded-2xl shadow-xl p-6 space-y-5"
          >
            <div className="flex items-start space-x-3.5">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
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
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                  />
                </svg>
              </div>
              <div className="space-y-1">
                <h2
                  id="clear-notif-modal-title"
                  className="text-base sm:text-lg font-bold text-gray-900"
                >
                  Clear all notifications?
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
                  Are you sure you want to remove all{' '}
                  <span className="font-semibold text-gray-700">{notifications.length}</span>{' '}
                  notification{notifications.length === 1 ? '' : 's'}? This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2.5 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setIsClearModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={handleConfirmClearAll}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {isClearing ? 'Clearing...' : 'Yes, clear all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}