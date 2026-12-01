import { createClient } from '@supabase/supabase-js';

// --- Safe Environment Variable Retrieval ---
// 注意：必须显式书写 import.meta.env.VITE_XXX，Vite 打包时才能静态替换这些变量。
// 动态拼接 (如 env[`VITE_${key}`]) 在生产环境构建中会失败。

const getSupabaseUrl = () => {
  // 1. Vite (Production/Dev)
  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) {
    return (import.meta as any).env.VITE_SUPABASE_URL;
  }
  // 2. Fallback (Create React App / Legacy)
  if (typeof process !== 'undefined' && process.env?.REACT_APP_SUPABASE_URL) {
    return process.env.REACT_APP_SUPABASE_URL;
  }
  return '';
};

const getSupabaseKey = () => {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_KEY) {
    return (import.meta as any).env.VITE_SUPABASE_KEY;
  }
  if (typeof process !== 'undefined' && process.env?.REACT_APP_SUPABASE_KEY) {
    return process.env.REACT_APP_SUPABASE_KEY;
  }
  return '';
};

const supabaseUrl = getSupabaseUrl();
const supabaseKey = getSupabaseKey();

export const isSupabaseConfigured = () => {
    return !!supabaseUrl && !!supabaseKey && supabaseKey !== 'placeholder';
};

// Prevent crash if env vars are missing by using a placeholder.
// The app logic guards actual usage with isSupabaseConfigured().
export const supabase = createClient(
    supabaseUrl || 'https://placeholder.supabase.co', 
    supabaseKey || 'placeholder'
);

// Keep cloud review authentication separate from the legacy ledger session.
export function createBillSyncClient() {
    return createClient(supabaseUrl, supabaseKey, {
        auth: { storageKey: 'family-finance-bill-sync', detectSessionInUrl: false },
    });
}
