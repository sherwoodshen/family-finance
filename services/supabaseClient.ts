import { createClient } from '@supabase/supabase-js';

// --- Safe Environment Variable Retrieval ---
const getEnv = (key: string) => {
  // 1. Try Vite (import.meta.env)
  // Check for VITE_ prefixed keys first (standard for Vite)
  // Cast import.meta to any to avoid TypeScript error: Property 'env' does not exist on type 'ImportMeta'
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    const viteKey = `VITE_${key}`;
    if ((import.meta as any).env[viteKey]) return (import.meta as any).env[viteKey];
    if ((import.meta as any).env[key]) return (import.meta as any).env[key];
  }

  // 2. Try Standard/CRA (process.env)
  // Wrapped in try-catch because accessing 'process' in some browsers throws ReferenceError
  try {
    if (typeof process !== 'undefined' && process.env) {
      const reactKey = `REACT_APP_${key}`;
      if (process.env[reactKey]) return process.env[reactKey];
      if (process.env[key]) return process.env[key];
    }
  } catch (e) {
    // process is not defined, ignore
  }

  return '';
};

const supabaseUrl = getEnv('SUPABASE_URL');
const supabaseKey = getEnv('SUPABASE_KEY');

export const isSupabaseConfigured = () => {
    return !!supabaseUrl && !!supabaseKey && supabaseKey !== 'placeholder';
};

// Prevent crash if env vars are missing by using a placeholder.
// The app logic guards actual usage with isSupabaseConfigured().
export const supabase = createClient(
    supabaseUrl || 'https://placeholder.supabase.co', 
    supabaseKey || 'placeholder'
);