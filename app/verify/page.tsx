'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import TopBar from '@/components/TopBar';

function VerifyContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  
  const userId = searchParams.get('userId');
  const email = searchParams.get('email');
  const phone = searchParams.get('phone');
  
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [verifiedEmail, setVerifiedEmail] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState(false);
  const [emailTimer, setEmailTimer] = useState(600); // 10 minutes in seconds
  const [phoneTimer, setPhoneTimer] = useState(600); // 10 minutes in seconds
  const [canResendEmail, setCanResendEmail] = useState(false);
  const [canResendPhone, setCanResendPhone] = useState(false);

  const hasEmail = !!email;
  const hasPhone = !!phone;

  // Countdown timers
  useEffect(() => {
    const emailInterval = setInterval(() => {
      setEmailTimer(prev => {
        if (prev <= 1) {
          setCanResendEmail(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const phoneInterval = setInterval(() => {
      setPhoneTimer(prev => {
        if (prev <= 1) {
          setCanResendPhone(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      clearInterval(emailInterval);
      clearInterval(phoneInterval);
    };
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleVerify = async (type: 'email' | 'phone', code: string) => {
    if (!code || code.length !== 4) {
      setErrors(prev => ({ ...prev, [type]: 'Please enter a 4-digit code' }));
      return;
    }

    setIsLoading(true);
    setErrors(prev => {
      const newErrors = { ...prev };
      delete newErrors[type];
      return newErrors;
    });

    try {
      const contact = type === 'email' ? email : phone;
      const response = await fetch('http://localhost:5000/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          code,
          contact,
        }),
      });

      const data = await response.json();

      if (data.success && data.verified) {
        if (type === 'email') {
          setVerifiedEmail(true);
        } else {
          setVerifiedPhone(true);
        }
        
        // Check if all required verifications are complete
        const allVerified = (!hasEmail || verifiedEmail || type === 'email') && 
                           (!hasPhone || verifiedPhone || type === 'phone');
        
        if (allVerified) {
          // Redirect to auth default page
          setTimeout(() => {
            router.push('/auth-default');
          }, 1000);
        }
      } else {
        setErrors(prev => ({ ...prev, [type]: 'Incorrect code. Please try again.' }));
      }
    } catch (err) {
      setErrors(prev => ({ ...prev, [type]: 'Network error. Please try again.' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async (type: 'email' | 'phone') => {
    if ((type === 'email' && !canResendEmail) || (type === 'phone' && !canResendPhone)) {
      return;
    }

    setIsLoading(true);
    setErrors(prev => {
      const newErrors = { ...prev };
      delete newErrors[`${type}Resend`];
      return newErrors;
    });

    try {
      const contact = type === 'email' ? email : phone;
      const response = await fetch('http://localhost:5000/api/auth/resend-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          contact,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Reset timer
        if (type === 'email') {
          setEmailTimer(600);
          setCanResendEmail(false);
        } else {
          setPhoneTimer(600);
          setCanResendPhone(false);
        }
      } else {
        setErrors(prev => ({ ...prev, [`${type}Resend`]: 'Failed to resend code. Please try again.' }));
      }
    } catch (err) {
      setErrors(prev => ({ ...prev, [`${type}Resend`]: 'Network error. Please try again.' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (hasEmail && !verifiedEmail && emailCode) {
      handleVerify('email', emailCode);
    }
    
    if (hasPhone && !verifiedPhone && phoneCode) {
      handleVerify('phone', phoneCode);
    }
  };

  const maskContact = (contact: string, type: 'email' | 'phone') => {
    if (type === 'email') {
      const [local, domain] = contact.split('@');
      return `${local[0]}***@${domain}`;
    } else {
      return `${contact.slice(0, 4)}***${contact.slice(-4)}`;
    }
  };

  return (
    <>
      <TopBar showBackButton onBack={() => router.push('/signup')} />
      
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
        <div className="max-w-md w-full space-y-8">
          <div>
            <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900 dark:text-white">
              Verify Your Account
            </h2>
            <p className="mt-2 text-center text-sm text-gray-600 dark:text-gray-400">
              Enter the verification codes sent to your contact methods
            </p>
          </div>
          
          <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
            {/* Email Verification Section */}
            {hasEmail && (
              <div className="space-y-4 p-4 border border-gray-200 dark:border-gray-700 rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white">
                      Email Verification
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Code sent to {maskContact(email!, 'email')}
                    </p>
                  </div>
                  {verifiedEmail && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                      ✓ Verified
                    </span>
                  )}
                </div>
                
                {!verifiedEmail ? (
                  <>
                    <div>
                      <label htmlFor="emailCode" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        4-digit Email Code
                      </label>
                      <input
                        id="emailCode"
                        name="emailCode"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        value={emailCode}
                        onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className="mt-1 appearance-none relative block w-full px-3 py-2 border border-gray-300 dark:border-gray-600 placeholder-gray-500 dark:placeholder-gray-400 text-gray-900 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:z-10 sm:text-sm bg-white dark:bg-gray-800 text-center text-2xl tracking-widest"
                        placeholder="0000"
                      />
                      {errors.email && (
                        <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.email}</p>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleVerify('email', emailCode)}
                        disabled={isLoading || emailCode.length !== 4}
                        className="px-4 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Verify Email
                      </button>
                      
                      <div className="text-right">
                        <div className="text-sm text-gray-600 dark:text-gray-400">
                          {formatTime(emailTimer)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResendCode('email')}
                          disabled={!canResendEmail || isLoading}
                          className="text-sm font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Resend Code
                        </button>
                        {errors.emailResend && (
                          <p className="text-sm text-red-600 dark:text-red-400">{errors.emailResend}</p>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-2">
                    <p className="text-sm text-green-600 dark:text-green-400">
                      ✓ Email verified successfully
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Phone Verification Section */}
            {hasPhone && (
              <div className="space-y-4 p-4 border border-gray-200 dark:border-gray-700 rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white">
                      Phone Verification
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Code sent to {maskContact(phone!, 'phone')}
                    </p>
                  </div>
                  {verifiedPhone && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                      ✓ Verified
                    </span>
                  )}
                </div>
                
                {!verifiedPhone ? (
                  <>
                    <div>
                      <label htmlFor="phoneCode" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        4-digit Phone Code
                      </label>
                      <input
                        id="phoneCode"
                        name="phoneCode"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        value={phoneCode}
                        onChange={(e) => setPhoneCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className="mt-1 appearance-none relative block w-full px-3 py-2 border border-gray-300 dark:border-gray-600 placeholder-gray-500 dark:placeholder-gray-400 text-gray-900 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:z-10 sm:text-sm bg-white dark:bg-gray-800 text-center text-2xl tracking-widest"
                        placeholder="0000"
                      />
                      {errors.phone && (
                        <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.phone}</p>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleVerify('phone', phoneCode)}
                        disabled={isLoading || phoneCode.length !== 4}
                        className="px-4 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Verify Phone
                      </button>
                      
                      <div className="text-right">
                        <div className="text-sm text-gray-600 dark:text-gray-400">
                          {formatTime(phoneTimer)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResendCode('phone')}
                          disabled={!canResendPhone || isLoading}
                          className="text-sm font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Resend Code
                        </button>
                        {errors.phoneResend && (
                          <p className="text-sm text-red-600 dark:text-red-400">{errors.phoneResend}</p>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-2">
                    <p className="text-sm text-green-600 dark:text-green-400">
                      ✓ Phone verified successfully
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Continue Button */}
            {(verifiedEmail || verifiedPhone) && (
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => router.push('/auth-default')}
                  className="w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-lg text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                >
                  Continue to App
                </button>
              </div>
            )}

            <div className="text-center">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Having trouble?{' '}
                <Link href="/login" className="font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400">
                  Contact Support
                </Link>
              </p>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={
      <>
        <TopBar showBackButton onBack={() => {}} />
        <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      </>
    }>
      <VerifyContent />
    </Suspense>
  );
}