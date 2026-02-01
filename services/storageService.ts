import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from '../constants';
import { Transaction, Budget, Member, CategoryItem } from '../types';
import { supabase, isSupabaseConfigured } from './supabaseClient';

// --- Helper for Local Fallback (Optional, keeps app running if no key) ---
const LOCAL_KEYS = {
    TRANSACTIONS: 'whf_transactions',
    BUDGETS: 'whf_budgets',
    MEMBERS: 'whf_members',
    CATEGORIES: 'whf_categories',
    LAST_USER_ID: 'whf_last_user_id',
};

// --- DATA FETCHING (LOAD) ---

export const fetchAllData = async () => {
    if (!isSupabaseConfigured()) {
        console.warn("Supabase not configured, falling back to localStorage");
        return fetchLocalData();
    }

    try {
        const [txRes, bgRes, catRes, memRes] = await Promise.all([
            supabase.from('transactions').select('*'),
            supabase.from('budgets').select('*'),
            supabase.from('categories').select('*'),
            supabase.from('members').select('*')
        ]);

        if (txRes.error) throw txRes.error;
        if (bgRes.error) throw bgRes.error;
        if (catRes.error) throw catRes.error;
        if (memRes.error) throw memRes.error;

        // Transform data if necessary (e.g. ensure defaults)
        const categories = (catRes.data && catRes.data.length > 0) ? catRes.data : INITIAL_CATEGORIES;
        const budgets = (bgRes.data && bgRes.data.length > 0) ? bgRes.data : DEFAULT_BUDGETS;
        
        return {
            transactions: txRes.data as Transaction[] || [],
            budgets: budgets as Budget[],
            categories: categories as CategoryItem[],
            members: memRes.data as Member[] || []
        };

    } catch (error) {
        console.error("Failed to fetch data from Supabase:", error);
        return fetchLocalData(); // Fallback to empty/local
    }
};

const fetchLocalData = () => {
    const tx = JSON.parse(localStorage.getItem(LOCAL_KEYS.TRANSACTIONS) || '[]');
    const bg = JSON.parse(localStorage.getItem(LOCAL_KEYS.BUDGETS) || JSON.stringify(DEFAULT_BUDGETS));
    const cat = JSON.parse(localStorage.getItem(LOCAL_KEYS.CATEGORIES) || JSON.stringify(INITIAL_CATEGORIES));
    const mem = JSON.parse(localStorage.getItem(LOCAL_KEYS.MEMBERS) || '[]');
    return { transactions: tx, budgets: bg, categories: cat, members: mem };
};

// --- REALTIME SUBSCRIPTION ---

export const subscribeToChanges = (onChange: () => void) => {
  if (!isSupabaseConfigured()) return () => {};

  // Subscribe to changes on all relevant tables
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
    if (error) console.error("Error adding transaction:", error);
};

export const deleteTransactionFromCloud = async (id: string) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) console.error("Error deleting transaction:", error);
};

export const importTransactionsToCloud = async (transactions: Transaction[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').insert(transactions);
    if (error) console.error("Error importing transactions:", error);
};

// --- BUDGETS ---

export const saveBudgetsToCloud = async (budgets: Budget[]) => {
    if (!isSupabaseConfigured()) return;
    // Delete all and re-insert is simple but drastic. 
    // For better realtime experience in the future, upsert is preferred, but requires exact ID matching.
    // For now, keeping delete/insert strategy for settings but wrapped in transaction would be ideal.
    // Given simple REST API, we proceed sequentially.
    await supabase.from('budgets').delete().neq('limit', -1000000); // Hacky delete all
    const { error } = await supabase.from('budgets').insert(budgets);
    if (error) console.error("Error saving budgets:", error);
};

// --- CATEGORIES ---

export const saveCategoriesToCloud = async (categories: CategoryItem[]) => {
    if (!isSupabaseConfigured()) return;
    await supabase.from('categories').delete().neq('name', 'impossible_placeholder');
    const { error } = await supabase.from('categories').insert(categories);
    if (error) console.error("Error saving categories:", error);
};

// --- MEMBERS ---

export const saveMembersToCloud = async (members: Member[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('members').upsert(members);
    if (error) console.error("Error saving members:", error);
};

// --- SESSION (Keep Local) ---
export const getLastUserId = (): string | null => {
  return localStorage.getItem(LOCAL_KEYS.LAST_USER_ID);
};

export const saveLastUserId = (id: string | null) => {
  if (id) localStorage.setItem(LOCAL_KEYS.LAST_USER_ID, id);
  else localStorage.removeItem(LOCAL_KEYS.LAST_USER_ID);
};