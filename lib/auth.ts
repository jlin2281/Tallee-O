// Authentication utility functions

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: {
    id: string;
    email?: string;
    phone?: string;
  };
}

export interface UserProfile {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

const API = 'http://localhost:5000';

// Check if user is authenticated
export function isAuthenticated(): boolean {
  if (typeof window === 'undefined') return false;
  
  const authSession = localStorage.getItem('auth_session');
  if (!authSession) return false;
  
  try {
    const session: AuthSession = JSON.parse(authSession);
    // Check if token is expired
    if (session.expires_at && Date.now() > session.expires_at) {
      // Token expired, clear it
      clearAuth();
      return false;
    }
    return true;
  } catch (err) {
    console.error('Error parsing auth session:', err);
    return false;
  }
}

// Get current auth session
export function getAuthSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  
  const authSession = localStorage.getItem('auth_session');
  if (!authSession) return null;
  
  try {
    return JSON.parse(authSession);
  } catch (err) {
    console.error('Error parsing auth session:', err);
    return null;
  }
}

// Save auth session
export function saveAuthSession(session: AuthSession): void {
  if (typeof window === 'undefined') return;
  
  localStorage.setItem('auth_session', JSON.stringify(session));
}

// Clear auth data
export function clearAuth(): void {
  if (typeof window === 'undefined') return;
  
  localStorage.removeItem('auth_session');
  localStorage.removeItem('auth_user');
}

// Get auth headers for API requests
export function getAuthHeaders(): Record<string, string> {
  const session = getAuthSession();
  if (!session) return {};
  
  return {
    'Authorization': `Bearer ${session.access_token}`,
  };
}

// Check if user is logged in and redirect if not
export function requireAuth(redirectTo = '/login'): boolean {
  if (!isAuthenticated()) {
    if (typeof window !== 'undefined') {
      window.location.href = redirectTo;
    }
    return false;
  }
  return true;
}

// Get user profile from localStorage or fetch from API
export async function getUserProfile(): Promise<UserProfile | null> {
  if (typeof window === 'undefined') return null;
  
  const session = getAuthSession();
  if (!session) return null;
  
  try {
    // Try to fetch from API
    const response = await fetch('http://localhost:5000/api/auth/profile', {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.success) {
        return data.profile;
      }
    }
  } catch (err) {
    console.error('Error fetching user profile:', err);
  }
  
  return null;
}

// Login function
export async function login(username: string, password: string, rememberMe: boolean = false): Promise<{ success: boolean; error?: string; session?: AuthSession }> {
  try {
    const response = await fetch('http://localhost:5000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    
    const data = await response.json();
    
    if (data.success && data.session) {
      const session: AuthSession = {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: rememberMe ? Date.now() + 30 * 24 * 60 * 60 * 1000 : 0, // 30 days if remember me
        user: {
          id: data.session.user.id,
          email: data.session.user.email,
          phone: data.session.user.phone,
        },
      };
      
      saveAuthSession(session);
      return { success: true, session };
    } else {
      return { success: false, error: data.error || 'Login failed' };
    }
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error' };
  }
}

// Signup function
export async function signup(username: string, password: string, email?: string, phone?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(`${API}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, email, phone }),
    });
    
    const data = await response.json();
    return { success: data.success, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error' };
  }
}

// Logout function
export function logout(): void {
  clearAuth();
  if (typeof window !== 'undefined') {
    window.location.href = '/';
  }
}

// Check username availability
export async function checkUsernameAvailability(username: string): Promise<boolean> {
  try {
    const response = await fetch(`${API}/api/auth/check-username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username }),
    });
    
    const data = await response.json();
    return data.available;
  } catch (err) {
    console.error('Error checking username:', err);
    return false;
  }
}

// Check email availability
export async function checkEmailAvailability(email: string): Promise<boolean> {
  try {
    const response = await fetch(`${API}/api/auth/check-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    
    const data = await response.json();
    return data.available;
  } catch (err) {
    console.error('Error checking email:', err);
    return false;
  }
}

// Check phone availability
export async function checkPhoneAvailability(phone: string): Promise<boolean> {
  try {
    const response = await fetch(`${API}/api/auth/check-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    
    const data = await response.json();
    return data.available;
  } catch (err) {
    console.error('Error checking phone:', err);
    return false;
  }
}