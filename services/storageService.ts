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

async function fetchCloudTransactions(): Promise<Transaction[]> {
    const transactions: Transaction[] = [];
    let lastId: string | undefined;
    while (true) {
        const query = supabase.from('transactions').select('*').order('id').limit(1000);
        const { data, error } = await (lastId ? query.gt('id', lastId) : query);
        if (error) throw error;
        if (!data?.length) return transactions;
        transactions.push(...data as Transaction[]);
        lastId = data[data.length - 1].id;
    }
}

export const fetchAllData = async () => {
    if (!isSupabaseConfigured()) {
        if (!isPhonePreview()) return fetchLocalData();
        try {
            const response = await fetch('./preview-categories.local.json', { cache: 'no-store' });
            if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
                const snapshot: { revision: string; expenses: CategoryItem[]; budgetRevision?: string; budgets?: Budget[] } = await response.json();
                if (snapshot.revision && Array.isArray(snapshot.expenses)) {
                    if (snapshot.budgetRevision && Array.isArray(snapshot.budgets)
                        && localStorage.getItem(PREVIEW_BUDGET_REVISION) !== snapshot.budgetRevision) {
                        localStorage.setItem(PREVIEW_BUDGETS, JSON.stringify(snapshot.budgets));
                        localStorage.setItem(PREVIEW_BUDGET_REVISION, snapshot.budgetRevision);
                    }
                    if (localStorage.getItem(PREVIEW_CATEGORY_REVISION) !== snapshot.revision) {
                        const income = fetchLocalData().categories.filter((item: CategoryItem) => item.type === 'income');
                        localStorage.setItem(PREVIEW_CATEGORIES, JSON.stringify([...snapshot.expenses, ...income]));
                        localStorage.setItem(PREVIEW_CATEGORY_REVISION, snapshot.revision);
                    }
                }
            }
        } catch {
            // A missing local snapshot must not prevent the preview from opening.
        }
        return fetchLocalData();
    }

    try {
        const [transactions, bgRes, catRes, memRes] = await Promise.all([
            fetchCloudTransactions(),
            supabase.from('budgets').select('*'),
            supabase.from('categories').select('*'),
            supabase.from('members').select('*')
        ]);

        if (bgRes.error) throw bgRes.error;
        if (catRes.error) throw catRes.error;
        if (memRes.error) throw memRes.error;

        // 确保读取出的分类 subTags 始终是数组
        const categories = (catRes.data && catRes.data.length > 0) 
            ? catRes.data.map((c: any) => ({ ...c, subTags: Array.isArray(c.subTags) ? c.subTags : [] }))
            : INITIAL_CATEGORIES;
            
        const budgets = bgRes.data ?? [];
        
        return {
            transactions,
            budgets: budgets as Budget[],
            categories: categories as CategoryItem[],
            members: memRes.data as Member[] || []
        };

    } catch (error: any) {
        console.error("Supabase Fetch Error Details:", error);
        throw error;
    }
};

const PREVIEW_CATEGORIES = 'whf_preview_categories';
const PREVIEW_CATEGORY_REVISION = 'whf_preview_category_revision';
const PREVIEW_BUDGETS = 'whf_preview_budgets';
const PREVIEW_BUDGET_REVISION = 'whf_preview_budget_revision';
const isPhonePreview = () => new URLSearchParams(window.location.search).get('phonePreview') === '1';

const fetchLocalData = () => {
    const tx = JSON.parse(localStorage.getItem(LOCAL_KEYS.TRANSACTIONS) || '[]');
    const bg = JSON.parse((isPhonePreview() && localStorage.getItem(PREVIEW_BUDGETS))
        || localStorage.getItem(LOCAL_KEYS.BUDGETS) || JSON.stringify(DEFAULT_BUDGETS));
    const cat = JSON.parse((isPhonePreview() && localStorage.getItem(PREVIEW_CATEGORIES))
        || localStorage.getItem(LOCAL_KEYS.CATEGORIES) || JSON.stringify(INITIAL_CATEGORIES));
    const mem = JSON.parse(localStorage.getItem(LOCAL_KEYS.MEMBERS) || '[]');
    return { transactions: tx, budgets: bg, categories: cat, members: mem };
};

async function writeLocalTransactions<T>(write: () => T): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request(LOCAL_KEYS.TRANSACTIONS, write);
    }
    return write();
}

export const saveBudgetsToCloud = async (budgets: Budget[], removed: string[] = []) => {
    if (!isSupabaseConfigured()) {
        localStorage.setItem(isPhonePreview() ? PREVIEW_BUDGETS : LOCAL_KEYS.BUDGETS, JSON.stringify(budgets));
        return;
    }
    if (budgets.length) {
        const { error } = await supabase.from('budgets').upsert(budgets, { onConflict: 'category' });
        if (error) throw error;
    }
    if (removed.length) {
        const { error } = await supabase.from('budgets').delete().in('category', removed);
        if (error) throw error;
        const { data, error: readError } = await supabase.from('budgets').select('category').in('category', removed);
        if (readError || data?.length) throw readError ?? new Error('还有预算未删除，请检查云端权限。');
    }
};

export const saveCategoriesToCloud = async (categories: CategoryItem[], removed: string[] = []) => {
    if (!isSupabaseConfigured()) {
        localStorage.setItem(isPhonePreview() ? PREVIEW_CATEGORIES : LOCAL_KEYS.CATEGORIES, JSON.stringify(categories));
        return;
    }
    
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
    if (removed.length) {
        const { error: deleteError } = await supabase.from('categories').delete().in('id', removed);
        if (deleteError) throw deleteError;
        const { data, error: readError } = await supabase.from('categories').select('id').in('id', removed);
        if (readError || data?.length) throw readError ?? new Error('还有分类未删除，请检查云端权限。');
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

export async function addImportedTransactionToLedger(transaction: Transaction): Promise<{
    transaction: Transaction;
    inserted: boolean;
}> {
    if (!isSupabaseConfigured()) {
        return writeLocalTransactions(() => {
            const { transactions } = fetchLocalData();
            const existing = transactions.find((item: Transaction) => item.id === transaction.id);
            if (existing) return { transaction: existing, inserted: false };
            const incomingIds = new Set(transaction.bill_source_ids ?? [transaction.id]);
            const overlap = transactions.find((item: Transaction) =>
                incomingIds.has(item.id) || item.bill_source_ids?.some(id => incomingIds.has(id)));
            if (overlap) {
                if (!transaction.bill_source_ids) return { transaction: overlap, inserted: false };
                throw { code: 'PT422' };
            }
            localStorage.setItem(LOCAL_KEYS.TRANSACTIONS, JSON.stringify([transaction, ...transactions]));
            return { transaction, inserted: true };
        });
    }

    const { data: inserted, error: insertError } = await supabase.from('transactions')
        .upsert(transaction, { onConflict: 'id', ignoreDuplicates: true })
        .select();
    if (insertError) throw insertError;
    if (inserted?.length) return { transaction: inserted[0] as Transaction, inserted: true };

    const { data: existing, error: readError } = await supabase.from('transactions')
        .select('*').eq('id', transaction.id).single();
    if (readError) throw readError;
    return { transaction: existing as Transaction, inserted: false };
}

export async function undoImportedTransactionFromLedger(transaction: Transaction): Promise<boolean> {
    const { id, userId, userName, date, amount, type, category, description, tags } = transaction;
    const originalFields = { userId, userName, date, amount, type, category, description };
    if (!isSupabaseConfigured()) {
        return writeLocalTransactions(() => {
            const { transactions } = fetchLocalData();
            const current = transactions.find((item: Transaction) => item.id === id);
            if (!current) return true;
            const unchanged = Object.entries(originalFields).every(([key, value]) => current[key as keyof typeof originalFields] === value)
                && JSON.stringify(current.tags) === JSON.stringify(tags);
            if (!unchanged) return false;
            localStorage.setItem(LOCAL_KEYS.TRANSACTIONS, JSON.stringify(transactions.filter((item: Transaction) => item.id !== id)));
            return true;
        });
    }

    const deleteUnchanged = supabase.from('transactions').delete()
        .match({ id, ...originalFields })
        .not('tags', 'is', null)
        .is(`tags->${tags.length}`, null);
    // PostgREST supports element filters for arrays, JSON and JSONB.
    for (const [index, tag] of tags.entries()) deleteUnchanged.eq(`tags->>${index}`, tag);
    const { data: deleted, error: deleteError } = await deleteUnchanged.select('id');
    if (deleteError) throw deleteError;
    if (deleted?.length) return true;

    const { data: current, error } = await supabase.from('transactions')
        .select('id').eq('id', id).maybeSingle();
    if (error) throw error;
    return !current;
}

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
