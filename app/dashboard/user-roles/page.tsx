// app/dashboard/user-roles/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import { updateUserRoleAction, updateUserStatusAction, deleteUserAction, updateLastSeenAction } from './actions';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

export default function UserRolesPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All roles');
  const [statusFilter, setStatusFilter] = useState('All statuses');

  const fetchUsers = async () => {
    try {
      function getCookie(name: string) {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return parts.pop()?.split(';').shift();
      }

      const activeUser = getCookie('sproutly_session');

      // Send a heartbeat ping for the currently logged-in user
      if (activeUser) {
        await updateLastSeenAction(activeUser);
      }

      const { data, error } = await supabase
        .from('UserAcc')
        .select('*')
        .order('username', { ascending: true });

      if (!error && data) {
        setUsers(data);
      }
    } catch (err) {
      console.error('Error fetching users:', err);
    } finally {
      loading && setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();

    // Poll every 10 seconds to sync online statuses across multiple users on the internet
    const intervalId = setInterval(() => {
      fetchUsers();
    }, 10000);

    return () => clearInterval(intervalId);
  }, []);

  const handleRoleChange = async (accId: any, newRole: string) => {
    const res = await updateUserRoleAction(accId, newRole);
    if (!res.error) {
      fetchUsers();
    } else {
      alert(`Failed to update role: ${res.error}`);
    }
  };

  const handleStatusChange = async (accId: any, targetStatus: string) => {
    const res = await updateUserStatusAction(accId, targetStatus);
    if (!res.error) {
      fetchUsers();
    } else {
      alert(`Failed to update status: ${res.error}`);
    }
  };

  const handleDeleteUser = async (accId: any) => {
    if (confirm('Are you sure you want to permanently delete this rejected account?')) {
      const res = await deleteUserAction(accId);
      if (!res.error) {
        fetchUsers();
      } else {
        alert(`Failed to delete user: ${res.error}`);
      }
    }
  };

  const totalAccounts = users.length;
  
  // Count users active within the last 30 seconds globally
  const onlineCount = users.filter(u => {
    const isDeactivated = ['deactivated', 'inactive', 'rejected'].includes((u.status || '').toLowerCase());
    const isPending = (u.status || '').toLowerCase() === 'pending';
    if (isDeactivated || isPending || !u.last_seen) return false;

    const lastSeenTime = new Date(u.last_seen).getTime();
    const now = new Date().getTime();
    return (now - lastSeenTime) < 30000;
  }).length;

  const adminCount = users.filter(u => u.role?.toLowerCase() === 'administrator' || u.role?.toLowerCase() === 'admin').length;
  const deactivatedCount = users.filter(u => ['deactivated', 'inactive', 'rejected'].includes(u.status?.toLowerCase())).length;

  const filteredUsers = users.filter((user) => {
    const matchesSearch = 
      user.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesRole = 
      roleFilter === 'All roles' || user.role?.toLowerCase() === roleFilter.toLowerCase();
    
    const userStatus = user.status || 'Active';
    const matchesStatus = 
      statusFilter === 'All statuses' || userStatus.toLowerCase() === statusFilter.toLowerCase();

    return matchesSearch && matchesRole && matchesStatus;
  });

  return (
    <main className="p-4 sm:p-8 space-y-6 flex-1 bg-gray-50/30">
      <div className="space-y-1">
        <div className="text-xs text-gray-400 font-medium">
          Administration <span className="mx-1">›</span> <span className="text-gray-600">User & roles</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">User & roles</h1>
        <p className="text-xs sm:text-sm text-gray-500">
          Manage who can access Sproutly, change their role, or deactivate an account.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
          <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">{totalAccounts}</span>
          <span className="text-xs text-gray-400 font-medium mt-1">Total accounts</span>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
          <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">{onlineCount}</span>
          <span className="text-xs text-gray-400 font-medium mt-1">Active now</span>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
          <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">{adminCount}</span>
          <span className="text-xs text-gray-400 font-medium mt-1">Admins</span>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
          <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">{deactivatedCount}</span>
          <span className="text-xs text-gray-400 font-medium mt-1">Deactivated / Rejected</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-gray-400">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </span>
          <input 
            type="text" 
            placeholder="Search name or email" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-gray-50/50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-all"
          />
        </div>

        <div className="flex items-center space-x-3">
          <select 
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-gray-50/50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-xl px-3 py-2 outline-none font-medium cursor-pointer focus:ring-2 focus:ring-green-500"
          >
            <option value="All roles">All roles</option>
            <option value="Administrator">Administrator</option>
            <option value="Staff">Staff</option>
          </select>

          <select 
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-gray-50/50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-xl px-3 py-2 outline-none font-medium cursor-pointer focus:ring-2 focus:ring-green-500"
          >
            <option value="All statuses">All statuses</option>
            <option value="Active">Active</option>
            <option value="Deactivated">Deactivated</option>
            <option value="Pending">Pending</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 text-[11px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50/50">
                <th className="py-3.5 px-6">User</th>
                <th className="py-3.5 px-6">Role</th>
                <th className="py-3.5 px-6">Status</th>
                <th className="py-3.5 px-6">Account</th>
                <th className="py-3.5 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs sm:text-sm">
              {loading ? (
                <tr key="loading-row">
                  <td colSpan={5} className="py-12 text-center text-gray-400">Loading users from database...</td>
                </tr>
              ) : filteredUsers.length > 0 ? (
                filteredUsers.map((user, index) => {
                  const roleStr = user.role || 'Staff';
                  const isAdmin = roleStr.toLowerCase() === 'administrator' || roleStr.toLowerCase() === 'admin';
                  const statusStr = user.status || 'Active';
                  const isPending = statusStr.toLowerCase() === 'pending';
                  const isRejected = statusStr.toLowerCase() === 'rejected';
                  const isDeactivated = statusStr.toLowerCase() === 'deactivated' || statusStr.toLowerCase() === 'inactive' || isRejected;
                  
                  // Evaluate online status based on timestamp recency (within 30 seconds)
                  const isOnline = !isDeactivated && !isPending && user.last_seen && (new Date().getTime() - new Date(user.last_seen).getTime() < 30000);
                  const initials = user.username ? user.username.substring(0, 2).toUpperCase() : 'US';

                  return (
                    <tr key={user.AccID || user.email || index} className="hover:bg-gray-50/60 transition-colors">
                      <td className="py-4 px-6 whitespace-nowrap">
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 rounded-full bg-green-100 text-green-700 font-bold flex items-center justify-center text-xs shrink-0">
                            {initials}
                          </div>
                          <div>
                            <p className="font-bold text-gray-900 text-xs">{user.username}</p>
                            <p className="text-[11px] text-gray-400">{user.email || 'No email provided'}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-6 whitespace-nowrap">
                        {isAdmin ? (
                          <span className="inline-block bg-gray-100 text-gray-800 text-xs font-semibold rounded-lg px-2.5 py-1.5">
                            Administrator
                          </span>
                        ) : (
                          <select 
                            value={roleStr} 
                            onChange={(e) => handleRoleChange(user.AccID, e.target.value)}
                            className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-lg px-2.5 py-1.5 border-none outline-none cursor-pointer transition-colors"
                          >
                            <option value="Administrator">Administrator</option>
                            <option value="Staff">Staff</option>
                          </select>
                        )}
                      </td>

                      <td className="py-4 px-6 whitespace-nowrap">
                        <div className="flex items-center space-x-2">
                          <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-gray-300'}`}></span>
                          <span className="text-gray-600 text-xs font-medium">
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                        </div>
                      </td>

                      <td className="py-4 px-6 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          isRejected || statusStr.toLowerCase() === 'deactivated'
                            ? 'bg-red-50 text-red-600 border border-red-200/60' 
                            : isPending
                            ? 'bg-amber-50 text-amber-700 border border-amber-200/60'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                        }`}>
                          {statusStr}
                        </span>
                      </td>

                      <td className="py-4 px-6 text-right whitespace-nowrap">
                        {isPending ? (
                          <div className="flex items-center justify-end space-x-2">
                            <button 
                              type="button"
                              onClick={() => handleStatusChange(user.AccID, 'Active')}
                              title="Approve Account"
                              className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            </button>
                            <button 
                              type="button"
                              onClick={() => handleStatusChange(user.AccID, 'Rejected')}
                              title="Reject Account"
                              className="w-8 h-8 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        ) : isRejected ? (
                          <div className="flex items-center justify-end space-x-2">
                            <button 
                              type="button"
                              onClick={() => handleStatusChange(user.AccID, 'Active')}
                              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                            >
                              Approve
                            </button>
                            <button 
                              type="button"
                              onClick={() => handleDeleteUser(user.AccID)}
                              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <button 
                            type="button"
                            onClick={() => handleStatusChange(user.AccID, statusStr.toLowerCase() === 'active' ? 'Deactivated' : 'Active')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
                              statusStr.toLowerCase() !== 'active'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' 
                                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            {statusStr.toLowerCase() !== 'active' ? 'Activate' : 'Deactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr key="empty-row">
                  <td colSpan={5} className="py-12 text-center text-gray-400 text-sm">
                    No users found matching your criteria.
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