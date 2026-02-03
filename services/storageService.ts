import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from '../constants';
import { Transaction, Budget, Member, CategoryItem } from '../types';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { v4 as uuidv4 } from 'uuid';

// --- Helper for Local Fallback ---
const LOCAL_KEYS = {
    TRANSACTIONS: 'whf_transactions',
    BUDGETS: 'whf_budgets',
    MEMBERS: 'whf_members',
    CATEGORIES: 'whf_categories',
    LAST_USER_ID: 'whf_last_user_id',
};

// --- DATA FETCHING (LOAD) ---

export const fetchAllData = async () => {
    // 1. 如果没有配置 Supabase Key，直接使用本地数据
    if (!isSupabaseConfigured()) {
        console.warn("Supabase not configured, using localStorage.");
        return fetchLocalData();
    }

    try {
        console.log("Fetching data from Supabase...");
        
        // 并行请求所有表
        const [txRes, bgRes, catRes, memRes] = await Promise.all([
            supabase.from('transactions').select('*'),
            supabase.from('budgets').select('*'),
            supabase.from('categories').select('*'),
            supabase.from('members').select('*')
        ]);

        // 检查是否有任何请求失败
        if (txRes.error) throw new Error(`Transactions error: ${txRes.error.message}`);
        if (bgRes.error) throw new Error(`Budgets error: ${bgRes.error.message}`);
        if (catRes.error) throw new Error(`Categories error: ${catRes.error.message}`);
        if (memRes.error) throw new Error(`Members error: ${memRes.error.message}`);

        console.log("Supabase data fetched successfully.");

        // Transform data (Ensure defaults if tables are empty initially)
        const categories = (catRes.data && catRes.data.length > 0) ? catRes.data : INITIAL_CATEGORIES;
        const budgets = (bgRes.data && bgRes.data.length > 0) ? bgRes.data : DEFAULT_BUDGETS;
        
        return {
            transactions: txRes.data as Transaction[] || [],
            budgets: budgets as Budget[],
            categories: categories as CategoryItem[],
            members: memRes.data as Member[] || []
        };

    } catch (error) {
        console.error("CRITICAL: Failed to fetch data from Supabase:", error);
        throw error;
    }
};

const fetchLocalData = () => {
    const tx = JSON.parse(localStorage.getItem(LOCAL_KEYS.TRANSACTIONS) || '[]');
    const bg = JSON.parse(localStorage.getItem(LOCAL_KEYS.BUDGETS) || JSON.stringify(DEFAULT_BUDGETS));
    const cat = JSON.parse(localStorage.getItem(LOCAL_KEYS.CATEGORIES) || JSON.stringify(INITIAL_CATEGORIES));
    const mem = JSON.parse(localStorage.getItem(LOCAL_KEYS.MEMBERS) || '[]');
    return { transactions: tx, budgets: bg, categories: cat, members: mem };
};

// --- MIGRATION UTILS ---

export const hasLocalData = () => {
    const tx = localStorage.getItem(LOCAL_KEYS.TRANSACTIONS);
    return tx && JSON.parse(tx).length > 0;
};

export const migrateLocalDataToCloud = async (currentUser: Member) => {
    if (!isSupabaseConfigured()) throw new Error("未连接云数据库");

    const local = fetchLocalData();
    const localTxs = local.transactions;

    if (localTxs.length === 0) return 0;

    // 1. Prepare transactions (add userId if missing)
    const txsToUpload = localTxs.map((t: any) => ({
        ...t,
        userId: t.userId || currentUser.id, // Backfill userId
        userName: t.userName || currentUser.name,
        // Ensure ID exists
        id: t.id || uuidv4()
    }));

    // 2. Upload Transactions
    const { error: txError } = await supabase.from('transactions').upsert(txsToUpload);
    if (txError) throw new Error(`上传账单失败: ${txError.message}`);

    // 3. Upload Categories (Merge)
    const { error: catError } = await supabase.from('categories').upsert(local.categories, { onConflict: 'id' });
    if (catError) throw new Error(`上传分类失败: ${catError.message}`);

    // 4. Upload Budgets (Merge)
    const { error: bgError } = await supabase.from('budgets').upsert(local.budgets, { onConflict: 'category' });
    if (bgError) throw new Error(`上传预算失败: ${bgError.message}`);

    // 5. Clear local storage to prevent confusion? 
    // No, keep it as backup for now, but maybe mark as synced.
    
    return txsToUpload.length;
};

// --- REALTIME SUBSCRIPTION ---

export const subscribeToChanges = (onChange: () => void) => {
  if (!isSupabaseConfigured()) return () => {};

  const channel = supabase.channel('schema-db-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public' },
      (payload) => {
        console.log('Supabase Realtime Update:', payload);
        onChange();
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
};

// --- TRANSACTIONS ---

export const addTransactionToCloud = async (transaction: Transaction) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').insert(transaction);
    if (error) {
        console.error("Error adding transaction:", error);
        // Throw error so UI can catch it
        throw error;
    }
};

export const updateTransactionInCloud = async (transaction: Transaction) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').update(transaction).eq('id', transaction.id);
    if (error) {
        console.error("Error updating transaction:", error);
        throw error;
    }
};

export const deleteTransactionFromCloud = async (id: string) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) {
        console.error("Error deleting transaction:", error);
        throw error;
    }
};

export const importTransactionsToCloud = async (transactions: Transaction[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').insert(transactions);
    if (error) {
        console.error("Error importing transactions:", error);
        throw error;
    }
};

// --- BUDGETS ---

export const saveBudgetsToCloud = async (budgets: Budget[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('budgets').upsert(budgets, { onConflict: 'category' });
    if (error) {
        console.error("Error saving budgets:", error);
        throw error; // Critical fix: pass error to UI
    }
};

// --- CATEGORIES ---

export const saveCategoriesToCloud = async (categories: CategoryItem[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('categories').upsert(categories, { onConflict: 'id' });
    if (error) {
        console.error("Error saving categories:", error);
        throw error; // Critical fix: pass error to UI
    }
};

// --- MEMBERS ---

export const saveMembersToCloud = async (members: Member[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('members').upsert(members, { onConflict: 'id' });
    if (error) {
        console.error("Error saving members:", error);
        throw error; // Critical fix: pass error to UI
    }
};

// --- SESSION (Keep Local) ---
export const getLastUserId = (): string | null => {
  return localStorage.getItem(LOCAL_KEYS.LAST_USER_ID);
};

export const saveLastUserId = (id: string | null) => {
  if (id) localStorage.setItem(LOCAL_KEYS.LAST_USER_ID, id);
  else localStorage.removeItem(LOCAL_KEYS.LAST_USER_ID);
};