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
  logoutAction,
} from './actions';

const OTP_EXPIRY_SECONDS = 60;
const OTP_RESEND_COOLDOWN_SECONDS = 30;

const formatCountdown = (totalSeconds: number) => {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export default function ProfileSettingsPage() {
  const [email, setEmail] = useState('Loading...');
  const [username, setUsername] = useState('Loading...');
  const [role, setRole] = useState('Staff');
  const [profileUrl, setProfileUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [tempEmail, setTempEmail] = useState('');
  const [tempUsername, setTempUsername] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Validation states
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  // Debounce & sequence refs to prevent async race conditions on keystrokes
  const usernameDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const usernameCheckSeqRef = useRef(0);
  const emailCheckSeqRef = useRef(0);

  // Custom feedback pop-up modal state (replaces browser alert pop-ups)
  const [feedbackModal, setFeedbackModal] = useState<{
    isOpen: boolean;
    type: 'success' | 'error';
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: 'success',
    title: '',
    message: '',
  });

  // Remove-photo confirmation modal state (replaces browser confirm pop-up)
  const [isRemovePhotoModalOpen, setIsRemovePhotoModalOpen] = useState(false);
  const [isRemovingPhoto, setIsRemovingPhoto] = useState(false);

  // Email change OTP verification modal states
  const [isEmailVerifyModalOpen, setIsEmailVerifyModalOpen] = useState(false);
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [emailVerifyError, setEmailVerifyError] = useState<string | null>(null);
  const [emailVerifySuccess, setEmailVerifySuccess] = useState<string | null>(null);
  const [emailCodeExpiresAt, setEmailCodeExpiresAt] = useState<number | null>(null);
  const [emailResendAvailableAt, setEmailResendAvailableAt] = useState<number | null>(null);
  const [emailExpirySeconds, setEmailExpirySeconds] = useState(0);
  const [emailResendSeconds, setEmailResendSeconds] = useState(0);

  // Multi-step password change modal states
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordStep, setPasswordStep] = useState<'email' | 'verify' | 'reset'>('email');
  const [verifyEmailInput, setVerifyEmailInput] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [passwordCodeExpiresAt, setPasswordCodeExpiresAt] = useState<number | null>(null);
  const [passwordResendAvailableAt, setPasswordResendAvailableAt] = useState<number | null>(null);
  const [passwordExpirySeconds, setPasswordExpirySeconds] = useState(0);
  const [passwordResendSeconds, setPasswordResendSeconds] = useState(0);

  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const startEmailOtpTimers = (
    expiresInSeconds = OTP_EXPIRY_SECONDS,
    cooldownSeconds = OTP_RESEND_COOLDOWN_SECONDS
  ) => {
    const now = Date.now();
    setEmailCodeExpiresAt(now + expiresInSeconds * 1000);
    setEmailResendAvailableAt(now + cooldownSeconds * 1000);
    setEmailExpirySeconds(expiresInSeconds);
    setEmailResendSeconds(cooldownSeconds);
  };

  const clearEmailOtpTimers = () => {
    setEmailCodeExpiresAt(null);
    setEmailResendAvailableAt(null);
    setEmailExpirySeconds(0);
    setEmailResendSeconds(0);
  };

  const startPasswordOtpTimers = (
    expiresInSeconds = OTP_EXPIRY_SECONDS,
    cooldownSeconds = OTP_RESEND_COOLDOWN_SECONDS
  ) => {
    const now = Date.now();
    setPasswordCodeExpiresAt(now + expiresInSeconds * 1000);
    setPasswordResendAvailableAt(now + cooldownSeconds * 1000);
    setPasswordExpirySeconds(expiresInSeconds);
    setPasswordResendSeconds(cooldownSeconds);
  };

  const clearPasswordOtpTimers = () => {
    setPasswordCodeExpiresAt(null);
    setPasswordResendAvailableAt(null);
    setPasswordExpirySeconds(0);
    setPasswordResendSeconds(0);
  };

  const openFeedbackModal = (
    type: 'success' | 'error',
    title: string,
    message: string
  ) => {
    setFeedbackModal({
      isOpen: true,
      type,
      title,
      message,
    });
  };

  const closeFeedbackModal = () => {
    setFeedbackModal((prev) => ({ ...prev, isOpen: false }));
  };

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
        setLoadError(null);
      } else if (result.error === 'Not authenticated') {
        window.location.href = '/';
        return;
      } else {
        setLoadError(result.error || 'Failed to load profile data.');
      }
      setIsLoading(false);
    }

    loadProfile();

    return () => {
      if (usernameDebounceRef.current) clearTimeout(usernameDebounceRef.current);
      if (emailDebounceRef.current) clearTimeout(emailDebounceRef.current);
    };
  }, []);

  // Tick Email Change OTP expiry (60s) and resend cooldown (30s) using target timestamps
  useEffect(() => {
    if (!isEmailVerifyModalOpen || (!emailCodeExpiresAt && !emailResendAvailableAt)) return;

    const updateTimers = () => {
      const now = Date.now();
      const nextExpiry = emailCodeExpiresAt
        ? Math.max(0, Math.ceil((emailCodeExpiresAt - now) / 1000))
        : 0;
      const nextResend = emailResendAvailableAt
        ? Math.max(0, Math.ceil((emailResendAvailableAt - now) / 1000))
        : 0;
      setEmailExpirySeconds(nextExpiry);
      setEmailResendSeconds(nextResend);
      return nextExpiry > 0 || nextResend > 0;
    };

    if (!updateTimers()) return;
    const interval = setInterval(() => {
      if (!updateTimers()) {
        clearInterval(interval);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [isEmailVerifyModalOpen, emailCodeExpiresAt, emailResendAvailableAt]);

  // Tick Password Change OTP expiry (60s) and resend cooldown (30s) using target timestamps
  useEffect(() => {
    if (!isPasswordModalOpen || (!passwordCodeExpiresAt && !passwordResendAvailableAt)) return;

    const updateTimers = () => {
      const now = Date.now();
      const nextExpiry = passwordCodeExpiresAt
        ? Math.max(0, Math.ceil((passwordCodeExpiresAt - now) / 1000))
        : 0;
      const nextResend = passwordResendAvailableAt
        ? Math.max(0, Math.ceil((passwordResendAvailableAt - now) / 1000))
        : 0;
      setPasswordExpirySeconds(nextExpiry);
      setPasswordResendSeconds(nextResend);
      return nextExpiry > 0 || nextResend > 0;
    };

    if (!updateTimers()) return;
    const interval = setInterval(() => {
      if (!updateTimers()) {
        clearInterval(interval);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [isPasswordModalOpen, passwordCodeExpiresAt, passwordResendAvailableAt]);

  // Allow closing custom feedback / confirmation modals with Escape
  useEffect(() => {
    if (!feedbackModal.isOpen && !isRemovePhotoModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (feedbackModal.isOpen) {
          closeFeedbackModal();
        } else if (isRemovePhotoModalOpen && !isRemovingPhoto) {
          setIsRemovePhotoModalOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [feedbackModal.isOpen, isRemovePhotoModalOpen, isRemovingPhoto]);

  // Track precisely what changed during edit mode
  const trimmedTempUsername = tempUsername.trim();
  const trimmedTempEmail = tempEmail.trim();
  const isUsernameChanged = trimmedTempUsername !== username;
  const isEmailChanged = trimmedTempEmail.toLowerCase() !== email.trim().toLowerCase();
  const hasProfileChanges = isUsernameChanged || isEmailChanged;

  const clearPendingValidationTimers = () => {
    if (usernameDebounceRef.current) {
      clearTimeout(usernameDebounceRef.current);
      usernameDebounceRef.current = null;
    }
    if (emailDebounceRef.current) {
      clearTimeout(emailDebounceRef.current);
      emailDebounceRef.current = null;
    }
    usernameCheckSeqRef.current += 1;
    emailCheckSeqRef.current += 1;
  };

  const handleStartEditing = () => {
    clearPendingValidationTimers();
    setTempEmail(email);
    setTempUsername(username);
    setUsernameError(null);
    setEmailError(null);
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    clearPendingValidationTimers();
    setIsEditing(false);
    setTempEmail(email);
    setTempUsername(username);
    setUsernameError(null);
    setEmailError(null);
  };

  // Validate username with debounce + sequence guard to avoid race conditions
  const handleUsernameChange = (val: string) => {
    setTempUsername(val);
    const trimmed = val.trim();

    if (usernameDebounceRef.current) {
      clearTimeout(usernameDebounceRef.current);
      usernameDebounceRef.current = null;
    }
    const seq = ++usernameCheckSeqRef.current;

    if (trimmed === username) {
      setUsernameError(null);
      return;
    }

    if (trimmed.length < 3 || trimmed.length > 20) {
      setUsernameError('Username must be 3-20 characters long.');
      return;
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
      setUsernameError(
        'Username can only contain letters, numbers, dots, underscores, and hyphens.'
      );
      return;
    }

    setUsernameError(null);

    if (trimmed.toLowerCase() === username.toLowerCase()) {
      return;
    }

    usernameDebounceRef.current = setTimeout(async () => {
      const res = await checkUsernameExistsAction(trimmed);
      if (seq === usernameCheckSeqRef.current) {
        setUsernameError(res.exists ? 'Username is already taken.' : null);
      }
    }, 300);
  };

  // Validate email with debounce + sequence guard to avoid race conditions
  const handleEmailChange = (val: string) => {
    setTempEmail(val);
    const trimmed = val.trim();

    if (emailDebounceRef.current) {
      clearTimeout(emailDebounceRef.current);
      emailDebounceRef.current = null;
    }
    const seq = ++emailCheckSeqRef.current;

    if (trimmed.toLowerCase() === email.trim().toLowerCase()) {
      setEmailError(null);
      return;
    }

    const emailRegex = /^[^\s@<>"*%\\]+@[^\s@<>"*%\\]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(trimmed)) {
      setEmailError('Please enter a valid email address (e.g., name@example.com).');
      return;
    }

    setEmailError(null);

    emailDebounceRef.current = setTimeout(async () => {
      const res = await checkEmailExistsAction(trimmed);
      if (seq === emailCheckSeqRef.current) {
        setEmailError(res.exists ? 'Email is already taken.' : null);
      }
    }, 300);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    if (usernameError || emailError) {
      openFeedbackModal(
        'error',
        'Validation Error',
        'Please fix the validation errors before saving.'
      );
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
        openFeedbackModal('error', 'Verification Failed', res.error);
        return;
      }

      setEmailVerificationCode('');
      startEmailOtpTimers(res.expiresInSeconds, res.cooldownSeconds);
      setEmailVerifySuccess(`Verification code sent to ${email}.`);
      setIsEmailVerifyModalOpen(true);
      return;
    }

    // 3. Username-only change: update immediately and show custom success pop-up
    setIsSavingProfile(true);
    const result = await updateUsernameAction(trimmedTempUsername);
    setIsSavingProfile(false);

    if (result.error) {
      openFeedbackModal('error', 'Update Failed', result.error);
    } else {
      setUsername(trimmedTempUsername);
      setTempUsername(trimmedTempUsername);
      setIsEditing(false);
      openFeedbackModal(
        'success',
        'Details Updated',
        `Your username has been successfully updated to ${trimmedTempUsername}.`
      );
    }
  };

  const handleResendEmailChangeCode = async () => {
    if (emailResendSeconds > 0 || isSavingProfile) return;

    setIsSavingProfile(true);
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);

    const res = await sendEmailChangeCodeAction(
      trimmedTempEmail,
      isUsernameChanged ? trimmedTempUsername : undefined
    );
    setIsSavingProfile(false);

    if (res.error) {
      if (res.retryAfterSeconds) {
        setEmailResendAvailableAt(Date.now() + res.retryAfterSeconds * 1000);
        setEmailResendSeconds(res.retryAfterSeconds);
      }
      setEmailVerifyError(res.error);
    } else {
      setEmailVerificationCode('');
      startEmailOtpTimers(res.expiresInSeconds, res.cooldownSeconds);
      setEmailVerifySuccess(`A new verification code was sent to ${email}.`);
    }
  };

  const handleVerifyEmailChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);

    if (emailExpirySeconds <= 0) {
      setEmailVerifyError('Verification code has expired. Please request a new one.');
      return;
    }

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
      setIsEmailVerifyModalOpen(false);
      setEmailVerificationCode('');
      setEmailVerifyError(null);
      setEmailVerifySuccess(null);
      clearEmailOtpTimers();

      openFeedbackModal(
        'success',
        'Details Updated',
        isUsernameChanged
          ? 'Your username and email address have been successfully updated.'
          : `Your email address has been successfully updated to ${trimmedTempEmail}.`
      );
    }
  };

  const closeEmailVerifyModal = () => {
    if (isSavingProfile) return;
    setIsEmailVerifyModalOpen(false);
    setEmailVerificationCode('');
    setEmailVerifyError(null);
    setEmailVerifySuccess(null);
    clearEmailOtpTimers();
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

    if (file.size > 4 * 1024 * 1024) {
      openFeedbackModal('error', 'File Too Large', 'File size exceeds the 4MB limit.');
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
        openFeedbackModal('error', 'Upload Failed', res.error);
      } else {
        openFeedbackModal(
          'success',
          'Profile Picture Updated',
          'Your profile picture has been successfully updated.'
        );
      }
    } catch (err: any) {
      setProfileUrl(previousProfileUrl);
      openFeedbackModal('error', 'Upload Failed', err.message || 'Failed to process image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRemovePhoto = async () => {
    if (isRemovingPhoto) return;

    setIsRemovingPhoto(true);
    const previousProfileUrl = profileUrl;
    setProfileUrl(null);

    const res = await removeAvatarAction();
    setIsRemovingPhoto(false);
    setIsRemovePhotoModalOpen(false);

    if (res.error) {
      setProfileUrl(previousProfileUrl);
      openFeedbackModal('error', 'Remove Failed', res.error);
    } else {
      openFeedbackModal(
        'success',
        'Profile Picture Removed',
        'Your profile picture has been successfully removed.'
      );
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
    clearPasswordOtpTimers();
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
    clearPasswordOtpTimers();
  };

  const requestPasswordVerificationCode = async (isResend = false) => {
    if (isSubmittingModal || passwordResendSeconds > 0) return;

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
      if (result.retryAfterSeconds) {
        setPasswordResendAvailableAt(Date.now() + result.retryAfterSeconds * 1000);
        setPasswordResendSeconds(result.retryAfterSeconds);
      }
      setPasswordError(result.error);
    } else if (isResend) {
      setVerificationCode('');
      startPasswordOtpTimers(result.expiresInSeconds, result.cooldownSeconds);
      setPasswordSuccess('A new verification code was sent! Check your inbox.');
    } else {
      startPasswordOtpTimers(result.expiresInSeconds, result.cooldownSeconds);
      setPasswordSuccess('Verification code sent! Check your inbox.');
      setPasswordStep('verify');
    }
  };

  const handleSendCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestPasswordVerificationCode(false);
  };

  const handleResendPasswordCode = async () => {
    await requestPasswordVerificationCode(true);
  };

  const handleVerifyCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (passwordExpirySeconds <= 0) {
      setPasswordError('Verification code has expired. Please request a new one.');
      return;
    }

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

    if (passwordExpirySeconds <= 0) {
      setPasswordError('Verification session expired. Please request a new code.');
      return;
    }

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
      setNewPassword('');
      setConfirmPassword('');
      closePasswordModal();
      openFeedbackModal(
        'success',
        'Password Updated',
        'Your account password has been successfully changed.'
      );
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await logoutAction();
    window.location.href = '/';
  };

  if (isLoading) {
    return (
      <main className="p-4 sm:p-8 flex-1 flex items-center justify-center">
        <p className="text-gray-500 font-medium">Loading profile data...</p>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="p-4 sm:p-8 flex-1 flex items-center justify-center">
        <p className="text-red-600 font-medium text-sm">{loadError}</p>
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
                  <img
                    src={profileUrl}
                    alt="Profile"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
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
                        onClick={() => setIsRemovePhotoModalOpen(true)}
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
                    Username (3-20 chars)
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
            disabled={isLoggingOut}
            onClick={handleLogout}
            className="bg-[#ef4444] text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-red-600 transition-colors shadow-sm cursor-pointer self-start sm:self-auto disabled:opacity-60"
          >
            {isLoggingOut ? 'Logging out...' : 'Log out'}
          </button>
        </div>
      </div>

      {/* CUSTOM SUCCESS / STATUS POP-UP MODAL */}
      {feedbackModal.isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-feedback-modal-title"
          onClick={closeFeedbackModal}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-sm w-full p-6 space-y-5 relative animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start space-x-3.5">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  feedbackModal.type === 'success'
                    ? 'bg-emerald-50 border-emerald-100 text-[#1da055]'
                    : 'bg-red-50 border-red-100 text-red-600'
                }`}
              >
                {feedbackModal.type === 'success' ? (
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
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
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                )}
              </div>
              <div className="space-y-1 flex-1">
                <h3
                  id="profile-feedback-modal-title"
                  className="text-base font-bold text-gray-900"
                >
                  {feedbackModal.title}
                </h3>
                <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
                  {feedbackModal.message}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={closeFeedbackModal}
                className={`px-5 py-2 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm cursor-pointer ${
                  feedbackModal.type === 'success'
                    ? 'bg-[#1da055] hover:bg-green-600'
                    : 'bg-gray-900 hover:bg-gray-800'
                }`}
                autoFocus
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REMOVE PROFILE PICTURE CONFIRMATION MODAL */}
      {isRemovePhotoModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-photo-modal-title"
          onClick={() => {
            if (!isRemovingPhoto) setIsRemovePhotoModalOpen(false);
          }}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-sm w-full p-6 space-y-5 relative animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start space-x-3.5">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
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
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </div>
              <div className="space-y-1">
                <h3 id="remove-photo-modal-title" className="text-base font-bold text-gray-900">
                  Remove profile picture?
                </h3>
                <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
                  Are you sure you want to remove your current profile picture?
                </p>
              </div>
            </div>

            <div className="flex justify-end space-x-2.5 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isRemovingPhoto}
                onClick={() => setIsRemovePhotoModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemovingPhoto}
                onClick={handleConfirmRemovePhoto}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isRemovingPhoto ? 'Removing...' : 'Yes, remove'}
              </button>
            </div>
          </div>
        </div>
      )}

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
            {emailVerifySuccess && emailExpirySeconds > 0 && (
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

              <div className="flex items-center justify-between text-xs pt-1">
                <span
                  className={`font-medium ${
                    emailExpirySeconds === 0
                      ? 'text-red-500 font-semibold'
                      : emailExpirySeconds <= 15
                      ? 'text-amber-600'
                      : 'text-gray-500'
                  }`}
                >
                  {emailExpirySeconds > 0
                    ? `Code expires in ${formatCountdown(emailExpirySeconds)}`
                    : 'Code expired'}
                </span>
                <button
                  type="button"
                  disabled={isSavingProfile || emailResendSeconds > 0}
                  onClick={handleResendEmailChangeCode}
                  className={`font-semibold transition-colors ${
                    isSavingProfile || emailResendSeconds > 0
                      ? 'text-gray-400 cursor-not-allowed'
                      : 'text-[#1da055] hover:underline cursor-pointer'
                  }`}
                >
                  {emailResendSeconds > 0
                    ? `Resend code (${emailResendSeconds}s)`
                    : 'Resend code'}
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
                  disabled={
                    isSavingProfile ||
                    emailVerificationCode.length !== 6 ||
                    emailExpirySeconds <= 0
                  }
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
            {passwordSuccess && (passwordStep === 'email' || passwordExpirySeconds > 0) && (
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
                    disabled={
                      isSubmittingModal ||
                      !verifyEmailInput.trim() ||
                      passwordResendSeconds > 0
                    }
                    className="bg-[#1da055] text-white px-5 py-2 rounded-xl text-xs font-semibold hover:bg-green-600 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingModal
                      ? 'Sending Code...'
                      : passwordResendSeconds > 0
                      ? `Send Verification Code (${passwordResendSeconds}s)`
                      : 'Send Verification Code'}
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
                  <span
                    className={`font-medium ${
                      passwordExpirySeconds === 0
                        ? 'text-red-500 font-semibold'
                        : passwordExpirySeconds <= 15
                        ? 'text-amber-600'
                        : 'text-gray-500'
                    }`}
                  >
                    {passwordExpirySeconds > 0
                      ? `Code expires in ${formatCountdown(passwordExpirySeconds)}`
                      : 'Code expired'}
                  </span>
                  <button
                    type="button"
                    disabled={isSubmittingModal || passwordResendSeconds > 0}
                    onClick={handleResendPasswordCode}
                    className={`font-semibold transition-colors ${
                      isSubmittingModal || passwordResendSeconds > 0
                        ? 'text-gray-400 cursor-not-allowed'
                        : 'text-[#1da055] hover:underline cursor-pointer'
                    }`}
                  >
                    {passwordResendSeconds > 0
                      ? `Resend code (${passwordResendSeconds}s)`
                      : 'Resend code'}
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
                    disabled={
                      isSubmittingModal ||
                      verificationCode.length !== 6 ||
                      passwordExpirySeconds <= 0
                    }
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
                <div className="flex items-center justify-between gap-2 text-xs">
                  <p className="text-gray-500">
                    Use 8-64 characters with letters, numbers, and symbols only.
                  </p>
                  <span
                    className={`shrink-0 font-medium ${
                      passwordExpirySeconds === 0
                        ? 'text-red-500 font-semibold'
                        : passwordExpirySeconds <= 15
                        ? 'text-amber-600'
                        : 'text-gray-500'
                    }`}
                  >
                    {passwordExpirySeconds > 0
                      ? formatCountdown(passwordExpirySeconds)
                      : 'Expired'}
                  </span>
                </div>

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
                    disabled={
                      isSubmittingModal ||
                      !newPassword ||
                      !confirmPassword ||
                      passwordExpirySeconds <= 0
                    }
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