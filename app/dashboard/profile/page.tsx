// app/dashboard/profile/page.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  fetchProfileDataAction,
  updateUsernameAction,
  sendEmailChangeCodeAction,
  verifyEmailChangeAction,
  sendPasswordVerificationCodeAction,
  verifyPasswordCodeAction,
  changePasswordAction,
  updateAvatarAction,
  removeAvatarAction,
  checkUsernameExistsAction,
  checkEmailExistsAction,
} from './actions';

export default function ProfileSettingsPage() {
  const [email, setEmail] = useState('Loading...');
  const [username, setUsername] = useState('Loading...');
  const [role, setRole] = useState('Staff');
  const [profileUrl, setProfileUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [isEditing, setIsEditing] = useState(false);
  const [tempEmail, setTempEmail] = useState('');
  const [tempUsername, setTempUsername] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Validation states
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  // Email change OTP verification modal states
  const [isEmailVerifyModalOpen, setIsEmailVerifyModalOpen] = useState(false);
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [emailVerifyError, setEmailVerifyError] = useState<string | null>(null);
  const [emailVerifySuccess, setEmailVerifySuccess] = useState<string | null>(null);

  // Multi-step password change modal states
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordStep, setPasswordStep] = useState<'email' | 'verify' | 'reset'>('email');
  const [verifyEmailInput, setVerifyEmailInput] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);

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

  // Track precisely what changed during edit mode
  const trimmedTempUsername = tempUsername.trim();
  const trimmedTempEmail = tempEmail.trim();
  const isUsernameChanged = trimmedTempUsername !== username;
  const isEmailChanged = trimmedTempEmail.toLowerCase() !== email.trim().toLowerCase();
  const hasProfileChanges = isUsernameChanged || isEmailChanged;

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

  // Validate username only when modified from the current username
  const handleUsernameChange = async (val: string) => {
    setTempUsername(val);
    const trimmed = val.trim();

    if (trimmed === username) {
      setUsernameError(null);
      return;
    }

    if (trimmed.length < 8 || trimmed.length > 12) {
      setUsernameError('Username must be 8-12 characters long.');
      return;
    }

    const res = await checkUsernameExistsAction(trimmed);
    setUsernameError(res.exists ? 'Username is already taken.' : null);
  };

  // Validate email only when modified from the current email
  const handleEmailChange = async (val: string) => {
    setTempEmail(val);
    const trimmed = val.trim();

    if (trimmed.toLowerCase() === email.trim().toLowerCase()) {
      setEmailError(null);
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,3}$/;
    if (!emailRegex.test(trimmed)) {
      setEmailError('Invalid email format (must have a 2-3 letter extension like .com, .ph).');
      return;
    }

    const res = await checkEmailExistsAction(trimmed);
    setEmailError(res.exists ? 'Email is already taken.' : null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    if (usernameError || emailError) {
      alert('Please fix the validation errors before saving.');
      return;
    }

    // 1. Nothing changed: exit edit mode cleanly with zero DB calls
    if (!hasProfileChanges) {
      setIsEditing(false);
      return;
    }

    // 2. Email changed (with or without username change): require current-email OTP verification
    if (isEmailChanged) {
      setIsSavingProfile(true);
      setEmailVerifyError(null);
      setEmailVerifySuccess(null);

      const res = await sendEmailChangeCodeAction(
        trimmedTempEmail,
        isUsernameChanged ? trimmedTempUsername : undefined
      );
      setIsSavingProfile(false);

      if (res.error) {
        alert(res.error);
        return;
      }

      setEmailVerificationCode('');
      setEmailVerifySuccess(`Verification code sent to ${email}.`);
      setIsEmailVerifyModalOpen(true);
      return;
    }

    // 3. Username-only change: update immediately without email verification
    setIsSavingProfile(true);
    const result = await updateUsernameAction(trimmedTempUsername);
    setIsSavingProfile(false);

    if (result.error) {
      alert(result.error);
    } else {
      setUsername(trimmedTempUsername);
      setTempUsername(trimmedTempUsername);
      setIsEditing(false);
      alert('Username updated successfully!');
    }
  };

  const handleResendEmailChangeCode = async () => {
    setIsSavingProfile(true);
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);

    const res = await sendEmailChangeCodeAction(
      trimmedTempEmail,
      isUsernameChanged ? trimmedTempUsername : undefined
    );
    setIsSavingProfile(false);

    if (res.error) {
      setEmailVerifyError(res.error);
    } else {
      setEmailVerifySuccess(`A new verification code was sent to ${email}.`);
    }
  };

  const handleVerifyEmailChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);

    setIsSavingProfile(true);
    const result = await verifyEmailChangeAction(
      emailVerificationCode,
      trimmedTempEmail,
      isUsernameChanged ? trimmedTempUsername : undefined
    );
    setIsSavingProfile(false);

    if (result.error) {
      setEmailVerifyError(result.error);
    } else {
      if (isUsernameChanged) {
        setUsername(trimmedTempUsername);
        setTempUsername(trimmedTempUsername);
      }
      setEmail(trimmedTempEmail);
      setTempEmail(trimmedTempEmail);
      setIsEditing(false);
      setEmailVerifySuccess(
        isUsernameChanged
          ? 'Username and email updated successfully!'
          : 'Email updated successfully!'
      );
      setTimeout(() => {
        setIsEmailVerifyModalOpen(false);
        setEmailVerificationCode('');
        setEmailVerifySuccess(null);
      }, 1500);
    }
  };

  const closeEmailVerifyModal = () => {
    if (isSavingProfile) return;
    setIsEmailVerifyModalOpen(false);
    setEmailVerificationCode('');
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);
  };

  const compressAvatarImage = (file: File, maxSize = 400, quality = 0.85): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = (event) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          let { width, height } = img;

          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable.'));
            return;
          }

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert('File size exceeds 5MB limit.');
      e.target.value = '';
      return;
    }

    const previousProfileUrl = profileUrl;

    try {
      const compressedBase64 = await compressAvatarImage(file, 400, 0.85);
      setProfileUrl(compressedBase64);

      const res = await updateAvatarAction(compressedBase64);
      if (res.error) {
        setProfileUrl(previousProfileUrl);
        alert(res.error);
      } else {
        alert('Profile picture updated successfully!');
      }
    } catch (err: any) {
      setProfileUrl(previousProfileUrl);
      alert(err.message || 'Failed to process image.');
    } finally {
      e.target.value = '';
    }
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

  const openPasswordModal = () => {
    setPasswordStep('email');
    setVerifyEmailInput('');
    setVerificationCode('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
    setPasswordSuccess(null);
    setIsPasswordModalOpen(true);
  };

  const closePasswordModal = () => {
    if (isSubmittingModal) return;
    setIsPasswordModalOpen(false);
    setPasswordStep('email');
    setVerifyEmailInput('');
    setVerificationCode('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  const handleSendCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (verifyEmailInput.trim().toLowerCase() !== email.trim().toLowerCase()) {
      setPasswordError('The email entered does not match your currently logged-in email.');
      return;
    }

    setIsSubmittingModal(true);
    const result = await sendPasswordVerificationCodeAction(verifyEmailInput);
    setIsSubmittingModal(false);

    if (result.error) {
      setPasswordError(result.error);
    } else {
      setPasswordSuccess('Verification code sent! Check your inbox.');
      setPasswordStep('verify');
    }
  };

  const handleVerifyCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    setIsSubmittingModal(true);
    const result = await verifyPasswordCodeAction(verificationCode);
    setIsSubmittingModal(false);

    if (result.error) {
      setPasswordError(result.error);
    } else {
      setPasswordSuccess('Identity verified. Enter your new password below.');
      setPasswordStep('reset');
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

    setIsSubmittingModal(true);
    const result = await changePasswordAction(verificationCode, newPassword);
    setIsSubmittingModal(false);

    if (result.error) {
      setPasswordError(result.error);
    } else {
      setPasswordSuccess('Password changed successfully!');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        closePasswordModal();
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
        <p className="text-xs sm:text-sm text-gray-500 mt-1">
          Manage your profile, password and preferences.
        </p>
      </div>

      <div className="w-full space-y-6">
        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm">
          <form onSubmit={handleSaveProfile}>
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6 pb-4 border-b border-gray-200/60">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-gray-800">Personal Information</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Update your username, email address, or both.
                </p>
              </div>
              {!isEditing ? (
                <button
                  type="button"
                  onClick={handleStartEditing}
                  className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-4 py-2 rounded-lg text-xs font-semibold shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5 self-start sm:self-auto"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                    />
                  </svg>
                  <span>Edit Profile</span>
                </button>
              ) : (
                <div className="flex space-x-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={handleCancelEditing}
                    disabled={isSavingProfile}
                    className="bg-gray-100 hover:bg-gray-200 text-gray-600 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!hasProfileChanges || !!usernameError || !!emailError || isSavingProfile}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors ${
                      !hasProfileChanges || usernameError || emailError || isSavingProfile
                        ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                        : 'bg-[#22c55e] hover:bg-green-600 text-white cursor-pointer'
                    }`}
                  >
                    {isSavingProfile
                      ? isEmailChanged
                        ? 'Sending Code...'
                        : 'Saving...'
                      : 'Save Changes'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center space-x-4 sm:space-x-6 mb-6 sm:mb-8">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#8ceb8c] text-green-900 flex items-center justify-center text-lg sm:text-xl font-bold shrink-0 shadow-inner overflow-hidden">
                {profileUrl ? (
                  <img src={profileUrl} alt="Profile" className="w-full h-full object-cover" />
                ) : username ? (
                  username.substring(0, 2).toUpperCase()
                ) : (
                  'U'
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
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Username (8-12 chars)
                  </label>
                  {isEditing && isUsernameChanged && !usernameError && (
                    <span className="text-[11px] font-semibold text-emerald-600">Modified</span>
                  )}
                </div>
                <input
                  type="text"
                  disabled={!isEditing || isSavingProfile}
                  value={isEditing ? tempUsername : username}
                  onChange={(e) => handleUsernameChange(e.target.value)}
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing
                      ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500'
                      : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`}
                />
                {usernameError && (
                  <p className="text-xs text-red-500 font-semibold mt-1">{usernameError}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Email Address
                  </label>
                  {isEditing && isEmailChanged && !emailError && (
                    <span className="text-[11px] font-semibold text-amber-600">
                      Requires verification
                    </span>
                  )}
                </div>
                <input
                  type="email"
                  disabled={!isEditing || isSavingProfile}
                  value={isEditing ? tempEmail : email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm transition-colors ${
                    isEditing
                      ? 'border-green-500 bg-white focus:outline-none focus:ring-2 focus:ring-green-500'
                      : 'border-gray-200 bg-gray-50/50 text-gray-600 cursor-not-allowed'
                  }`}
                />
                {emailError && (
                  <p className="text-xs text-red-500 font-semibold mt-1">{emailError}</p>
                )}
                {isEditing && isEmailChanged && !emailError && (
                  <p className="text-[11px] text-amber-600 font-medium mt-1">
                    A verification code will be sent to your current email ({email}) before saving.
                  </p>
                )}
              </div>
            </div>
          </form>
        </div>

        <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-4 sm:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-gray-800">Password Security</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Protect your account with a secure password.
            </p>
          </div>
          <button
            type="button"
            onClick={openPasswordModal}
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
            onClick={() => {
              window.location.href = '/';
            }}
            className="bg-[#ef4444] text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-red-600 transition-colors shadow-sm cursor-pointer self-start sm:self-auto"
          >
            Log out
          </button>
        </div>
      </div>

      {/* EMAIL CHANGE VERIFICATION MODAL */}
      {isEmailVerifyModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-md w-full p-6 space-y-5 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-800">Verify Email Change</h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Confirm ownership of your current email
                </p>
              </div>
              <button
                type="button"
                onClick={closeEmailVerifyModal}
                disabled={isSavingProfile}
                className="text-gray-400 hover:text-black font-semibold text-sm p-1 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            {emailVerifyError && (
              <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-2.5 rounded-xl text-xs font-semibold">
                {emailVerifyError}
              </div>
            )}
            {emailVerifySuccess && (
              <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-2.5 rounded-xl text-xs font-semibold">
                {emailVerifySuccess}
              </div>
            )}

            <form onSubmit={handleVerifyEmailChangeSubmit} className="space-y-4">
              <p className="text-xs text-gray-500 leading-relaxed">
                Enter the 6-digit verification code sent to your current email (
                <span className="font-semibold text-gray-700">{email}</span>) to approve updating it
                to <span className="font-semibold text-gray-700">{trimmedTempEmail}</span>.
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Verification Code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  disabled={isSavingProfile}
                  placeholder="000000"
                  value={emailVerificationCode}
                  onChange={(e) => {
                    setEmailVerificationCode(e.target.value.replace(/\D/g, ''));
                    if (emailVerifyError) setEmailVerifyError(null);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-center font-mono text-lg tracking-[0.4em] font-bold focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                  autoFocus
                />
              </div>

              <div className="flex justify-end text-xs pt-1">
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={handleResendEmailChangeCode}
                  className="text-[#1da055] hover:underline font-semibold cursor-pointer disabled:opacity-50"
                >
                  Resend code
                </button>
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={closeEmailVerifyModal}
                  disabled={isSavingProfile}
                  className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile || emailVerificationCode.length !== 6}
                  className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSavingProfile ? 'Verifying...' : 'Verify & Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PASSWORD CHANGE MODAL */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-md w-full p-6 space-y-5 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-800">Change Password</h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Step {passwordStep === 'email' ? '1' : passwordStep === 'verify' ? '2' : '3'} of 3
                </p>
              </div>
              <button
                type="button"
                onClick={closePasswordModal}
                disabled={isSubmittingModal}
                className="text-gray-400 hover:text-black font-semibold text-sm p-1 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                ✕
              </button>
            </div>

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

            {/* STEP 1: Confirm Logged-In Email */}
            {passwordStep === 'email' && (
              <form onSubmit={handleSendCodeSubmit} className="space-y-4">
                <p className="text-xs text-gray-500 leading-relaxed">
                  To protect your account, please enter your currently logged-in email address so we
                  can send you a verification code.
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700">Account Email Address</label>
                  <input
                    type="email"
                    required
                    disabled={isSubmittingModal}
                    placeholder="Enter your logged-in email"
                    value={verifyEmailInput}
                    onChange={(e) => {
                      setVerifyEmailInput(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                    autoFocus
                  />
                </div>

                <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={closePasswordModal}
                    disabled={isSubmittingModal}
                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal || !verifyEmailInput.trim()}
                    className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingModal ? 'Sending Code...' : 'Send Verification Code'}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: Enter Verification Code */}
            {passwordStep === 'verify' && (
              <form onSubmit={handleVerifyCodeSubmit} className="space-y-4">
                <p className="text-xs text-gray-500 leading-relaxed">
                  Enter the 6-digit verification code sent to{' '}
                  <span className="font-semibold text-gray-700">{verifyEmailInput}</span>.
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700">Verification Code</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    disabled={isSubmittingModal}
                    placeholder="000000"
                    value={verificationCode}
                    onChange={(e) => {
                      setVerificationCode(e.target.value.replace(/\D/g, ''));
                      if (passwordError) setPasswordError(null);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-center font-mono text-lg tracking-[0.4em] font-bold focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                    autoFocus
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => {
                      setPasswordStep('email');
                      setVerificationCode('');
                      setPasswordError(null);
                      setPasswordSuccess(null);
                    }}
                    className="text-gray-500 hover:text-black font-medium cursor-pointer"
                  >
                    ← Change email
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={handleSendCodeSubmit}
                    className="text-[#1da055] hover:underline font-semibold cursor-pointer"
                  >
                    Resend code
                  </button>
                </div>

                <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={closePasswordModal}
                    disabled={isSubmittingModal}
                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal || verificationCode.length !== 6}
                    className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingModal ? 'Verifying...' : 'Verify Code'}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 3: New Password Form */}
            {passwordStep === 'reset' && (
              <form onSubmit={handleChangePasswordSubmit} className="space-y-4">
                <p className="text-xs text-gray-500">
                  Use 8-64 characters with letters, numbers, and symbols only.
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700">New Password</label>
                  <input
                    type="password"
                    required
                    disabled={isSubmittingModal}
                    placeholder="Enter new password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                    autoFocus
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    disabled={isSubmittingModal}
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                  />
                </div>

                <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={closePasswordModal}
                    disabled={isSubmittingModal}
                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal || !newPassword || !confirmPassword}
                    className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingModal ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
}