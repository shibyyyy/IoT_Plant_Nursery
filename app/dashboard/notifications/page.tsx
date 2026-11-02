// app/dashboard/notifications/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { supabase as supabaseClient } from '../../../utils/supabase'; 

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

  useEffect(() => {
    function getCookie(name: string) {
      const value = `; ${document.cookie}`;
      const parts = value.split(`; ${name}=`);
      if (parts.length === 2) return parts.pop()?.split(';').shift();
    }

    async function fetchUserAndNotifications() {
      try {
        const loggedInUsername = getCookie('sproutly_session') || 'admin';

        // 1. Get AccID from UserAcc table based on the logged-in username
        const { data: userData, error: userError } = await supabaseClient
          .from('UserAcc')
          .select('AccID')
          .eq('username', loggedInUsername)
          .maybeSingle();

        if (userError || !userData) {
          console.error('Error fetching user account:', userError);
          setIsLoading(false);
          return;
        }

        const currentAccID = userData.AccID;

        // 2. Query notifications strictly filtered by AccID
        const { data: notifData, error: notifError } = await supabaseClient
          .from('Notification')
          .select('*')
          .eq('AccID', currentAccID)
          .order('created_at', { ascending: false });

        if (!notifError && notifData) {
          setNotifications(notifData);
        } else {
          console.error('Error fetching notifications:', notifError);
        }
      } catch (err) {
        console.error('Unexpected error:', err);
      } finally {
        setIsLoading(false);
      }
    }

    // Initial fetch on mount
    fetchUserAndNotifications();

    // Set up auto-refresh polling every 1 second
    const intervalId = setInterval(() => {
      fetchUserAndNotifications();
    }, 1000);

    return () => clearInterval(intervalId); // Cleanup interval on unmount
  }, []);

  // Handle clicking a notification to mark it as read
  const handleMarkAsRead = async (notifID: number, currentIsRead: boolean) => {
    if (currentIsRead) return; // Already read

    try {
      const { error } = await supabaseClient
        .from('Notification')
        .update({ isRead: true })
        .eq('NotifID', notifID);

      if (!error) {
        setNotifications(prev =>
          prev.map(item => item.NotifID === notifID ? { ...item, isRead: true } : item)
        );
      } else {
        console.error('Error updating notification status:', error);
      }
    } catch (err) {
      console.error('Unexpected error marking as read:', err);
    }
  };

  // Sort: Unread items first, followed by read items. Both groups sorted chronologically (newest first).
  const sortedNotifications = [...notifications].sort((a, b) => {
    if (a.isRead !== b.isRead) {
      return a.isRead ? 1 : -1;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  // Filter notifications based on search query and selected date
  const filteredNotifications = sortedNotifications.filter(item => {
    const matchesSearch = 
      (item.desc && item.desc.toLowerCase().includes(searchQuery.toLowerCase())) ||
      String(item.NotifID).includes(searchQuery);

    if (!matchesSearch) return false;

    if (selectedDate) {
      // Compare item creation date (YYYY-MM-DD) with the selected date picker value
      const itemDateOnly = new Date(item.created_at).toISOString().split('T')[0];
      return itemDateOnly === selectedDate;
    }

    return true;
  });

  return (
    <main className="p-4 sm:p-8 space-y-6 flex-1 bg-gray-50/30 min-h-screen">
      
      {/* Header Title & Subtitle */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">Notification</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Readings and events that need attention.</p>
      </div>

      {/* Filter and Search Bar Section */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        
        {/* Search Input */}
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

        {/* Date Chooser & Clear Filter Option */}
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
              className="text-xs text-gray-500 hover:text-red-600 font-semibold px-2 py-2.5 bg-white border border-gray-200 rounded-xl transition-colors"
              title="Clear date filter"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Notifications List Container */}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden divide-y divide-gray-100">
        {isLoading ? (
          <div className="p-12 text-center text-sm text-gray-400 font-medium">
            Loading notifications...
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400 font-medium">
            No notifications found for your account.
          </div>
        ) : (
          filteredNotifications.map((item) => {
            const dateObj = new Date(item.created_at);
            const timeString = isNaN(dateObj.getTime()) ? item.created_at : dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateString = isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

            return (
              <div 
                key={item.NotifID} 
                onClick={() => handleMarkAsRead(item.NotifID, item.isRead)}
                className={`py-6 px-4 sm:px-6 transition-all duration-300 ease-in-out cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                  !item.isRead ? 'bg-sky-50/50 hover:bg-sky-50/80' : 'bg-white hover:bg-gray-50/60'
                }`}
              >
                <div className="space-y-1.5 flex-1 pr-2">
                  
                  {/* Description */}
                  <p className="text-base sm:text-lg text-gray-900 font-semibold leading-relaxed">
                    {item.desc}
                  </p>

                </div>

                {/* Timestamp */}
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

    </main>
  );
}