import type { BillSession } from '../billImportTypes';

const STORE_NAME = 'sessions';

function openSessionDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('family-finance-bill-import', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            database.onversionchange = () => database.close();
            resolve(database);
        };
    });
}

async function runSessionRequest<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
    const database = await openSessionDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, mode);
            const request = run(transaction.objectStore(STORE_NAME));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error ?? request.error);
        });
    } finally {
        database.close();
    }
}

function toSessions(value: BillSession | BillSession[] | undefined): BillSession[] {
    if (Array.isArray(value)) return value;
    return value ? [{ ...value, id: value.id || 'legacy' }] : [];
}

export async function readBillSessions(memberId: string): Promise<BillSession[]> {
    const stored = await runSessionRequest<BillSession | BillSession[] | undefined>('readonly', store => store.get(memberId));
    return toSessions(stored);
}

export async function writeBillSession(memberId: string, session: BillSession): Promise<BillSession[]> {
    let pending: BillSession[] = [];
    await runSessionRequest('readwrite', store => {
        const request = store.get(memberId);
        request.onsuccess = () => {
            pending = toSessions(request.result).filter(batch => batch.id !== session.id && batch.items.some(item => item.decision === 'pending'));
            if (session.items.some(item => item.decision === 'pending')) pending.unshift(session);
            store.put(pending, memberId);
        };
        return request;
    });
    return pending;
}
