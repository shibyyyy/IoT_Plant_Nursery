// app/dashboard/audit-log/page.tsx
'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchAuditLogsAction } from './actions';

interface AuditLogItem {
  id: number;
  dateTime: string;
  role: string;
  notification: string;
  category: string;
  user: string;
  email: string;
  profile: string | null;
  initials: string;
  avatarBg: string;
  rawDate: string;
}

const isAdminRole = (role: string) => {
  const lower = role.trim().toLowerCase();
  return lower === 'admin' || lower === 'administrator';
};

export default function AuditLogPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All roles');
  const [dateFilter, setDateFilter] = useState('All dates');

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isFetchingRef = useRef(false);
  const intervalIdRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopPollingRef = useRef(false);

  // Pagination state (5 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const stopPolling = useCallback(() => {
    stopPollingRef.current = true;
    if (intervalIdRef.current !== null) {
      clearInterval(intervalIdRef.current);
      intervalIdRef.current = null;
    }
  }, []);

  const loadData = useCallback(async () => {
    if (isFetchingRef.current || stopPollingRef.current) return;
    isFetchingRef.current = true;
    try {
      const res = await fetchAuditLogsAction();
      if (res.success) {
        const profileMap = res.profiles || {};
        const hydratedLogs: AuditLogItem[] = res.logs.map((log) => ({
          id: log.id,
          dateTime: log.dateTime,
          role: log.role,
          notification: log.notification,
          category: log.category,
          user: log.user,
          email: log.email,
          profile:
            log.profileKey && Object.prototype.hasOwnProperty.call(profileMap, log.profileKey)
              ? profileMap[log.profileKey]
              : null,
          initials: log.initials,
          avatarBg: log.avatarBg,
          rawDate: log.rawDate,
        }));
        setErrorMessage(null);
        setAuditLogs(hydratedLogs);
      } else {
        setAuditLogs([]);
        setErrorMessage(res.error || 'Unable to load audit logs.');
        stopPolling();
      }
    } catch {
      setAuditLogs([]);
      setErrorMessage('Unable to load audit logs.');
      stopPolling();
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
    }
  }, [stopPolling]);

  useEffect(() => {
    stopPollingRef.current = false;
    loadData();

    // Polling interval set to 3 seconds for updates (paused while tab is hidden)
    intervalIdRef.current = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    }, 3000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !stopPollingRef.current) {
        loadData();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (intervalIdRef.current !== null) {
        clearInterval(intervalIdRef.current);
        intervalIdRef.current = null;
      }
    };
  }, [loadData]);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, roleFilter, dateFilter]);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfToday.getDate() - startOfToday.getDay());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredLogs = auditLogs.filter((log) => {
    const matchesSearch =
      !normalizedQuery ||
      log.notification.toLowerCase().includes(normalizedQuery) ||
      log.user.toLowerCase().includes(normalizedQuery) ||
      log.category.toLowerCase().includes(normalizedQuery);

    const matchesRole =
      roleFilter === 'All roles' ||
      (roleFilter.toLowerCase() === 'admin'
        ? isAdminRole(log.role)
        : log.role.toLowerCase() === roleFilter.toLowerCase());

    let matchesDate = true;
    if (dateFilter !== 'All dates') {
      const logDate = new Date(log.rawDate);
      if (isNaN(logDate.getTime())) {
        matchesDate = false;
      } else if (dateFilter === 'Today') {
        matchesDate = logDate >= startOfToday;
      } else if (dateFilter === 'This week') {
        matchesDate = logDate >= startOfWeek;
      } else if (dateFilter === 'This month') {
        matchesDate = logDate >= startOfMonth;
      }
    }

    return matchesSearch && matchesRole && matchesDate;
  });

  // Pagination calculations with out-of-bounds clamping
  const totalPages = Math.ceil(filteredLogs.length / itemsPerPage) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * itemsPerPage;
  const currentLogs = filteredLogs.slice(startIndex, startIndex + itemsPerPage);

  return (
    <main className="p-4 sm:p-8 space-y-6 flex-1 bg-gray-50/30 min-h-screen flex flex-col justify-between">
      <div className="space-y-6">
        <div className="space-y-1">
          
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
            Audit Log
          </h1>
          <p className="text-xs sm:text-sm text-gray-500">
            Every notification in the system and the user who triggered it.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <div className="relative flex-1 max-w-md">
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
              placeholder="Search notification and user"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-gray-50/50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="bg-gray-50/50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-xl px-3 py-2 outline-none font-medium cursor-pointer focus:ring-2 focus:ring-green-500"
            >
              <option value="All roles">All roles</option>
              <option value="Admin">Admin</option>
              <option value="Staff">Staff</option>
            </select>

            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-gray-50/50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-xl px-3 py-2 outline-none font-medium cursor-pointer focus:ring-2 focus:ring-green-500"
            >
              <option value="All dates">All dates</option>
              <option value="Today">Today</option>
              <option value="This week">This week</option>
              <option value="This month">This month</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setRoleFilter('All roles');
                setDateFilter('All dates');
              }}
              className="text-xs font-semibold text-gray-500 hover:text-black px-3 py-2 border border-gray-200 rounded-xl bg-gray-50/50 transition-colors cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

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
                ) : errorMessage ? (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-red-600 text-sm font-medium">
                      {errorMessage}
                    </td>
                  </tr>
                ) : currentLogs.length > 0 ? (
                  currentLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="py-4 px-6 text-gray-600 font-medium whitespace-nowrap">
                        {log.dateTime}
                      </td>

                      <td className="py-4 px-6 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            isAdminRole(log.role)
                              ? 'bg-purple-50 text-purple-700 border border-purple-200/60'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                          }`}
                        >
                          {log.role}
                        </span>
                      </td>

                      <td className="py-4 px-6">
                        <p className="font-semibold text-gray-900">{log.notification}</p>
                        <p className="text-[11px] text-gray-400 font-medium mt-0.5">
                          {log.category}
                        </p>
                      </td>

                      <td className="py-4 px-6 whitespace-nowrap">
                        <div className="flex items-center space-x-3">
                          {log.profile ? (
                            <img
                              src={log.profile}
                              alt={log.user}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
                            />
                          ) : (
                            <div
                              className={`w-8 h-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 ${log.avatarBg}`}
                            >
                              {log.initials}
                            </div>
                          )}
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
      </div>

      {/* Pagination Controls */}
      {!isLoading && filteredLogs.length > 0 && (
        <div className="flex items-center justify-between pt-4 pb-2 border-t border-gray-200 mt-auto bg-white px-4 sm:px-6 rounded-2xl shadow-sm border">
          <p className="text-xs text-gray-500 font-medium">
            Showing <span className="font-bold text-gray-700">{startIndex + 1}</span> to{' '}
            <span className="font-bold text-gray-700">
              {Math.min(startIndex + itemsPerPage, filteredLogs.length)}
            </span>{' '}
            of <span className="font-bold text-gray-700">{filteredLogs.length}</span> entries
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
    </main>
  );
}