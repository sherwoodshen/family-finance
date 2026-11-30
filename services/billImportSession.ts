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

export async function readBillSession(memberId: string): Promise<BillSession | null> {
    const session = await runSessionRequest<BillSession | undefined>('readonly', store => store.get(memberId));
    return session ?? null;
}

export async function writeBillSession(memberId: string, session: BillSession): Promise<void> {
    await runSessionRequest('readwrite', store => store.put(session, memberId));
}
