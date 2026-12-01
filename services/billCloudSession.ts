import type { BillSession } from '../billImportTypes';
import type { Transaction } from '../types';
import { createBillSyncClient, isSupabaseConfigured } from './supabaseClient';

export const billCloud = isSupabaseConfigured() ? createBillSyncClient() : null;
const table = 'bill_review_batches';

export class BillSyncConflict extends Error {
    constructor() { super('另一台设备已更新此账单，请返回列表并重新打开。'); }
}

export async function readCloudBills(memberId: string): Promise<BillSession[]> {
    if (!billCloud) throw new Error('未配置云同步。');
    const { data, error } = await billCloud.from(table)
        .select('payload, revision').eq('member_id', memberId)
        .eq('pending', true).order('updated_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(row => ({ ...row.payload, revision: row.revision }));
}

export async function checkCloudBill(memberId: string, session: BillSession) {
    if (!billCloud || session.revision === undefined) return;
    const { data, error } = await billCloud.from(table)
        .select('revision').eq('member_id', memberId).eq('id', session.id).maybeSingle();
    if (error) throw error;
    if (data?.revision !== session.revision) throw new BillSyncConflict();
}

export async function applyCloudReview(session: BillSession, itemIds: string[], action: 'save' | 'skip' | 'undo') {
    if (!billCloud || session.revision === undefined) throw new Error('云端账单尚未同步。');
    const { data, error } = await billCloud.rpc('apply_bill_review', {
        batch_id: session.id, expected_revision: session.revision, item_ids: itemIds, action,
    });
    if (error?.code === 'PT409') throw new BillSyncConflict();
    if (error) throw error;
    return data as { session: BillSession; transactions: Transaction[]; removed: string[] };
}

export async function saveCloudBill(memberId: string, session: BillSession): Promise<BillSession> {
    if (!billCloud) throw new Error('未配置云同步。');
    const { revision, ...payload } = session;
    const patch = {
        payload, revision: (revision ?? 0) + 1,
        pending: session.items.some(item => item.decision === 'pending'),
        updated_at: new Date().toISOString(),
    };
    const result = revision === undefined
        ? await billCloud.from(table).insert({ ...patch, id: session.id, member_id: memberId }).select('revision').single()
        : await billCloud.from(table).update(patch).eq('member_id', memberId)
            .eq('id', session.id).eq('revision', revision).select('revision').maybeSingle();
    if (result.error?.code === '23505' || (!result.error && !result.data)) throw new BillSyncConflict();
    if (result.error) throw result.error;
    return { ...payload, revision: result.data.revision };
}
