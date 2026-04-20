'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import TopBar from '@/components/TopBar';

export default function AuthDefaultPage() {
  const router = useRouter();

  useEffect(() => {
    // Check if user is authenticated
    const authSession = localStorage.getItem('auth_session');
    if (!authSession) {
      router.push('/login');
      return;
    }

    // For now, redirect to main app page
    // In the future, this could be a dashboard or home page for authenticated users
    const timer = setTimeout(() => {
      router.push('/');
    }, 2000);

    return () => clearTimeout(timer);
  }, [router]);

  return (
    <>
      <TopBar showBackButton onBack={() => router.push('/')} />
      
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
        <div className="max-w-md w-full text-center space-y-8">
          <div className="space-y-4">
            <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100 dark:bg-green-900">
              <svg className="h-6 w-6 text-green-600 dark:text-green-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            
            <h2 className="text-3xl font-extrabold text-gray-900 dark:text-white">
              Authentication Successful!
            </h2>
            
            <p className="text-lg text-gray-600 dark:text-gray-400">
              You are now logged in. Redirecting to the main app...
            </p>
          </div>
          
          <div className="space-y-4">
            <div className="flex justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
            
            <p className="text-sm text-gray-500 dark:text-gray-400">
              If you are not redirected automatically,{' '}
              <button
                onClick={() => router.push('/')}
                className="font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400"
              >
                click here
              </button>
            </p>
          </div>
        </div>
      </div>
    </>
  );
}