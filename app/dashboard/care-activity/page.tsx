// app/dashboard/care-activity/page.tsx
'use client';

import React, { useState } from 'react';

// Updated mock data to use 'user' instead of 'operation'
const initialActivities = [
  {
    id: 1,
    user: 'Jamie Lee',
    description: 'Bed A3 watered for 3 minutes',
    datetime: 'Wed, 21 Oct 2026 - 10:42 AM',
    color: 'bg-[#6fe6ff]', // Light cyan
  },
  {
    id: 2,
    user: 'Alex Rivera',
    description: 'Grow lights turned on in Bed 1',
    datetime: 'Wed, 21 Oct 2026 - 11:23 AM',
    color: 'bg-[#d8fb6b]', // Light lime
  },
  {
    id: 3,
    user: 'Jamie Lee',
    description: 'Applied to Bed 2',
    datetime: 'Wed, 21 Oct 2026 - 12:37 AM',
    color: 'bg-[#ff7b7b]', // Light coral red
  }
];

export default function CareActivityPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [userFilter, setUserFilter] = useState('All users');
  const [dateFilter, setDateFilter] = useState('All dates');

  // Filter logic based on search description and the selected user
  const filteredActivities = initialActivities.filter(activity => {
    const matchesSearch = 
      activity.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      activity.user.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesUser = userFilter === 'All users' || activity.user === userFilter;
    
    return matchesSearch && matchesUser;
  });

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      
      {/* Header Title */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Care activity</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Watering, fertilizing, and other care done for your seedlings</p>
      </div>

      {/* Search and Filters - Stacked on mobile, row on larger screens */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        
        {/* Search Bar */}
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
            className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-green-500 focus:border-green-500 bg-white"
          />
        </div>

        {/* Dropdowns */}
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <select 
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="w-full sm:w-auto bg-white border border-gray-200 text-gray-600 text-xs sm:text-sm rounded-lg focus:ring-green-500 focus:border-green-500 px-4 py-2 outline-none font-medium cursor-pointer"
          >
            <option value="All users">All users</option>
            <option value="Jamie Lee">Jamie Lee</option>
            <option value="Alex Rivera">Alex Rivera</option>
          </select>

          <select 
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full sm:w-auto bg-white border border-gray-200 text-gray-600 text-xs sm:text-sm rounded-lg focus:ring-green-500 focus:border-green-500 px-4 py-2 outline-none font-medium cursor-pointer"
          >
            <option value="All dates">All dates</option>
            <option value="Today">Today</option>
            <option value="This Week">This Week</option>
            <option value="This Month">This Month</option>
          </select>
        </div>
      </div>

      {/* Activity Table with horizontal scroll wrapper for mobile */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[550px]">
            
            {/* Table Header */}
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/30 text-[10px] sm:text-xs text-gray-500 uppercase tracking-wider font-bold">
                <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/4">User</th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/2">Description</th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 w-1/4">Date & Time</th>
              </tr>
            </thead>
            
            {/* Table Body */}
            <tbody className="divide-y divide-gray-100">
              {filteredActivities.map((activity) => (
                <tr key={activity.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <div className="flex items-center space-x-3">
                      <span className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full ${activity.color} shrink-0`}></span>
                      <span className="text-xs sm:text-sm font-medium text-gray-700">{activity.user}</span>
                    </div>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span className="text-xs sm:text-sm text-gray-600">{activity.description}</span>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span className="text-xs sm:text-sm text-gray-500 whitespace-nowrap">{activity.datetime}</span>
                  </td>
                </tr>
              ))}
              
              {/* Empty state padding rows */}
              {Array.from({ length: 3 }).map((_, index) => (
                <tr key={`empty-${index}`}>
                  <td className="px-4 sm:px-6 py-5 sm:py-7"></td>
                  <td className="px-4 sm:px-6 py-5 sm:py-7"></td>
                  <td className="px-4 sm:px-6 py-5 sm:py-7"></td>
                </tr>
              ))}
            </tbody>

          </table>
        </div>
      </div>

    </main>
  );
}