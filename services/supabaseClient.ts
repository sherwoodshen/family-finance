import { createClient } from '@supabase/supabase-js';

// Retrieve credentials from environment variables
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

export const isSupabaseConfigured = () => {
    return !!supabaseUrl && !!supabaseKey;
};

// Prevent crash if env vars are missing by using a placeholder.
// The app logic guards actual usage with isSupabaseConfigured().
// valid URL format is required by createClient.
export const supabase = createClient(
    supabaseUrl || 'https://placeholder.supabase.co', 
    supabaseKey || 'placeholder'
);