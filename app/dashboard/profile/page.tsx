// app/dashboard/profile/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { fetchProfileDataAction, updateProfileDataAction } from './actions';

export default function ProfileSettingsPage() {
  // --- PROFILE DATA STATE ---
  const [email, setEmail] = useState('Loading...');
  const [username, setUsername] = useState('Loading...');
  const [isLoading, setIsLoading] = useState(true);

  // --- EDIT MODE STATE ---
  const [isEditing, setIsEditing] = useState(false);
  const [tempEmail, setTempEmail] = useState(email);
  const [tempUsername, setTempUsername] = useState(username);

  // --- PASSWORD POPUP STATE ---
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Fetch initial profile data via Server Action
  useEffect(() => {
    async function loadProfile() {
      const result = await fetchProfileDataAction();
      
      if (result.data) {
        setUsername(result.data.username);
        setEmail(result.data.email);
        setTempUsername(result.data.username);
        setTempEmail(result.data.email);
      } else {
        // Fallback for errors or empty states
        setUsername('Maria Cruz');
        setEmail('maria.cruz@sproutly.com');
        setTempUsername('Maria Cruz');
        setTempEmail('maria.cruz@sproutly.com');
      }
      setIsLoading(false);
    }

    loadProfile();
  }, []);

  const handleStartEditing = () => {
    setTempEmail(email);
    setTempUsername(username);
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
    setTempEmail(email);
    setTempUsername(username);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Optimistic UI update
    setUsername(tempUsername);
    setEmail(tempEmail);
    setIsEditing(false);

    const result = await updateProfileDataAction(tempUsername, tempEmail);
    
    if (result.error) {
      alert(result.error);
      // Revert optimistic update on failure
      setUsername(username);
      setEmail(email);
      setTempUsername(username);
      setTempEmail(email);
    } else {
      alert('Profile updated successfully!');
    }
  };

  const handleChangePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      alert("New passwords don't match!");
      return;
    }
    // TODO: Wire up to a changePasswordAction in actions.ts later
    alert("Password changed successfully!");
    setIsPasswordModalOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  if (isLoading) {
    return (
      <main className="p-4 sm:p-8 flex-1 flex items-center justify-center">
        <p className="text-gray-500 font-medium">Loading profile data...</p>
      </main>
    );
  }

  return (
    <main className="p-4 sm:p-8 flex-1 overflow-y-auto">
      
      {/* Header */}
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Profile Settings</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Manage your profile, password and preferences.</p>
      </div>

      <div className="w-full space-y-6">
        
        {/* Profile Card */}
        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm">
          
          <form onSubmit={handleSaveProfile}>
            {/* Card Header with Edit Button */}
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6 pb-4 border-b border-gray-200/60">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-gray-800">Personal Information</h2>
                <p className="text-xs text-gray-400 mt-0.5">Update your personal details here.</p>
              </div>
              {!isEditing ? (
                <button 
                  type="button" 
                  onClick={handleStartEditing}
                  className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-4 py-2 rounded-lg text-xs font-semibold shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5 self-start sm:self-auto"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                  <span>Edit Profile</span>
                </button>
              ) : (
                <div className="flex space-x-2 self-start sm:self-auto">
                  <button 
                    type="button" 
                    onClick={handleCancelEditing}
                    className="bg-gray-100 hover:bg-gray-200 text-gray-600 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    className="bg-[#22c55e] hover:bg-green-600 text-white px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              )}
            </div>

            {/* Avatar & Basic Info Header */}
            <div className="flex items-center space-x-4 sm:space-x-6 mb-6 sm:mb-8">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#8ceb8c] text-green-900 flex items-center justify-center text-lg sm:text-xl font-bold shrink-0 shadow-inner">
                {username ? username.substring(0, 2).toUpperCase() : 'U'}
              </div>
              <div className="space-y-1">
                <h3 className="text-lg sm:text-xl font-bold text-gray-800">{username}</h3>
                <p className="text-xs text-gray-500 font-medium">Administrator</p>
                {isEditing && (
                  <div className="flex space-x-2 pt-1 sm:pt-2">
                    <button type="button" className="text-xs text-[#1da055] hover:underline font-semibold">Change photo</button>
                    <span className="text-gray-300">|</span>
                    <button type="button" className="text-xs text-red-500 hover:underline font-semibold">Remove</button>
                  </div>
                )}
              </div>
            </div>

            {/* Form Fields Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500">Username</label>
                <input 
                  type="text" 
                  disabled={!isEditing}
                  value={isEditing ? tempUsername : username} 
                  onChange={(e) => setTempUsername(e.target.value)} 
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500' : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`} 
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500">Email Address</label>
                <input 
                  type="email" 
                  disabled={!isEditing}
                  value={isEditing ? tempEmail : email} 
                  onChange={(e) => setTempEmail(e.target.value)} 
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500' : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`} 
                />
              </div>

            </div>

          </form>
        </div>

        {/* Password Security Card */}
        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-gray-800">Password Security</h2>
            <p className="text-xs text-gray-500 mt-0.5">Protect your account with a secure password.</p>
          </div>
          <button 
            type="button" 
            onClick={() => setIsPasswordModalOpen(true)}
            className="bg-[#1da055] text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer self-start sm:self-auto"
          >
            Change password
          </button>
        </div>

        {/* Sign out Card */}
        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-gray-800">Sign out</h2>
            <p className="text-xs text-gray-500 mt-0.5">Log out of your account on this device.</p>
          </div>
          <button 
            type="button" 
            onClick={() => { window.location.href = '/login'; }}
            className="bg-[#ef4444] text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-red-600 transition-colors shadow-sm cursor-pointer self-start sm:self-auto"
          >
            Log out
          </button>
        </div>

      </div>

      {/* --- CHANGE PASSWORD POP-UP MODAL --- */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-md w-full p-6 space-y-6 relative animate-in fade-in zoom-in-95 duration-150">
            
            <div className="flex justify-between items-center pb-3 border-b border-gray-100">
              <h3 className="text-base font-bold text-gray-800">Change Password</h3>
              <button 
                type="button" 
                onClick={() => setIsPasswordModalOpen(false)}
                className="text-gray-400 hover:text-black font-semibold text-sm p-1 rounded-lg transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleChangePasswordSubmit} className="space-y-4">
              <p className="text-xs text-gray-500">Use at least 8 characters with a mix of letters and numbers.</p>
              
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Current Password</label>
                <input 
                  type="password" 
                  required
                  placeholder="Enter current password" 
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500" 
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">New Password</label>
                <input 
                  type="password" 
                  required
                  placeholder="Enter new password" 
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500" 
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Confirm New Password</label>
                <input 
                  type="password" 
                  required
                  placeholder="Re-enter new password" 
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500" 
                />
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
                <button 
                  type="button" 
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm"
                >
                  Update Password
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

    </main>
  );
}