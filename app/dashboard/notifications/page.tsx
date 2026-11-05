// app/dashboard/notifications/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { fetchNotificationsAction, markNotificationAsReadAction } from './actions';

interface NotificationItem {
  NotifID: number;
  created_at: string;
  desc: string;
  AccID: number;
  isRead: boolean;
}

export default function NotificationsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Pagination state (5 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  useEffect(() => {
    async function loadData() {
      const res = await fetchNotificationsAction();
      if (res.notifications) {
        setNotifications(res.notifications);
      }
      setIsLoading(false);
    }

    loadData();

    // Polling interval set to 10 seconds for stability
    const intervalId = setInterval(() => {
      loadData();
    }, 10000);

    return () => clearInterval(intervalId);
  }, []);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedDate]);

  const handleMarkAsRead = async (notifID: number, currentIsRead: boolean) => {
    if (currentIsRead) return;

    // Optimistic UI update
    setNotifications(prev =>
      prev.map(item => item.NotifID === notifID ? { ...item, isRead: true } : item)
    );

    const res = await markNotificationAsReadAction(notifID);
    if (res.error) {
      console.error(res.error);
    }
  };

  const sortedNotifications = [...notifications].sort((a, b) => {
    if (a.isRead !== b.isRead) {
      return a.isRead ? 1 : -1;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  const filteredNotifications = sortedNotifications.filter(item => {
    const matchesSearch = 
      (item.desc && item.desc.toLowerCase().includes(searchQuery.toLowerCase())) ||
      String(item.NotifID).includes(searchQuery);

    if (!matchesSearch) return false;

    if (selectedDate) {
      const itemDateOnly = new Date(item.created_at).toISOString().split('T')[0];
      return itemDateOnly === selectedDate;
    }

    return true;
  });

  // Pagination calculations
  const totalPages = Math.ceil(filteredNotifications.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentNotifications = filteredNotifications.slice(startIndex, startIndex + itemsPerPage);

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 bg-gray-50/30 min-h-screen flex flex-col justify-between">
      
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">Notification</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">Readings and events that need attention.</p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          
          <div className="relative flex-1 max-w-xl">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-gray-400">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search notifications..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl pl-10 pr-4 py-2.5 outline-none focus:ring-2 focus:ring-green-500 transition-shadow shadow-sm placeholder-gray-400 font-medium"
            />
          </div>

          <div className="flex items-center space-x-2 self-start sm:self-auto">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl px-4 py-2.5 outline-none font-bold cursor-pointer focus:ring-2 focus:ring-green-500 transition-shadow shadow-sm"
            />
            {selectedDate && (
              <button
                onClick={() => setSelectedDate('')}
                className="text-xs text-gray-500 hover:text-red-600 font-semibold px-2 py-2.5 bg-white border border-gray-200 rounded-xl transition-colors cursor-pointer"
                title="Clear date filter"
              >
                Clear
              </button>
            )}
          </div>
        </div>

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
              const timeString = isNaN(dateObj.getTime()) ? item.created_at : dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              const dateString = isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

              return (
                <div 
                  key={item.NotifID} 
                  onClick={() => handleMarkAsRead(item.NotifID, item.isRead)}
                  className={`py-6 px-4 sm:px-6 transition-all duration-300 ease-in-out cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-4 relative ${
                    !item.isRead ? 'bg-sky-50/50 hover:bg-sky-50/80' : 'bg-white hover:bg-gray-50/60'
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
                      <svg className="w-3.5 h-3.5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <span>{timeString}</span>
                    </div>
                    {dateString && <span className="text-[10px] text-gray-400 mt-0.5">{dateString}</span>}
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
            Showing <span className="font-bold text-gray-700">{startIndex + 1}</span> to <span className="font-bold text-gray-700">{Math.min(startIndex + itemsPerPage, filteredNotifications.length)}</span> of <span className="font-bold text-gray-700">{filteredNotifications.length}</span> entries
          </p>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                currentPage === 1 
                  ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed' 
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 cursor-pointer'
              }`}
            >
              Previous
            </button>
            <span className="text-xs font-bold text-gray-700 px-2">
              Page {currentPage} of {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                currentPage === totalPages 
                  ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed' 
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 cursor-pointer'
              }`}
            >
              Next
            </button>
          </div>
        </div>
      )}

    </main>
  );
}