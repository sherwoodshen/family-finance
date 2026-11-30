import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from '../constants';
import { Transaction, Budget, Member, CategoryItem } from '../types';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { v4 as uuidv4 } from 'uuid';

const LOCAL_KEYS = {
    TRANSACTIONS: 'whf_transactions',
    BUDGETS: 'whf_budgets',
    MEMBERS: 'whf_members',
    CATEGORIES: 'whf_categories',
    LAST_USER_ID: 'whf_last_user_id',
};

export const fetchAllData = async () => {
    if (!isSupabaseConfigured()) {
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

        // 确保读取出的分类 subTags 始终是数组
        const categories = (catRes.data && catRes.data.length > 0) 
            ? catRes.data.map((c: any) => ({ ...c, subTags: Array.isArray(c.subTags) ? c.subTags : [] }))
            : INITIAL_CATEGORIES;
            
        const budgets = (bgRes.data && bgRes.data.length > 0) ? bgRes.data : DEFAULT_BUDGETS;
        
        return {
            transactions: txRes.data as Transaction[] || [],
            budgets: budgets as Budget[],
            categories: categories as CategoryItem[],
            members: memRes.data as Member[] || []
        };

    } catch (error: any) {
        console.error("Supabase Fetch Error Details:", error);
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

async function writeLocalTransactions<T>(write: () => T): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request(LOCAL_KEYS.TRANSACTIONS, write);
    }
    return write();
}

export const saveBudgetsToCloud = async (budgets: Budget[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('budgets').upsert(budgets, { onConflict: 'category' });
    if (error) {
        console.error("Supabase Budget Save Error:", error);
        throw error;
    }
};

export const saveCategoriesToCloud = async (categories: CategoryItem[]) => {
    if (!isSupabaseConfigured()) return;
    
    // 关键修复：清洗数据，确保 subTags 不会是 undefined
    const cleanedCategories = categories.map(c => ({
        ...c,
        subTags: Array.isArray(c.subTags) ? c.subTags : []
    }));

    const { error } = await supabase.from('categories').upsert(cleanedCategories, { onConflict: 'id' });
    if (error) {
        console.error("Supabase Category Save Error Details:", error.message, error.details);
        throw error;
    }
};

export const saveMembersToCloud = async (members: Member[]) => {
    if (!isSupabaseConfigured()) {
        localStorage.setItem(LOCAL_KEYS.MEMBERS, JSON.stringify(members));
        return;
    }
    const { error } = await supabase.from('members').upsert(members, { onConflict: 'id' });
    if (error) {
        console.error("Supabase Member Save Error:", error);
        throw error;
    }
};

export const hasLocalData = () => {
    const tx = localStorage.getItem(LOCAL_KEYS.TRANSACTIONS);
    return tx && JSON.parse(tx).length > 0;
};

export const migrateLocalDataToCloud = async (currentUser: Member) => {
    if (!isSupabaseConfigured()) throw new Error("未连接云数据库");
    const local = fetchLocalData();
    const localTxs = local.transactions;
    if (localTxs.length === 0) return 0;
    
    const txsToUpload = localTxs.map((t: any) => ({
        ...t,
        userId: t.userId || currentUser.id,
        userName: t.userName || currentUser.name,
        id: t.id || uuidv4()
    }));
    
    const { error: txError } = await supabase.from('transactions').upsert(txsToUpload);
    if (txError) throw txError;
    
    await saveCategoriesToCloud(local.categories);
    const { error: bgError } = await supabase.from('budgets').upsert(local.budgets, { onConflict: 'category' });
    if (bgError) throw bgError;
    
    return txsToUpload.length;
};

export const subscribeToChanges = (onChange: () => void) => {
  if (!isSupabaseConfigured()) return () => {};
  const channel = supabase.channel('schema-db-changes')
    .on('postgres_changes', { event: '*', schema: 'public' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
};

export const addTransactionToCloud = async (transaction: Transaction) => {
    if (!isSupabaseConfigured()) {
        return writeLocalTransactions(() => {
            const { transactions } = fetchLocalData();
            localStorage.setItem(LOCAL_KEYS.TRANSACTIONS, JSON.stringify([transaction, ...transactions]));
        });
    }
    const { error } = await supabase.from('transactions').insert(transaction);
    if (error) throw error;
};

export const updateTransactionInCloud = async (transaction: Transaction) => {
    if (!isSupabaseConfigured()) {
        return writeLocalTransactions(() => {
            const { transactions } = fetchLocalData();
            localStorage.setItem(LOCAL_KEYS.TRANSACTIONS, JSON.stringify(transactions.map(
                (item: Transaction) => item.id === transaction.id ? transaction : item
            )));
        });
    }
    const { error } = await supabase.from('transactions').update(transaction).eq('id', transaction.id);
    if (error) throw error;
};

export const deleteTransactionFromCloud = async (id: string) => {
    if (!isSupabaseConfigured()) {
        return writeLocalTransactions(() => {
            const { transactions } = fetchLocalData();
            localStorage.setItem(LOCAL_KEYS.TRANSACTIONS, JSON.stringify(transactions.filter((item: Transaction) => item.id !== id)));
        });
    }
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) throw error;
};

export const importTransactionsToCloud = async (transactions: Transaction[]) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('transactions').insert(transactions);
    if (error) throw error;
};

export const getLastUserId = (): string | null => localStorage.getItem(LOCAL_KEYS.LAST_USER_ID);
export const saveLastUserId = (id: string | null) => {
  if (id) localStorage.setItem(LOCAL_KEYS.LAST_USER_ID, id);
  else localStorage.removeItem(LOCAL_KEYS.LAST_USER_ID);
};
