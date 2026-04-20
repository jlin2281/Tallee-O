-- Create profiles table for Tallee-o V2 Authentication
-- This table stores extended user profile data linked to Supabase Auth users

-- Drop table if exists (for development)
DROP TABLE IF EXISTS public.profiles CASCADE;

-- Create profiles table
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT username_length CHECK (char_length(username) >= 3 AND char_length(username) <= 14),
    CONSTRAINT username_format CHECK (username ~ '^[a-zA-Z0-9_]+$'),
    CONSTRAINT email_format CHECK (email IS NULL OR email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
);

-- Create indexes for performance and uniqueness
CREATE UNIQUE INDEX profiles_username_lower_idx ON public.profiles (LOWER(username));
CREATE UNIQUE INDEX profiles_email_lower_idx ON public.profiles (LOWER(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX profiles_phone_idx ON public.profiles (phone) WHERE phone IS NOT NULL;

-- Create trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_profiles_updated_at 
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Create trigger to automatically create profile when a new user is created in auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, email, username)
    VALUES (
        NEW.id,
        NEW.email,
        -- Generate a temporary username from email or user ID
        COALESCE(
            LOWER(SPLIT_PART(NEW.email, '@', 1)),
            'user_' || REPLACE(NEW.id::text, '-', '')
        )
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if exists
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Create trigger
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- RLS Policies

-- Policy 1: Users can read their own full profile
CREATE POLICY "Users can view own profile" 
    ON public.profiles
    FOR SELECT
    USING (auth.uid() = id);

-- Policy 2: Users can update their own profile
CREATE POLICY "Users can update own profile"
    ON public.profiles
    FOR UPDATE
    USING (auth.uid() = id);

-- Policy 3: Users can insert their own profile (handled by trigger, but keep for safety)
CREATE POLICY "Users can insert own profile"
    ON public.profiles
    FOR INSERT
    WITH CHECK (auth.uid() = id);

-- Policy 4: All authenticated users can read usernames, avatar_url for group features
CREATE POLICY "Public can read usernames and avatars"
    ON public.profiles
    FOR SELECT
    USING (true)
    WITH CHECK (false); -- Only for SELECT, not for INSERT/UPDATE

-- Grant permissions
GRANT ALL ON public.profiles TO authenticated;
GRANT SELECT (id, username, avatar_url) ON public.profiles TO authenticated;