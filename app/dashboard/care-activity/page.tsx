// app/dashboard/care-activity/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { fetchCareActivitiesAction } from './actions';

interface CareActivityItem {
  id: number;
  user: string;
  userImage: string | null;
  description: string;
  datetime: string;
  rawDate: string;
  color: string;
}

export default function CareActivityPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [userFilter, setUserFilter] = useState('All users');
  const [dateFilter, setDateFilter] = useState('All dates');
  const [activities, setActivities] = useState<CareActivityItem[]>([]);
  const [availableUsers, setAvailableUsers] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  useEffect(() => {
    async function loadData() {
      const res = await fetchCareActivitiesAction();
      if (res.success) {
        setActivities(res.activities);
        setAvailableUsers(res.users);
      }
      setIsLoading(false);
    }

    // Initial fetch
    loadData();

    // Auto-refresh polling every 10 seconds for stability
    const intervalId = setInterval(loadData, 10000);
    return () => clearInterval(intervalId);
  }, []);

  // Reset to page 1 whenever search term or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, userFilter, dateFilter]);

  const filteredActivities = activities.filter(activity => {
    const matchesSearch =
      activity.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      activity.user.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesUser = userFilter === 'All users' || activity.user === userFilter;

    let matchesDate = true;
    if (dateFilter !== 'All dates') {
      const activityDate = new Date(activity.rawDate);
      const now = new Date();

      if (dateFilter === 'Today') {
        matchesDate = activityDate.toDateString() === now.toDateString();
      } else if (dateFilter === 'This Week') {
        const weekAgo = new Date();
        weekAgo.setDate(now.getDate() - 7);
        matchesDate = activityDate >= weekAgo;
      } else if (dateFilter === 'This Month') {
        matchesDate =
          activityDate.getMonth() === now.getMonth() &&
          activityDate.getFullYear() === now.getFullYear();
      }
    }

    return matchesSearch && matchesUser && matchesDate;
  });

  // Pagination calculations
  const totalPages = Math.ceil(filteredActivities.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentActivities = filteredActivities.slice(startIndex, startIndex + itemsPerPage);

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 bg-gray-50/30 min-h-screen flex flex-col justify-between">
      
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">Care activity</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">Watering, fertilizing, and other care done for your seedlings</p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-4">
          
          <div className="relative flex-1 w-full">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <svg className="w-5 h-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input 
              type="text" 
              placeholder="Search description" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white shadow-sm"
            />
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <select 
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="w-full sm:w-auto bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl focus:ring-2 focus:ring-green-500 px-4 py-2.5 outline-none font-medium cursor-pointer shadow-sm"
            >
              <option value="All users">All users</option>
              {availableUsers.map(user => (
                <option key={user} value={user}>{user}</option>
              ))}
            </select>

            <select 
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full sm:w-auto bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl focus:ring-2 focus:ring-green-500 px-4 py-2.5 outline-none font-medium cursor-pointer shadow-sm"
            >
              <option value="All dates">All dates</option>
              <option value="Today">Today</option>
              <option value="This Week">This Week</option>
              <option value="This Month">This Month</option>
            </select>
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-137.5">
              
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/50 text-[10px] sm:text-xs text-gray-500 uppercase tracking-wider font-bold">
                  <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/4">User</th>
                  <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/2">Description</th>
                  <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/4">Date & Time</th>
                </tr>
              </thead>
              
              <tbody className="divide-y divide-gray-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-12 text-center text-sm text-gray-400 font-medium">
                      Loading care activities...
                    </td>
                  </tr>
                ) : currentActivities.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-12 text-center text-sm text-gray-400 font-medium">
                      No care activities found.
                    </td>
                  </tr>
                ) : (
                  currentActivities.map((activity) => (
                    <tr key={activity.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="px-4 sm:px-6 py-4 sm:py-5">
                        <div className="flex items-center space-x-3">
                          {activity.userImage ? (
                            <img 
                              src={activity.userImage} 
                              alt={activity.user} 
                              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover shrink-0 border border-gray-200 shadow-sm"
                            />
                          ) : (
                            <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full ${activity.color} shrink-0 flex items-center justify-center text-xs font-bold text-gray-700 shadow-inner`}>
                              {activity.user.charAt(0).toUpperCase()}
                            </span>
                          )}
                          <span className="text-xs sm:text-sm font-bold text-gray-800">{activity.user}</span>
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-4 sm:py-5">
                        <span className="text-xs sm:text-sm text-gray-600 font-medium">{activity.description}</span>
                      </td>
                      <td className="px-4 sm:px-6 py-4 sm:py-5">
                        <span className="text-xs sm:text-sm text-gray-400 whitespace-nowrap">{activity.datetime}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

            </table>
          </div>
        </div>
      </div>

      {/* Pagination Controls */}
      {!isLoading && filteredActivities.length > 0 && (
        <div className="flex items-center justify-between pt-4 pb-2 border-t border-gray-200 mt-auto bg-white px-4 sm:px-6 rounded-2xl shadow-sm border">
          <p className="text-xs text-gray-500 font-medium">
            Showing <span className="font-bold text-gray-700">{startIndex + 1}</span> to <span className="font-bold text-gray-700">{Math.min(startIndex + itemsPerPage, filteredActivities.length)}</span> of <span className="font-bold text-gray-700">{filteredActivities.length}</span> entries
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