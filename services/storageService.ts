import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from '../constants';
import { Transaction, Budget, Member, CategoryItem } from '../types';
import { supabase, isSupabaseConfigured } from './supabaseClient';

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
        // 注意：这里不再回退到 fetchLocalData，如果云端是空的，就应该显示空的（或者默认值）
        // 这样可以确保不同设备看到的一致性
        
        const categories = (catRes.data && catRes.data.length > 0) ? catRes.data : INITIAL_CATEGORIES;
        const budgets = (bgRes.data && bgRes.data.length > 0) ? bgRes.data : DEFAULT_BUDGETS;
        
        // 如果是首次运行且云端没有数据，这里会自动把默认值保存到云端吗？
        // 暂时不自动保存，等待用户操作触发保存。
        
        return {
            transactions: txRes.data as Transaction[] || [],
            budgets: budgets as Budget[],
            categories: categories as CategoryItem[],
            members: memRes.data as Member[] || []
        };

    } catch (error) {
        console.error("CRITICAL: Failed to fetch data from Supabase:", error);
        // 重要修改：如果配置了 Supabase 但请求失败（例如网络问题或表不存在），
        // 抛出错误让 App.tsx 处理，而不是静默回退到本地数据，导致用户产生“数据已保存”的错觉。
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
        alert(`保存失败: ${error.message}`); // 增加用户反馈
    }
};

export const deleteTransactionFromCloud = async (id: string) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) {
        console.error("Error deleting transaction:", error);
        alert(`删除失败: ${error.message}`);
    }
};

export const importTransactionsToCloud = async (transactions: Transaction[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').insert(transactions);
    if (error) {
        console.error("Error importing transactions:", error);
        alert(`导入失败: ${error.message}`);
    }
};

// --- BUDGETS ---

export const saveBudgetsToCloud = async (budgets: Budget[]) => {
    if (!isSupabaseConfigured()) return;
    
    // 使用 Upsert 而不是先删后加，提高稳定性
    const { error } = await supabase.from('budgets').upsert(budgets, { onConflict: 'category' });
    
    if (error) {
        console.error("Error saving budgets:", error);
        alert(`保存预算失败: ${error.message}`);
    }
};

// --- CATEGORIES ---

export const saveCategoriesToCloud = async (categories: CategoryItem[]) => {
    if (!isSupabaseConfigured()) return;
    
    // 使用 Upsert
    const { error } = await supabase.from('categories').upsert(categories, { onConflict: 'id' });
    
    if (error) {
        console.error("Error saving categories:", error);
        alert(`保存分类失败: ${error.message}`);
    }
};

// --- MEMBERS ---

export const saveMembersToCloud = async (members: Member[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('members').upsert(members, { onConflict: 'id' });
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