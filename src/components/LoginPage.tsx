import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RotateCcw,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { useState } from 'react';
import type { AdminAuthStatus } from '../hooks/useWorkspace';
import { APP_NAME } from '../lib/constants';
import { auth, googleProvider } from '../lib/firebase';
import type { ThemePreference } from '../types/skyvault';
import { SilverBrandLogo } from './SilverBrandLogo';
import { ThemeSelector } from './ThemeSelector';

interface LoginPageProps {
  publicDemoMode: boolean;
  themePreference: ThemePreference;
  adminAuthStatus: AdminAuthStatus;
  onSelectTheme: (theme: ThemePreference) => void;
  onLogin: (payload: { email: string; password: string }) => Promise<unknown>;
  onRegister: (payload: {
    full_name: string;
    email: string;
    password: string;
  }) => Promise<unknown>;
  onFirebaseGoogleLogin: (payload: {
    user_id: string;
    email: string;
    full_name?: string;
    email_verified: boolean;
  }) => Promise<unknown>;
  onAdminSetup: (payload: {
    identifier: string;
    password: string;
    recovery_email?: string;
  }) => Promise<unknown>;
  onAdminLogin: (payload: { identifier: string; password: string }) => Promise<unknown>;
  onRequestUserForgotPassword: (
    email: string,
  ) => Promise<{ accepted: boolean; email_configured: boolean; message: string }>;
  onConfirmUserResetPassword: (payload: {
    email: string;
    reset_code: string;
    new_password: string;
  }) => Promise<{ reset: boolean }>;
  onRequestAdminForgotPassword: (email: string) => Promise<{
    accepted: boolean;
    email_configured: boolean;
    env_override: boolean;
    message: string;
  }>;
  onConfirmAdminResetPassword: (payload: {
    email: string;
    reset_code: string;
    new_password: string;
  }) => Promise<{ reset: boolean; env_override: boolean }>;
  onAuthenticated: (email: string) => void;
  onAdminAuthenticated: () => void;
  onReplaySplash: () => void;
}

type AuthTab = 'signin' | 'signup' | 'admin';
type RecoveryStep = 'none' | 'request' | 'confirm';

export function LoginPage({
  publicDemoMode,
  themePreference,
  adminAuthStatus,
  onSelectTheme,
  onLogin,
  onRegister,
  onFirebaseGoogleLogin,
  onAdminSetup,
  onAdminLogin,
  onRequestUserForgotPassword,
  onConfirmUserResetPassword,
  onRequestAdminForgotPassword,
  onConfirmAdminResetPassword,
  onAuthenticated,
  onAdminAuthenticated,
  onReplaySplash,
}: LoginPageProps) {
  const [authTab, setAuthTab] = useState<AuthTab>('signin');
  const [userRecoveryStep, setUserRecoveryStep] = useState<RecoveryStep>('none');
  const [adminRecoveryStep, setAdminRecoveryStep] = useState<RecoveryStep>('none');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('adaeze.okonkwo@example.com');
  const [password, setPassword] = useState('skyvault-demo');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminRecoveryInput, setAdminRecoveryInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [errorText, setErrorText] = useState<string | null>(null);
  const [successText, setSuccessText] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const isAdminClaimed = adminAuthStatus.claimed;

  function clearRecoveryFields() {
    setResetCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowNewPassword(false);
  }

  function switchTab(next: AuthTab) {
    setAuthTab(next);
    setUserRecoveryStep('none');
    setAdminRecoveryStep('none');
    setErrorText(null);
    setSuccessText(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowAdminPassword(false);
    clearRecoveryFields();

    if (next === 'signup' && email === 'adaeze.okonkwo@example.com') {
      setEmail('');
      setPassword('');
      setConfirmPassword('');
    }
    if (next === 'admin') {
      setAdminPassword('');
      setAdminConfirmPassword('');
      setRecoveryEmail('');
    }
  }

  function fillDemoCredentials() {
    setAuthTab('signin');
    setUserRecoveryStep('none');
    setErrorText(null);
    setSuccessText(null);
    setEmail('adaeze.okonkwo@example.com');
    setPassword('skyvault-demo');
  }

  function validatePasswordStrength(value: string): string | null {
    if (value.length < 8 || value.length > 128 || !/[a-zA-Z]/.test(value) || !/\d/.test(value)) {
      return 'Password must be 8–128 characters and include at least one letter and one number.';
    }
    return null;
  }

  async function handleGoogleSignIn() {
    setErrorText(null);
    setSuccessText(null);
    setGoogleBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const userEmail = cred.user.email;
      if (!userEmail) {
        throw new Error('Google account did not provide an email address.');
      }
      await onFirebaseGoogleLogin({
        user_id: cred.user.uid,
        email: userEmail,
        full_name: cred.user.displayName ?? undefined,
        email_verified: cred.user.emailVerified,
      });
      onAuthenticated(userEmail);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Unable to sign in with Google Firebase Auth.',
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorText(null);
    setSuccessText(null);

    /* ==================== ADMIN TAB ==================== */
    if (authTab === 'admin') {
      if (adminRecoveryStep === 'request') {
        const trimmedRecovery = recoveryEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedRecovery)) {
          setErrorText('Enter a valid administrator recovery email address.');
          return;
        }
        setSubmitting(true);
        try {
          const res = await onRequestAdminForgotPassword(trimmedRecovery);
          setSuccessText(res.message);
          if (res.email_configured) {
            setAdminRecoveryStep('confirm');
          }
        } catch (err) {
          setErrorText(
            err instanceof Error ? err.message : 'Unable to send administrator recovery request',
          );
        } finally {
          setSubmitting(false);
        }
        return;
      }

      if (adminRecoveryStep === 'confirm') {
        const trimmedRecovery = recoveryEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedRecovery)) {
          setErrorText('Enter the administrator recovery email address.');
          return;
        }
        if (!resetCode.trim()) {
          setErrorText('Enter the reset code sent to the administrator email.');
          return;
        }
        const pwErr = validatePasswordStrength(newPassword);
        if (pwErr) {
          setErrorText(pwErr);
          return;
        }
        if (newPassword !== confirmNewPassword) {
          setErrorText('Passwords do not match.');
          return;
        }

        setSubmitting(true);
        try {
          await onConfirmAdminResetPassword({
            email: trimmedRecovery,
            reset_code: resetCode.trim(),
            new_password: newPassword,
          });
          clearRecoveryFields();
          setAdminRecoveryStep('none');
          setSuccessText('Administrator password updated. Sign in with your administrator credentials.');
        } catch (err) {
          setErrorText(err instanceof Error ? err.message : 'Invalid or expired reset code');
        } finally {
          setSubmitting(false);
        }
        return;
      }

      const trimmedId = adminIdentifier.trim().toLowerCase();
      if (trimmedId.length < 3) {
        setErrorText('Enter an administrator email or username (at least 3 characters).');
        return;
      }

      if (!isAdminClaimed) {
        const pwErr = validatePasswordStrength(adminPassword);
        if (pwErr) {
          setErrorText(pwErr);
          return;
        }
        if (adminPassword !== adminConfirmPassword) {
          setErrorText('Administrator passwords do not match.');
          return;
        }
        setSubmitting(true);
        try {
          await onAdminSetup({
            identifier: trimmedId,
            password: adminPassword,
            recovery_email: adminRecoveryInput.trim() || undefined,
          });
          setAdminPassword('');
          setAdminConfirmPassword('');
          onAdminAuthenticated();
        } catch (err) {
          setErrorText(
            err instanceof Error ? err.message : 'Unable to complete First-Admin Setup',
          );
        } finally {
          setSubmitting(false);
        }
        return;
      }

      if (!adminPassword) {
        setErrorText('Enter your administrator password.');
        return;
      }
      setSubmitting(true);
      try {
        await onAdminLogin({ identifier: trimmedId, password: adminPassword });
        setAdminPassword('');
        onAdminAuthenticated();
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Invalid administrator credentials');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    /* ==================== USER FORGOT / RESET FLOWS ==================== */
    if (authTab === 'signin' && userRecoveryStep === 'request') {
      const trimmedRecovery = recoveryEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedRecovery)) {
        setErrorText('Enter a valid email address.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await onRequestUserForgotPassword(trimmedRecovery);
        setSuccessText(res.message);
        if (res.email_configured) {
          setUserRecoveryStep('confirm');
        }
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Unable to send reset request');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (authTab === 'signin' && userRecoveryStep === 'confirm') {
      const trimmedRecovery = recoveryEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedRecovery)) {
        setErrorText('Enter your account email address.');
        return;
      }
      if (!resetCode.trim()) {
        setErrorText('Enter the reset code from your email.');
        return;
      }
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) {
        setErrorText(pwErr);
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setErrorText('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await onConfirmUserResetPassword({
          email: trimmedRecovery,
          reset_code: resetCode.trim(),
          new_password: newPassword,
        });
        setEmail(trimmedRecovery);
        setPassword('');
        clearRecoveryFields();
        setUserRecoveryStep('none');
        setSuccessText('Password reset successfully. Sign in with your new password.');
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Invalid or expired reset code');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    /* ==================== STANDARD USER SIGN IN / SIGN UP ==================== */
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorText('Enter a valid email address.');
      return;
    }

    if (authTab === 'signup') {
      const trimmedName = fullName.trim().replace(/\s+/g, ' ');
      if (trimmedName.length < 2 || trimmedName.length > 80) {
        setErrorText('Enter your full name (2 to 80 characters).');
        return;
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        setErrorText(pwErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorText('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        await onRegister({
          full_name: trimmedName,
          email: trimmedEmail,
          password,
        });
        onAuthenticated(trimmedEmail);
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Unable to create account');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password || password.length < 6) {
      setErrorText('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await onLogin({ email: trimmedEmail, password });
      onAuthenticated(trimmedEmail);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  const headerTitle =
    authTab === 'admin'
      ? adminRecoveryStep !== 'none'
        ? 'Admin Password Recovery'
        : isAdminClaimed
          ? 'Administrator Sign In'
          : 'First-Admin Setup'
      : authTab === 'signup'
        ? `Create your ${APP_NAME} account`
        : userRecoveryStep !== 'none'
          ? 'Reset Your Password'
          : `Sign in to ${APP_NAME}`;

  const headerSubtitle =
    authTab === 'admin'
      ? adminRecoveryStep === 'none'
        ? isAdminClaimed
          ? 'Restricted to Sky Vault administrators. Sign in with your admin email or username and password.'
          : 'Create the initial Sky Vault administrator account. Passwords are scrypt-hashed and isolated from ordinary user sessions.'
        : adminRecoveryStep === 'request'
          ? 'Enter your authorized administrator recovery email to request a single-use reset code.'
          : 'Enter the reset code dispatched to your administrator email and choose a new password.'
      : authTab === 'signup'
        ? 'Starts on Free · Connect up to 5 cloud drives immediately'
        : userRecoveryStep === 'request'
          ? 'Enter the email address for your Sky Vault account to request a password reset.'
          : userRecoveryStep === 'confirm'
            ? 'Enter the reset code from your email and choose a new password.'
            : publicDemoMode
              ? 'Browse the public read-only demo. Changes are disabled and are not saved.'
              : 'Sign in with Google, your account, or the starter sandbox user.';

  return (
    <div
      className="min-h-screen w-full bg-[var(--sv-bg)] text-[var(--sv-text)] flex flex-col justify-between p-4 sm:p-6"
      style={{ backgroundImage: 'var(--sv-ambient-glow)' }}
    >
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onReplaySplash}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--sv-text-secondary)] hover:text-[var(--sv-heading)] hover:bg-[var(--sv-surface)] border border-transparent hover:border-[var(--sv-border)] transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Replay Splash</span>
        </button>

        <ThemeSelector value={themePreference} onChange={onSelectTheme} />
      </header>

      <main className="max-w-md w-full mx-auto my-8 space-y-6">
        <div className="flex flex-col items-center text-center">
          <SilverBrandLogo size="lg" />
        </div>

        <section className="sv-card rounded-2xl p-6 sm:p-7 space-y-5">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className={`grid ${publicDemoMode ? 'grid-cols-1' : 'grid-cols-3'} p-1 rounded-lg bg-[var(--sv-input-bg)] border border-[var(--sv-border)]`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signin'}
              onClick={() => switchTab('signin')}
              className={`px-2 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                authTab === 'signin'
                  ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-text)] font-semibold'
                  : 'text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
              }`}
            >
              Sign In
            </button>
            {!publicDemoMode && (
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'signup'}
                onClick={() => switchTab('signup')}
                className={`px-2 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  authTab === 'signup'
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
                }`}
              >
                Create Account
              </button>
            )}
            {!publicDemoMode && (
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'admin'}
                onClick={() => switchTab('admin')}
                className={`px-2 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                  authTab === 'admin'
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Admin</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-bold font-display text-[var(--sv-heading)]">
              {headerTitle}
            </h1>
            <p className="text-xs text-[var(--sv-text-secondary)]">{headerSubtitle}</p>
          </div>

          {errorText && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--sv-error)]/30 bg-[var(--sv-error-bg)] px-3 py-2 text-xs text-[var(--sv-error)]"
            >
              {errorText}
            </div>
          )}

          {successText && (
            <div
              role="status"
              className="rounded-lg border border-[var(--sv-success)]/30 bg-[var(--sv-success-bg)] px-3 py-2 text-xs text-[var(--sv-success)] flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successText}</span>
            </div>
          )}

          {publicDemoMode && authTab === 'signin' && (
            <div
              role="note"
              className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] px-3 py-2 text-xs text-[var(--sv-text-secondary)]"
            >
              Public demo access is read-only. Sign in with the prefilled sandbox account; no changes or uploads are saved.
            </div>
          )}

          {!publicDemoMode && authTab !== 'admin' && userRecoveryStep === 'none' && (
            <div className="space-y-3">
              <button
                type="button"
                disabled={googleBusy || submitting}
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2.5 px-4 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-input-bg)] text-xs font-semibold text-[var(--sv-heading)] transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>{googleBusy ? 'Connecting Firebase...' : 'Continue with Google (Firebase)'}</span>
              </button>

              <div className="relative flex items-center justify-center text-[11px] text-[var(--sv-text-secondary)]">
                <span className="h-px bg-[var(--sv-border)] flex-1" />
                <span className="px-2 uppercase tracking-wider">or email & password</span>
                <span className="h-px bg-[var(--sv-border)] flex-1" />
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* ==================== ADMIN TAB FORMS ==================== */}
            {authTab === 'admin' ? (
              adminRecoveryStep === 'none' ? (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-identifier"
                      className="block text-xs font-medium text-[var(--sv-text)]"
                    >
                      Admin Email or Username
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="admin-identifier"
                        type="text"
                        autoComplete="username"
                        value={adminIdentifier}
                        onChange={(e) => setAdminIdentifier(e.target.value)}
                        placeholder={isAdminClaimed ? 'admin@example.com or username' : 'Choose admin email or username'}
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="admin-password"
                        className="block text-xs font-medium text-[var(--sv-text)]"
                      >
                        Administrator Password
                      </label>
                      {isAdminClaimed && (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorText(null);
                            setSuccessText(null);
                            setRecoveryEmail('');
                            clearRecoveryFields();
                            setAdminRecoveryStep('request');
                          }}
                          className="text-xs font-medium text-[var(--sv-accent-link)] hover:underline whitespace-nowrap"
                        >
                          Forgot Admin Password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <KeyRound
                        className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="admin-password"
                        type={showAdminPassword ? 'text' : 'password'}
                        autoComplete={isAdminClaimed ? 'current-password' : 'new-password'}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder={
                          isAdminClaimed
                            ? 'Enter administrator password'
                            : 'Minimum 8 chars (letter + number)'
                        }
                        className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        aria-label={showAdminPassword ? 'Hide admin password' : 'Show admin password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]"
                      >
                        {showAdminPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {!isAdminClaimed && (
                    <>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="admin-confirm-password"
                          className="block text-xs font-medium text-[var(--sv-text)]"
                        >
                          Confirm Administrator Password
                        </label>
                        <input
                          id="admin-confirm-password"
                          type={showAdminPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={adminConfirmPassword}
                          onChange={(e) => setAdminConfirmPassword(e.target.value)}
                          placeholder="Re-enter administrator password"
                          className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="admin-setup-recovery-email"
                          className="block text-xs font-medium text-[var(--sv-text)]"
                        >
                          Recovery Email (optional if using email above)
                        </label>
                        <input
                          id="admin-setup-recovery-email"
                          type="email"
                          value={adminRecoveryInput}
                          onChange={(e) => setAdminRecoveryInput(e.target.value)}
                          placeholder="security-admin@yourdomain.com"
                          className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="sv-primary-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {submitting
                        ? 'Processing...'
                        : isAdminClaimed
                          ? 'Sign In to Admin Console'
                          : 'Create First Administrator & Unlock'}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-recovery-email"
                      className="block text-xs font-medium text-[var(--sv-text)]"
                    >
                      Administrator Recovery Email
                    </label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="admin-recovery-email"
                        type="email"
                        autoComplete="email"
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="admin@example.com"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                    </div>
                  </div>

                  {adminRecoveryStep === 'confirm' && (
                    <>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="admin-reset-code"
                          className="block text-xs font-medium text-[var(--sv-text)]"
                        >
                          Admin Reset Code
                        </label>
                        <input
                          id="admin-reset-code"
                          type="text"
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value)}
                          placeholder="Enter single-use code"
                          className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm font-mono uppercase text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="admin-new-password"
                          className="block text-xs font-medium text-[var(--sv-text)]"
                        >
                          New Administrator Password
                        </label>
                        <div className="relative">
                          <Lock
                            className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                          <input
                            id="admin-new-password"
                            type={showNewPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 8 chars (letter + number)"
                            className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((v) => !v)}
                            aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]"
                          >
                            {showNewPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="admin-confirm-new-password"
                          className="block text-xs font-medium text-[var(--sv-text)]"
                        >
                          Confirm New Admin Password
                        </label>
                        <input
                          id="admin-confirm-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter new admin password"
                          className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="sv-primary-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {submitting
                        ? 'Processing...'
                        : adminRecoveryStep === 'request'
                          ? 'Send Admin Reset Code'
                          : 'Reset Admin Password'}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorText(null);
                        setSuccessText(null);
                        setAdminRecoveryStep('none');
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[var(--sv-text-secondary)] hover:text-[var(--sv-heading)]"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to Admin Login</span>
                    </button>
                    {adminRecoveryStep === 'request' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorText(null);
                          setAdminRecoveryStep('confirm');
                        }}
                        className="font-medium text-[var(--sv-accent-link)] hover:underline"
                      >
                        Already have a reset code?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorText(null);
                          setAdminRecoveryStep('request');
                        }}
                        className="font-medium text-[var(--sv-accent-link)] hover:underline"
                      >
                        Request new code
                      </button>
                    )}
                  </div>
                </>
              )
            ) : authTab === 'signin' && userRecoveryStep !== 'none' ? (
              /* ==================== USER FORGOT PASSWORD FORMS ==================== */
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="user-recovery-email"
                    className="block text-xs font-medium text-[var(--sv-text)]"
                  >
                    Account Email Address
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="user-recovery-email"
                      type="email"
                      autoComplete="email"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                    />
                  </div>
                </div>

                {userRecoveryStep === 'confirm' && (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-reset-code"
                        className="block text-xs font-medium text-[var(--sv-text)]"
                      >
                        Reset Verification Code
                      </label>
                      <input
                        id="user-reset-code"
                        type="text"
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="Enter code from email"
                        className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm font-mono uppercase text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-new-password"
                        className="block text-xs font-medium text-[var(--sv-text)]"
                      >
                        New Password
                      </label>
                      <div className="relative">
                        <Lock
                          className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          id="user-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimum 8 chars (letter + number)"
                          className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]"
                        >
                          {showNewPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-confirm-new-password"
                        className="block text-xs font-medium text-[var(--sv-text)]"
                      >
                        Confirm New Password
                      </label>
                      <input
                        id="user-confirm-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className="w-full px-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="sv-primary-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
                >
                  <span>
                    {submitting
                      ? 'Processing...'
                      : userRecoveryStep === 'request'
                        ? 'Send Reset Instructions'
                        : 'Update Password'}
                  </span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorText(null);
                      setSuccessText(null);
                      clearRecoveryFields();
                      setUserRecoveryStep('none');
                    }}
                    className="inline-flex items-center gap-1 font-medium text-[var(--sv-text-secondary)] hover:text-[var(--sv-heading)]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Back to Sign In</span>
                  </button>
                  {userRecoveryStep === 'request' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorText(null);
                        setUserRecoveryStep('confirm');
                      }}
                      className="font-medium text-[var(--sv-accent-link)] hover:underline"
                    >
                      Already have a reset code?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorText(null);
                        setUserRecoveryStep('request');
                      }}
                      className="font-medium text-[var(--sv-accent-link)] hover:underline"
                    >
                      Request new code
                    </button>
                  )}
                </div>
              </>
            ) : (
              /* ==================== STANDARD SIGN IN / SIGN UP ==================== */
              <>
                {authTab === 'signup' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-full-name"
                      className="block text-xs font-medium text-[var(--sv-text)]"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-full-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Chinedu Okafor"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-[var(--sv-text)]"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-[var(--sv-text)]"
                    >
                      Password
                    </label>
                    <div className="flex items-center gap-3">
                      {authTab === 'signin' && publicDemoMode && (
                        <button
                          type="button"
                          onClick={fillDemoCredentials}
                          className="text-xs font-medium text-[var(--sv-accent-link)] hover:underline whitespace-nowrap"
                        >
                          Fill Demo Account
                        </button>
                      )}
                      {authTab === 'signin' && !publicDemoMode && (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorText(null);
                            setSuccessText(null);
                            setRecoveryEmail(
                              email === 'adaeze.okonkwo@example.com' ? '' : email,
                            );
                            clearRecoveryFields();
                            setUserRecoveryStep('request');
                          }}
                          className="text-xs font-medium text-[var(--sv-accent-link)] hover:underline whitespace-nowrap"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        authTab === 'signup' ? 'Minimum 8 characters' : 'Enter your password'
                      }
                      className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {authTab === 'signup' && (
                    <p className="text-[11px] text-[var(--sv-text-secondary)]">
                      Use at least 8 characters with both letters and numbers.
                    </p>
                  )}
                </div>

                {authTab === 'signup' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-confirm-password"
                      className="block text-xs font-medium text-[var(--sv-text)]"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="sv-primary-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
                >
                  {authTab === 'signup' ? (
                    <>
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>{submitting ? 'Creating account...' : 'Create Account'}</span>
                    </>
                  ) : (
                    <>
                      <span>{submitting ? 'Signing in...' : 'Sign In to Vault'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </>
            )}
          </form>

          <div className="pt-3 border-t border-[var(--sv-border)] space-y-2.5">
            <div className="text-center text-xs text-[var(--sv-text-secondary)]">
              {publicDemoMode ? (
                <span>Public demo · Dummy data only · Read-only</span>
              ) : authTab === 'admin' ? (
                <>
                  Not an administrator?{' '}
                  <button
                    type="button"
                    onClick={() => switchTab('signin')}
                    className="font-semibold text-[var(--sv-accent-link)] hover:underline"
                  >
                    Return to User Sign In
                  </button>
                </>
              ) : authTab === 'signin' ? (
                <>
                  New to {APP_NAME}?{' '}
                  <button
                    type="button"
                    onClick={() => switchTab('signup')}
                    className="font-semibold text-[var(--sv-accent-link)] hover:underline"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchTab('signin')}
                    className="font-semibold text-[var(--sv-accent-link)] hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-[var(--sv-text-secondary)]">
              <ShieldCheck
                className="w-4 h-4 text-[var(--sv-accent-link)] shrink-0"
                aria-hidden="true"
              />
              <span>
                Passwords are scrypt-salted & hashed server-side. Google Drive, Dropbox, OneDrive & Box operate cleanly on Firebase-backed Sky Vault storage.
              </span>
            </div>
          </div>
        </section>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[var(--sv-text-secondary)]">
        {APP_NAME} · Unified Cloud Storage, Lossless Backup & Recovery
      </footer>
    </div>
  );
}
