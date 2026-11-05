// app/dashboard/profile/page.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  fetchProfileDataAction, 
  updateProfileDataAction, 
  changePasswordAction, 
  updateAvatarAction, 
  removeAvatarAction,
  checkUsernameExistsAction,
  checkEmailExistsAction
} from './actions';

export default function ProfileSettingsPage() {
  const [email, setEmail] = useState('Loading...');
  const [username, setUsername] = useState('Loading...');
  const [role, setRole] = useState('Staff');
  const [profileUrl, setProfileUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [isEditing, setIsEditing] = useState(false);
  const [tempEmail, setTempEmail] = useState(email);
  const [tempUsername, setTempUsername] = useState(username);

  // Validation states
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function loadProfile() {
      const result = await fetchProfileDataAction();
      
      if (result.data) {
        setUsername(result.data.username);
        setEmail(result.data.email);
        setRole(result.data.role || 'Staff');
        setProfileUrl(result.data.profile || null);
        setTempUsername(result.data.username);
        setTempEmail(result.data.email);
      }
      setIsLoading(false);
    }

    loadProfile();
  }, []);

  const handleStartEditing = () => {
    setTempEmail(email);
    setTempUsername(username);
    setUsernameError(null);
    setEmailError(null);
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
    setTempEmail(email);
    setTempUsername(username);
    setUsernameError(null);
    setEmailError(null);
  };

  // Immediate Username Validation (Length 8-12 + Uniqueness)
  const handleUsernameChange = async (val: string) => {
    setTempUsername(val);
    if (val.length < 8 || val.length > 12) {
      setUsernameError('Username must be 8-12 characters long.');
      return;
    }
    const res = await checkUsernameExistsAction(val.trim());
    if (res.exists) {
      setUsernameError('Username is already taken.');
    } else {
      setUsernameError(null);
    }
  };

  // Immediate Email Validation (Strict format with 2-3 letter extension + Uniqueness)
  const handleEmailChange = async (val: string) => {
    setTempEmail(val);
    const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
    if (!emailRegex.test(val)) {
      setEmailError('Invalid email format (must have a 2-3 letter extension like .com, .ph).');
      return;
    }
    const res = await checkEmailExistsAction(val.trim());
    if (res.exists) {
      setEmailError('Email is already taken.');
    } else {
      setEmailError(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (usernameError || emailError) {
      alert('Please fix the validation errors before saving.');
      return;
    }

    setUsername(tempUsername);
    setEmail(tempEmail);
    setIsEditing(false);

    const result = await updateProfileDataAction(tempUsername, tempEmail);
    
    if (result.error) {
      alert(result.error);
      setUsername(username);
      setEmail(email);
      setTempUsername(username);
      setTempEmail(email);
    } else {
      alert('Profile updated successfully!');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      alert('File size exceeds 2MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64String = reader.result as string;
      setProfileUrl(base64String);

      const res = await updateAvatarAction(base64String);
      if (res.error) {
        alert(res.error);
      } else {
        alert('Profile picture updated successfully!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = async () => {
    if (confirm('Are you sure you want to remove your profile picture?')) {
      setProfileUrl(null);
      const res = await removeAvatarAction();
      if (res.error) {
        alert(res.error);
      } else {
        alert('Profile picture removed.');
      }
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords don't match!");
      return;
    }

    const result = await changePasswordAction(currentPassword, newPassword);

    if (result.error) {
      setPasswordError(result.error);
    } else {
      setPasswordSuccess("Password changed successfully!");
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        setIsPasswordModalOpen(false);
        setPasswordSuccess(null);
      }, 1500);
    }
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
      
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Profile Settings</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Manage your profile, password and preferences.</p>
      </div>

      <div className="w-full space-y-6">
        
        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm">
          <form onSubmit={handleSaveProfile}>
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
                    disabled={!!usernameError || !!emailError}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors ${
                      usernameError || emailError 
                        ? 'bg-gray-300 text-gray-500 cursor-not-allowed' 
                        : 'bg-[#22c55e] hover:bg-green-600 text-white cursor-pointer'
                    }`}
                  >
                    Save Changes
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center space-x-4 sm:space-x-6 mb-6 sm:mb-8">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#8ceb8c] text-green-900 flex items-center justify-center text-lg sm:text-xl font-bold shrink-0 shadow-inner overflow-hidden">
                {profileUrl ? (
                  <img src={profileUrl} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  username ? username.substring(0, 2).toUpperCase() : 'U'
                )}
              </div>
              <div className="space-y-1">
                <h3 className="text-lg sm:text-xl font-bold text-gray-800">{username}</h3>
                <p className="text-xs text-gray-500 font-medium capitalize">{role}</p>
                
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                  accept="image/*" 
                  className="hidden" 
                />

                <div className="flex space-x-2 pt-1">
                  <button 
                    type="button" 
                    onClick={() => fileInputRef.current?.click()} 
                    className="text-xs text-[#1da055] hover:underline font-semibold cursor-pointer"
                  >
                    Change photo
                  </button>
                  {profileUrl && (
                    <>
                      <span className="text-gray-300">|</span>
                      <button 
                        type="button" 
                        onClick={handleRemovePhoto} 
                        className="text-xs text-red-500 hover:underline font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500">Username (8-12 chars)</label>
                <input 
                  type="text" 
                  disabled={!isEditing}
                  value={isEditing ? tempUsername : username} 
                  onChange={(e) => handleUsernameChange(e.target.value)} 
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500' : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`} 
                />
                {usernameError && <p className="text-xs text-red-500 font-semibold mt-1">{usernameError}</p>}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500">Email Address</label>
                <input 
                  type="email" 
                  disabled={!isEditing}
                  value={isEditing ? tempEmail : email} 
                  onChange={(e) => handleEmailChange(e.target.value)} 
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500' : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`} 
                />
                {emailError && <p className="text-xs text-red-500 font-semibold mt-1">{emailError}</p>}
              </div>
            </div>
          </form>
        </div>

        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-gray-800">Password Security</h2>
            <p className="text-xs text-gray-500 mt-0.5">Protect your account with a secure password.</p>
          </div>
          <button 
            type="button" 
            onClick={() => {
              setPasswordError(null);
              setPasswordSuccess(null);
              setIsPasswordModalOpen(true);
            }}
            className="bg-[#1da055] text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer self-start sm:self-auto"
          >
            Change password
          </button>
        </div>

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
              <p className="text-xs text-gray-500">Use 8-64 characters with letters, numbers, and symbols only.</p>
              
              {passwordError && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-2.5 rounded-xl text-xs font-semibold">
                  {passwordError}
                </div>
              )}
              {passwordSuccess && (
                <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-2.5 rounded-xl text-xs font-semibold">
                  {passwordSuccess}
                </div>
              )}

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