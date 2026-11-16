// app/dashboard/user-roles/page.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  fetchUsersDataAction,
  updateUserRoleAction,
  updateUserStatusAction,
  deleteUserAction,
  addUserAction,
} from './actions';

export default function UserRolesPage() {
  const router = useRouter();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All roles');
  const [statusFilter, setStatusFilter] = useState('All statuses');

  // Pagination state (5 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  // State for the custom confirmation modal
  const [pendingPromotion, setPendingPromotion] = useState<{ accId: any; newRole: string } | null>(null);

  // State for Add User modal
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [addUserFeedback, setAddUserFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const [metrics, setMetrics] = useState({
    totalAccounts: 0,
    onlineCount: 0,
    adminCount: 0,
    pendingCount: 0,
    deactivatedCount: 0,
  });

  const loadData = useCallback(async () => {
    const res = await fetchUsersDataAction(searchQuery, roleFilter, statusFilter);
    if (res.success) {
      setUsers(res.users);
      setMetrics(res.metrics);
    }
    setLoading(false);
  }, [searchQuery, roleFilter, statusFilter]);

  useEffect(() => {
    loadData();

    const intervalId = setInterval(() => {
      loadData();
    }, 10000);

    return () => clearInterval(intervalId);
  }, [loadData]);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, roleFilter, statusFilter]);

  // Open/Close Add User modal
  const openAddUserModal = () => {
    setNewUserEmail('');
    setAddUserFeedback(null);
    setIsAddUserOpen(true);
  };

  const closeAddUserModal = () => {
    if (isAddingUser) return;
    setIsAddUserOpen(false);
    setNewUserEmail('');
    setAddUserFeedback(null);
  };

  // Handle Add User Form Submit
  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddUserFeedback(null);

    const trimmedEmail = newUserEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      setAddUserFeedback({ type: 'error', text: 'Please enter an email address.' });
      return;
    }

    // Immediate client-side duplicate check against loaded users
    if (users.some((u) => u.email?.toLowerCase() === trimmedEmail)) {
      setAddUserFeedback({ type: 'error', text: 'This email address is already registered.' });
      return;
    }

    setIsAddingUser(true);
    const res = await addUserAction(trimmedEmail);
    setIsAddingUser(false);

    if (res.error) {
      setAddUserFeedback({ type: 'error', text: res.error });
    } else {
      setAddUserFeedback({
        type: 'success',
        text: res.message || 'User added and credentials sent!',
      });
      setNewUserEmail('');
      loadData();
      setTimeout(() => {
        setIsAddUserOpen(false);
        setAddUserFeedback(null);
      }, 1500);
    }
  };

  // Triggered when user selects Administrator from dropdown
  const handleRoleSelectChange = (accId: any, newRole: string) => {
    if (newRole.toLowerCase() === 'administrator' || newRole.toLowerCase() === 'admin') {
      setPendingPromotion({ accId, newRole });
    } else {
      executeRoleChange(accId, newRole);
    }
  };

  const executeRoleChange = async (accId: any, newRole: string) => {
    setPendingPromotion(null);
    const res = await updateUserRoleAction(accId, newRole);
    if (!res.error) {
      if (
        res.demoted &&
        (newRole.toLowerCase() === 'administrator' || newRole.toLowerCase() === 'admin')
      ) {
        alert(
          'You promoted another user to Administrator. You have been demoted to Staff and logged out.'
        );
        router.push('/');
        return;
      }
      loadData();
    } else {
      alert(`Failed to update role: ${res.error}`);
    }
  };

  const handleStatusChange = async (accId: any, targetStatus: string) => {
    const res = await updateUserStatusAction(accId, targetStatus);
    if (!res.error) {
      loadData();
    } else {
      alert(`Failed to update status: ${res.error}`);
    }
  };

  const handleDeleteUser = async (accId: any) => {
    if (confirm('Are you sure you want to permanently delete this rejected account?')) {
      const res = await deleteUserAction(accId);
      if (!res.error) {
        loadData();
      } else {
        alert(`Failed to delete user: ${res.error}`);
      }
    }
  };

  // Preview of derived username/password inside the modal
  const derivedCredentialPreview = newUserEmail
    .trim()
    .toLowerCase()
    .replace(/@gmail\.com$/i, '')
    .split('@')[0];

  // Pagination slice calculations
  const totalPages = Math.ceil(users.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentUsers = users.slice(startIndex, startIndex + itemsPerPage);

  return (
    <main className="p-4 sm:p-8 space-y-6 flex-1 bg-gray-50/30 relative min-h-screen flex flex-col justify-between">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-gray-400 font-medium">
              Administration <span className="mx-1">›</span>{' '}
              <span className="text-gray-600">User & roles</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
              User & roles
            </h1>
            <p className="text-xs sm:text-sm text-gray-500">
              Manage who can access Sproutly, change their role, or deactivate an account.
            </p>
          </div>

          <button
            type="button"
            onClick={openAddUserModal}
            className="inline-flex items-center justify-center gap-2 bg-[#1da055] hover:bg-[#178746] text-white text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            <span>Add User</span>
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
            <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">
              {metrics.totalAccounts}
            </span>
            <span className="text-xs text-gray-400 font-medium mt-1">Total account/s</span>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
            <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">
              {metrics.onlineCount}
            </span>
            <span className="text-xs text-gray-400 font-medium mt-1">Active now</span>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
            <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">
              {metrics.pendingCount}
            </span>
            <span className="text-xs text-gray-400 font-medium mt-1">Pending account/s</span>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs flex flex-col justify-between">
            <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">
              {metrics.deactivatedCount}
            </span>
            <span className="text-xs text-gray-400 font-medium mt-1">
              Deactivated / Rejected account/s
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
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
                    <td colSpan={5} className="py-12 text-center text-gray-400">
                      Loading users from database...
                    </td>
                  </tr>
                ) : currentUsers.length > 0 ? (
                  currentUsers.map((user, index) => {
                    const roleStr = user.role || 'Staff';
                    const isAdmin =
                      roleStr.toLowerCase() === 'administrator' ||
                      roleStr.toLowerCase() === 'admin';
                    const statusStr = user.status || 'Active';
                    const isPending = statusStr.toLowerCase() === 'pending';
                    const isRejected = statusStr.toLowerCase() === 'rejected';
                    const isDeactivated =
                      statusStr.toLowerCase() === 'deactivated' ||
                      statusStr.toLowerCase() === 'inactive' ||
                      isRejected;

                    const isOnline =
                      !isDeactivated &&
                      !isPending &&
                      user.last_seen &&
                      new Date().getTime() - new Date(user.last_seen).getTime() < 30000;
                    const initials = user.username
                      ? user.username.substring(0, 2).toUpperCase()
                      : 'US';

                    return (
                      <tr
                        key={user.AccID || user.email || index}
                        className="hover:bg-gray-50/60 transition-colors"
                      >
                        <td className="py-4 px-6 whitespace-nowrap">
                          <div className="flex items-center space-x-3">
                            {user.profile ? (
                              <img
                                src={user.profile}
                                alt={user.username}
                                className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-green-100 text-green-700 font-bold flex items-center justify-center text-xs shrink-0">
                                {initials}
                              </div>
                            )}
                            <div>
                              <p className="font-bold text-gray-900 text-xs">{user.username}</p>
                              <p className="text-[11px] text-gray-400">
                                {user.email || 'No email provided'}
                              </p>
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
                              onChange={(e) => handleRoleSelectChange(user.AccID, e.target.value)}
                              className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-lg px-2.5 py-1.5 border-none outline-none cursor-pointer transition-colors"
                            >
                              <option value="Administrator">Administrator</option>
                              <option value="Staff">Staff</option>
                            </select>
                          )}
                        </td>

                        <td className="py-4 px-6 whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                isOnline ? 'bg-emerald-500' : 'bg-gray-300'
                              }`}
                            ></span>
                            <span className="text-gray-600 text-xs font-medium">
                              {isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                        </td>

                        <td className="py-4 px-6 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              isRejected || statusStr.toLowerCase() === 'deactivated'
                                ? 'bg-red-50 text-red-600 border border-red-200/60'
                                : isPending
                                ? 'bg-amber-50 text-amber-700 border border-amber-200/60'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                            }`}
                          >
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
                                <svg
                                  className="w-4 h-4"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2.5}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M5 13l4 4L19 7"
                                  />
                                </svg>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStatusChange(user.AccID, 'Rejected')}
                                title="Reject Account"
                                className="w-8 h-8 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <svg
                                  className="w-4 h-4"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2.5}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M6 18L18 6M6 6l12 12"
                                  />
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
                          ) : isAdmin ? (
                            <span className="text-[11px] text-gray-400 font-medium italic">
                              Protected
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                handleStatusChange(
                                  user.AccID,
                                  statusStr.toLowerCase() === 'active' ? 'Deactivated' : 'Active'
                                )
                              }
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
      </div>

      {/* Pagination Controls */}
      {!loading && users.length > 0 && (
        <div className="flex items-center justify-between pt-4 pb-2 border-t border-gray-200 mt-auto bg-white px-4 sm:px-6 rounded-2xl shadow-sm border">
          <p className="text-xs text-gray-500 font-medium">
            Showing <span className="font-bold text-gray-700">{startIndex + 1}</span> to{' '}
            <span className="font-bold text-gray-700">
              {Math.min(startIndex + itemsPerPage, users.length)}
            </span>{' '}
            of <span className="font-bold text-gray-700">{users.length}</span> entries
          </p>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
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
              onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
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

      {/* ADD USER MODAL POP-UP */}
      {isAddUserOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl border border-gray-100 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 text-[#1da055] flex items-center justify-center shrink-0">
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
                      d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"
                    />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-gray-900">Add New User</h3>
                  <p className="text-xs text-gray-500">
                    Credentials will be generated and emailed automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAddUserModal}
                disabled={isAddingUser}
                className="text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleAddUserSubmit} className="space-y-4">
              {addUserFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium border ${
                    addUserFeedback.type === 'error'
                      ? 'bg-red-50 border-red-200 text-red-600'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  }`}
                >
                  {addUserFeedback.text}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 block">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  disabled={isAddingUser}
                  value={newUserEmail}
                  onChange={(e) => {
                    setNewUserEmail(e.target.value);
                    if (addUserFeedback) setAddUserFeedback(null);
                  }}
                  placeholder="juandelacruz@gmail.com"
                  className="w-full px-3.5 py-2.5 bg-gray-50/50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-all disabled:opacity-50"
                  autoFocus
                />
              </div>

              {derivedCredentialPreview && (
                <div className="p-3 bg-gray-50 border border-gray-200/80 rounded-xl text-xs text-gray-600 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-gray-400">Username:</span>
                    <span className="font-mono font-semibold text-gray-800">
                      {derivedCredentialPreview}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Default Password:</span>
                    <span className="font-mono font-semibold text-gray-800">
                      {derivedCredentialPreview}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={closeAddUserModal}
                  disabled={isAddingUser}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingUser || !newUserEmail.trim()}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#1da055] text-white hover:bg-[#178746] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isAddingUser ? 'Sending...' : 'Create & Send Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOM WARNING MODAL POP-UP */}
      {pendingPromotion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3 text-amber-600">
              <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center shrink-0">
                <svg
                  className="w-6 h-6"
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
              <h3 className="text-lg font-extrabold text-gray-900">Confirm Admin Promotion</h3>
            </div>

            <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
              Warning: Promoting another user to Administrator will automatically demote your
              account to Staff and log you out. Do you want to proceed?
            </p>

            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setPendingPromotion(null)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeRoleChange(pendingPromotion.accId, pendingPromotion.newRole)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#2a2a2a] text-white hover:bg-black transition-colors cursor-pointer"
              >
                Proceed & Demote
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}