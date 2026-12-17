"use client";

import { LockKeyhole, AlertCircle, User, Users, GraduationCap, ShieldCheck, ArrowRight, School, Sparkles, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { getProviders, signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

const oauthErrorMessage = 'Google sign-in could not be verified or matched to one unique school staff or parent account. If this email is on more than one portal record, the school office can merge them. Meanwhile use “Email me a sign-in code” on the Parent tab, or your password.';

export default function LoginForm({ hasOAuthError = false }: { hasOAuthError?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState(hasOAuthError ? oauthErrorMessage : '');
  const [loading, setLoading] = useState(false);
  const [roleType, setRoleType] = useState('STAFF');
  const [showPassword, setShowPassword] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [parentCodeMode, setParentCodeMode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [codeSending, setCodeSending] = useState(false);
  const [codeNotice, setCodeNotice] = useState('');

  useEffect(() => {
    let active = true;
    getProviders().then(providers => {
      if (active) setGoogleEnabled(!!providers?.google);
    }).catch(() => { if (active) setGoogleEnabled(false); });

    return () => { active = false; };
  }, []);

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await signIn('google', { redirectTo: '/dashboard' });
    } catch {
      setGoogleLoading(false);
      setError('Google sign-in could not be started. Please use your school email and password or contact the school administrator.');
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const formData = new FormData(e.currentTarget);
    const username = formData.get('username') as string;
    const password = formData.get('password') as string;

    if (roleType === 'PARENT' && parentCodeMode) {
      const email = username.trim();
      if (!codeSent) {
        setCodeSending(true); setError(''); setCodeNotice('');
        try {
          const response = await fetch('/api/parent-signin-code', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email })
          });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.error || 'Could not request a sign-in code right now.');
          setCodeSent(true);
          setCodeNotice(result.message || 'If that email is registered to a parent account, a six-digit sign-in code is on its way.');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Could not request a sign-in code right now.');
        } finally {
          setCodeSending(false);
          // Requesting a code is not authenticating: release the submit button
          // so the parent can enter the code and sign in. Without this the
          // button stays stuck on "Authenticating…" after the code is sent.
          setLoading(false);
        }
        return;
      }
      const code = (formData.get('code') as string | null)?.trim() || '';
      if (!code) {
        setLoading(false);
        setError('Enter the six-digit code from your email, then sign in.');
        return;
      }
      setLoading(true); setError('');
      try {
        const res = await signIn('parent-code', { email, code, redirect: false });
        if (res?.error) {
          setError('That code is invalid, expired or already used. Request a new code if needed.');
          setLoading(false);
        } else {
          router.push('/dashboard');
          router.refresh();
        }
      } catch {
        setError('An error occurred. Please try again.');
        setLoading(false);
      }
      return;
    }

    try {
      const res = await signIn('credentials', {
        username,
        password,
        roleType,
        redirect: false,
      });

      if (res?.error) {
        setError(`Invalid ${roleType === 'STUDENT' ? 'Student ID' : 'Email'} or password`);
        setLoading(false);
      } else {
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      setError('An error occurred. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#eaf4fa] flex flex-col md:flex-row overflow-x-hidden font-sans selection:bg-blue-500 selection:text-white">
      
      {/* LEFT SIDE: Brand Presentation (Hidden on Mobile) */}
      <div className="hidden md:flex flex-1 bg-gradient-to-br from-[#0A192F] to-[#002277] text-white p-12 flex-col justify-between relative overflow-hidden shadow-[10px_0_30px_rgba(0,0,0,0.2)] z-20">
        
        {/* Animated Orbs */}
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-500 rounded-full blur-[120px] opacity-20 animate-pulse"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-[#FFD700] rounded-full blur-[120px] opacity-10"></div>
        
        {/* Header Branding */}
        <div className="relative z-10 flex flex-col items-center gap-3 text-center">
          <div className="w-24 h-24 lg:w-28 lg:h-28 flex items-center justify-center shrink-0 rounded-2xl bg-white p-1.5 shadow-lg">
             <Image src="/logo.jpg" alt="Ditmur Logo" width={112} height={112} className="w-full h-full object-contain" />
          </div>
          <div>
            <h1 className="text-3xl font-black tracking-tight uppercase font-serif drop-shadow-md">Ditmur Academy</h1>
            <p className="text-[#FFD700] font-bold text-xs tracking-[0.2em] uppercase mt-0.5 opacity-90">Cloud Management</p>
          </div>
        </div>

        {/* Hero Text */}
        <div className="relative z-10 max-w-xl my-auto pt-6 lg:pt-8">
          <h2 className="text-5xl lg:text-6xl font-black leading-[1.1] mb-6 tracking-tight">Cultivating <br/><span className="text-[#FFD700]">Excellence</span> <br/>and Discipline.</h2>
          <p className="text-blue-50 text-base lg:text-lg leading-relaxed mb-8 max-w-md font-medium">Access the next-generation school management system. Stay connected with real-time academic records, live CBT assessments, and learning tools.</p>
          
          <div className="flex flex-wrap gap-3 lg:gap-4">
            <div className="flex items-center gap-2 bg-white/15 px-4 lg:px-5 py-2.5 rounded-xl backdrop-blur-md border border-white/20 shadow-lg">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <span className="text-sm lg:text-base font-bold tracking-wide">Secure Access</span>
            </div>
            <div className="flex items-center gap-2 bg-white/15 px-4 lg:px-5 py-2.5 rounded-xl backdrop-blur-md border border-white/20 shadow-lg">
              <Sparkles className="w-5 h-5 text-[#FFD700]" />
              <span className="text-sm lg:text-base font-bold tracking-wide">AI Powered</span>
            </div>
          </div>
        </div>
        
        <div className="relative z-10 text-sm text-blue-200/50 font-bold tracking-widest uppercase">
          &copy; {new Date().getFullYear()} Ditmur Academy
        </div>
      </div>

      {/* RIGHT SIDE: Login Card Container */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8 xl:p-10 bg-slate-50 relative z-10">
        
        {/* Faint Grid Background */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'linear-gradient(#0033A0 1px, transparent 1px), linear-gradient(90deg, #0033A0 1px, transparent 1px)', backgroundSize: '40px 40px' }}></div>
        
        <div className="w-full max-w-[500px] bg-white rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.05)] border border-slate-100 overflow-hidden relative z-10 animation-fade-in-up">
          
          {/* Mobile Header (Only visible on small screens) */}
          <div className="md:hidden bg-gradient-to-br from-[#0A192F] to-[#002277] p-10 text-center relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[#FFD700] rounded-full blur-[60px] opacity-20 -mr-10 -mt-10"></div>
            <div className="w-36 h-36 flex items-center justify-center mx-auto mb-4 rounded-2xl bg-white p-2 shadow-lg">
              <Image src="/logo.jpg" alt="Ditmur Academy Logo" width={144} height={144} className="w-full h-full object-contain" />
            </div>
            <h1 className="text-2xl font-black text-white tracking-tight uppercase font-serif">Ditmur Academy</h1>
            <p className="text-[#FFD700] mt-1.5 text-[10px] font-bold uppercase tracking-[0.2em] opacity-90">Cloud Management</p>
          </div>

          <div className="p-8 pb-3 text-center hidden md:block">
             <h2 className="text-3xl font-black text-slate-800 tracking-tight">Welcome Back</h2>
             <p className="text-slate-600 mt-2 text-base font-medium">Please select your role and sign in.</p>
          </div>

          {/* Role Selection Tabs */}
          <div className="flex px-6 sm:px-8 mt-6 md:mt-3 mb-5">
            <div role="group" aria-label="Choose account type" className="flex w-full bg-slate-100 rounded-2xl p-1.5 relative shadow-inner border border-slate-200/50">
              <button 
                type="button"
                onClick={() => { setRoleType('STAFF'); setError(''); setParentCodeMode(false); setCodeSent(false); setCodeNotice(''); }}
                aria-pressed={roleType === 'STAFF'}
                className={`flex-1 min-h-12 py-3 text-xs sm:text-sm font-black uppercase tracking-wide rounded-xl transition-all z-10 flex justify-center items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0] ${roleType === 'STAFF' ? 'bg-white text-[#2f88ff] shadow-md border border-slate-200/50' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <School className="w-4 h-4" /> Staff
              </button>
              <button 
                type="button"
                onClick={() => { setRoleType('STUDENT'); setError(''); setParentCodeMode(false); setCodeSent(false); setCodeNotice(''); }}
                aria-pressed={roleType === 'STUDENT'}
                className={`flex-1 min-h-12 py-3 text-xs sm:text-sm font-black uppercase tracking-wide rounded-xl transition-all z-10 flex justify-center items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0] ${roleType === 'STUDENT' ? 'bg-white text-[#2f88ff] shadow-md border border-slate-200/50' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <GraduationCap className="w-4 h-4" /> Student
              </button>
              <button 
                type="button"
                onClick={() => { setRoleType('PARENT'); setError(''); setParentCodeMode(false); setCodeSent(false); setCodeNotice(''); }}
                aria-pressed={roleType === 'PARENT'}
                className={`flex-1 min-h-12 py-3 text-xs sm:text-sm font-black uppercase tracking-wide rounded-xl transition-all z-10 flex justify-center items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0] ${roleType === 'PARENT' ? 'bg-white text-[#2f88ff] shadow-md border border-slate-200/50' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Users className="w-4 h-4" /> Parent
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 sm:p-8 pt-0 space-y-5">
            {error && (
              <div id="login-error" role="alert" className="bg-red-50 text-red-600 p-4 rounded-xl text-sm flex items-start gap-3 border border-red-100/50 animation-fade-in">
                <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <span className="font-bold">{error}</span>
              </div>
            )}

            {roleType === 'PARENT' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                <span className="font-semibold text-slate-700">{parentCodeMode ? 'We will email a one-time 6-digit code to your registered address.' : 'Prefer not to use a password on this device?'}</span>
                <button
                  type="button"
                  onClick={() => { setParentCodeMode(value => !value); setCodeSent(false); setCodeNotice(''); setError(''); }}
                  className="font-bold text-[#0033A0] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0]"
                >
                  {parentCodeMode ? 'Use password instead' : 'Email me a code instead'}
                </button>
              </div>
            )}
            {codeNotice && (
              <div role="status" className="bg-emerald-50 text-emerald-800 p-4 rounded-xl text-sm flex items-start gap-3 border border-emerald-100/60 animation-fade-in">
                <ShieldCheck className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <span className="font-bold">{codeNotice}</span>
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="block text-sm font-bold uppercase tracking-wide text-slate-700 mb-2 pl-1">
                {roleType === 'STUDENT' ? 'Student ID' : 'Email Address'}
              </label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  {roleType === 'STUDENT' ? <GraduationCap className="h-5 w-5 text-slate-400 group-focus-within:text-[#2f88ff] transition-colors" /> : 
                   roleType === 'PARENT' ? <Users className="h-5 w-5 text-slate-400 group-focus-within:text-[#2f88ff] transition-colors" /> :
                   <User className="h-5 w-5 text-slate-400 group-focus-within:text-[#2f88ff] transition-colors" />}
                </div>
                <input
                  id="login-username"
                  name="username"
                  autoComplete="username"
                  aria-invalid={!!error}
                  aria-describedby={error ? 'login-error' : undefined}
                  onChange={() => { if (error) setError(''); }}
                  type={roleType === 'STUDENT' ? 'text' : 'email'}
                  required
                  placeholder={
                    roleType === 'STUDENT' ? 'e.g. DIT/STU/001' : 
                    roleType === 'PARENT' ? 'Enter registered email' : 
                    'Enter staff email'
                  }
                  className={`block w-full min-h-14 pl-12 pr-4 py-3.5 text-base bg-slate-50 border-none rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-[#2f88ff]/10 focus:border-[#2f88ff] focus:bg-white transition-all font-semibold shadow-inner ${roleType === 'STUDENT' ? 'uppercase font-mono tracking-widest' : ''}`}
                />
              </div>
            </div>

            {!(roleType === 'PARENT' && parentCodeMode) && (
            <div>
              <div className="flex flex-wrap justify-between items-baseline gap-x-2 gap-y-1 mb-2 pl-1 pr-1">
                <label htmlFor="login-password" className="block text-sm font-bold uppercase tracking-wide text-slate-700">Password</label>
                {roleType !== 'STUDENT' ? (
                  <Link href="/forgot-password" className="text-xs sm:text-sm font-bold text-[#0033A0] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0]">Forgot password?</Link>
                ) : (
                  <span className="text-xs sm:text-sm font-medium text-slate-600">Student ID login</span>
                )}
              </div>
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <LockKeyhole className="h-5 w-5 text-slate-400 group-focus-within:text-[#2f88ff] transition-colors" />
                </div>
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-invalid={!!error}
                  aria-describedby={error ? 'login-error' : undefined}
                  onChange={() => { if (error) setError(''); }}
                  required
                  placeholder="••••••••"
                  className="block w-full min-h-14 pl-12 pr-14 py-3.5 text-base bg-slate-50 border-none rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-[#2f88ff]/10 focus:border-[#2f88ff] focus:bg-white transition-all font-semibold shadow-inner tracking-widest"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  aria-controls="login-password"
                  className="absolute inset-y-0 right-1 flex w-12 items-center justify-center text-slate-500 hover:text-[#0033A0] focus-visible:outline-2 focus-visible:outline-[#0033A0] rounded-lg"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>
            )}

            {roleType === 'PARENT' && parentCodeMode && codeSent && (
              <div>
                <label htmlFor="login-code" className="block text-sm font-bold uppercase tracking-wide text-slate-700 mb-2 pl-1 pr-1">6-digit sign-in code</label>
                <div className="relative group">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <LockKeyhole className="h-5 w-5 text-slate-400 group-focus-within:text-[#2f88ff] transition-colors" />
                  </div>
                  <input
                    id="login-code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    placeholder="••••••"
                    aria-invalid={!!error}
                    aria-describedby={error ? 'login-error' : undefined}
                    onChange={() => { if (error) setError(''); }}
                    className="block w-full min-h-14 pl-12 pr-4 py-3.5 text-base bg-slate-50 border-none rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-[#2f88ff]/10 focus:border-[#2f88ff] focus:bg-white transition-all font-semibold shadow-inner tracking-[0.4em]"
                  />
                </div>
                <p className="mt-2 text-xs text-slate-600">The code expires 10 minutes after it is sent and works once. <button type="button" onClick={() => { setCodeSent(false); setCodeNotice(''); }} className="font-bold text-[#0033A0] underline-offset-4 hover:underline">Use a different email</button></p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || codeSending}
              className="w-full min-h-14 flex justify-center items-center gap-3 py-3.5 mt-5 rounded-xl shadow-[0_8px_20px_rgba(47,136,255,0.3)] text-base font-black text-white bg-gradient-to-r from-[#2f88ff] to-[#0033A0] hover:from-[#0033A0] hover:to-[#002277] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0] transition-all disabled:opacity-70 disabled:cursor-not-allowed group uppercase tracking-widest"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Authenticating...
                </>
              ) : parentCodeMode && roleType === 'PARENT' && !codeSent ? (
                <>
                  Send my sign-in code <ArrowRight className="w-4 h-4 group-hover:translate-x-1.5 transition-transform" />
                </>
              ) : (
                <>
                  Secure Login <ArrowRight className="w-4 h-4 group-hover:translate-x-1.5 transition-transform" />
                </>
              )}
            </button>
          </form>

          {roleType !== 'STUDENT' && googleEnabled && (
            <div className="px-6 sm:px-8 pb-5">
              <div className="mb-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                <span>or</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading || loading}
                className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 font-bold text-slate-800 shadow-sm transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleLoading ? (
                  <svg className="h-5 w-5 animate-spin text-slate-500" viewBox="0 0 24 24" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.4 0 0 5.4 0 12h4z" /></svg>
                ) : (
                  <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 font-black text-[#4285F4]">G</span>
                )}
                {googleLoading ? 'Connecting to Google…' : 'Sign in with Google'}
              </button>
              <p className="mt-2 text-center text-xs text-slate-500">For existing staff and parent accounts only.</p>
            </div>
          )}

          <p className="px-6 sm:px-8 pb-6 text-center text-xs sm:text-sm text-slate-600">First login with a temporary password? You will be asked to choose your own password before accessing the system. {roleType === 'STUDENT' && 'Students use Student ID and password; contact the school administrator if you need help.'}</p>
        </div>
      </div>
    </div>
  );
}
