// app/dashboard/audit-log/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { fetchAuditLogsAction } from './actions';

interface AuditLogItem {
  id: number;
  dateTime: string;
  role: string;
  notification: string;
  category: string;
  user: string;
  email: string;
  initials: string;
  avatarBg: string;
}

export default function AuditLogPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All roles');
  
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Fetch audit logs on mount and poll for updates
  useEffect(() => {
    async function loadData() {
      const res = await fetchAuditLogsAction();
      if (res.success) {
        setAuditLogs(res.logs);
      }
      setIsLoading(false);
    }

    loadData();

    // Auto-refresh interval every 3 seconds
    const intervalId = setInterval(() => {
      loadData();
    }, 3000);

    return () => clearInterval(intervalId);
  }, []);

  // Filter logic based on search input and role dropdown
  const filteredLogs = auditLogs.filter((log) => {
    const matchesSearch = 
      log.notification.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.user.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.category.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesRole = 
      roleFilter === 'All roles' || log.role.toLowerCase() === roleFilter.toLowerCase();

    return matchesSearch && matchesRole;
  });

  return (
    <main className="p-4 sm:p-8 space-y-6 flex-1 bg-gray-50/30">
      
      {/* Breadcrumb & Header */}
      <div className="space-y-1">
        <div className="text-xs text-gray-400 font-medium">
          Administration <span className="mx-1">›</span> <span className="text-gray-600">Global reports</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">Audit Log</h1>
        <p className="text-xs sm:text-sm text-gray-500">
          Every notification in the system and the user who triggered it.
        </p>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
        
        {/* Search Input */}
        <div className="relative flex-1 max-w-md">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-gray-400">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </span>
          <input 
            type="text" 
            placeholder="Search notification and user" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-gray-50/50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-all"
          />
        </div>

        {/* Filters */}
        <div className="flex items-center space-x-3">
          <select 
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-gray-50/50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-xl px-3 py-2 outline-none font-medium cursor-pointer focus:ring-2 focus:ring-green-500"
          >
            <option value="All roles">All roles</option>
            <option value="Admin">Admin</option>
            <option value="Staff">Staff</option>
          </select>

          <button 
            type="button" 
            onClick={() => { setSearchQuery(''); setRoleFilter('All roles'); }}
            className="text-xs font-semibold text-gray-500 hover:text-black px-3 py-2 border border-gray-200 rounded-xl bg-gray-50/50 transition-colors"
          >
            Reset
          </button>
        </div>

      </div>

      {/* Audit Log Table */}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-gray-100 text-[11px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50/50">
                <th className="py-3.5 px-6">Date & Time</th>
                <th className="py-3.5 px-6">Role</th>
                <th className="py-3.5 px-6">Notification</th>
                <th className="py-3.5 px-6">Triggered By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs sm:text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-gray-400 font-medium text-sm">
                    Loading audit logs...
                  </td>
                </tr>
              ) : filteredLogs.length > 0 ? (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50/60 transition-colors">
                    
                    {/* Date & Time */}
                    <td className="py-4 px-6 text-gray-600 font-medium whitespace-nowrap">
                      {log.dateTime}
                    </td>

                    {/* Role Tag */}
                    <td className="py-4 px-6 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        log.role.toLowerCase() === 'admin' 
                          ? 'bg-purple-50 text-purple-700 border border-purple-200/60' 
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                      }`}>
                        {log.role}
                      </span>
                    </td>

                    {/* Notification Description */}
                    <td className="py-4 px-6">
                      <p className="font-semibold text-gray-900">{log.notification}</p>
                      <p className="text-[11px] text-gray-400 font-medium mt-0.5">{log.category}</p>
                    </td>

                    {/* Triggered By User Profile */}
                    <td className="py-4 px-6 whitespace-nowrap">
                      <div className="flex items-center space-x-3">
                        <div className={`w-8 h-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 ${log.avatarBg}`}>
                          {log.initials}
                        </div>
                        <div>
                          <p className="font-bold text-gray-900 text-xs">{log.user}</p>
                          <p className="text-[11px] text-gray-400">{log.email}</p>
                        </div>
                      </div>
                    </td>

                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-gray-400 text-sm font-medium">
                    No audit logs found matching your criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

    </main>
  );
}