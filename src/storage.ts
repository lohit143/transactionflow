export type TransactionType = 'credit' | 'debit';
export type paymentModeType = 'cash' | 'online' | '';

export interface Transaction {
  uuid: string;
  date: string;
  time: string;
  amount: number;
  type: TransactionType;
  paymentMode: paymentModeType;
  counterparty: string;
  remarks: string;
  refId?: string;
  category?: string; // missing on entries saved before categories existed
}

export interface ConfigItem {
  key: string;
  value: unknown;
}

const DB_NAME = 'TransactionDB';
const DB_VERSION = 4;
const STORE_NAME = 'transactions';
const CONFIG_STORE_NAME = 'config';

const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    let blocked = false;
    request.onupgradeneeded = (event) => {
      if (blocked) return request.transaction!.abort();
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'uuid' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('time', 'time', { unique: false });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('paymentMode', 'paymentMode', { unique: false });
        store.createIndex('counterparty', 'counterparty', { unique: false });
        store.createIndex('remarks', 'remarks', { unique: false });
        store.createIndex('refId', 'refId', { unique: false });
      }

      if (!db.objectStoreNames.contains(CONFIG_STORE_NAME)) {
        db.createObjectStore(CONFIG_STORE_NAME, { keyPath: 'key' });
      }
      if (event.oldVersion < 4) {
        const shares = db.createObjectStore('shares', { keyPath: 'shareId' });
        shares.createIndex('sender', 'sender');
        shares.createIndex('recipient', 'recipient');
      }
      // Keep the original account's UUID store intact.
      if (event.oldVersion < 3) {
        const extra = db.createObjectStore(EXTRA_STORE, { keyPath: ['localAccountId', 'uuid'] });
        extra.createIndex('localAccountId', 'localAccountId');
      }
      if (event.oldVersion < 2) {
        const store = request.transaction!.objectStore(STORE_NAME);
        store.createIndex('localAccountId', 'localAccountId');
        const scan = store.openCursor();
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (!cursor) return;
          // Unknown historical timestamps stay unknown. Upgrade failures roll back
          // both the index and all row changes in the versionchange transaction.
          cursor.update({ ...cursor.value, localMeta: initialMeta(null), localAccountId: DEFAULT_ACCOUNT });
          cursor.continue();
        };
      }
    };

    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close older app tabs to upgrade storage.'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const connection = request.result;
      connection.onversionchange = () => connection.close();
      resolve(connection);
    };
  });
};

const EXTRA_STORE = 'accountTransactions';
const DEFAULT_ACCOUNT = 'local-default';

function initialMeta(timestamp: string | null) {
  return { createdAt: timestamp, updatedAt: timestamp, version: 1, syncStatus: 'local-only' as 'local-only' | 'synced' | 'pending' };
}

export type StoredTransaction = Transaction & {
  localAccountId: string;
  localMeta: ReturnType<typeof initialMeta> & { cloudVersion?: number; syncedRevision?: number; deleted?: boolean };
};

// Queue requests synchronously and report success only after commit.
async function run<T>(
  name: string, mode: IDBTransactionMode,
  queue: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const connection = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = connection.transaction(name, mode);
      tx.onabort = () => reject(tx.error ?? new Error('Storage operation aborted'));
      try {
        const result = queue(tx.objectStore(name));
        tx.oncomplete = () => resolve(result());
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    connection.close();
  }
}

export interface Account {
  id: string;
  email: string;
}

const accountKey = (email: string) => 'account:' + email.trim().toLowerCase();
const passwordKey = (id: string) => id === DEFAULT_ACCOUNT ? 'passwordHash' : 'passwordHash:' + id;
export const sessionKey = 'transactionFlow.session';
const digestKey = (id: string) => id === DEFAULT_ACCOUNT ? sessionKey : sessionKey + ':' + id;

function getConfig(key: string) {
  return run(CONFIG_STORE_NAME, 'readonly', store => {
    const request = store.get(key);
    return () => (request.result as ConfigItem | undefined)?.value;
  });
}

export function createAccount(email: string, hash: string, additional = false, unified = false) {
  const normalized = email.trim().toLowerCase();
  const account = { email: normalized, id: additional ? crypto.randomUUID() : DEFAULT_ACCOUNT };
  return run(CONFIG_STORE_NAME, 'readwrite', store => {
    if (!additional) {
      store.add({ key: 'email', value: normalized });
      store.add({ key: passwordKey(account.id), value: hash });
    } else {
      const primary = store.get('email');
      primary.onsuccess = () => {
        const original = primary.result?.value;
        if (typeof original !== 'string' || accountKey(original) === accountKey(normalized)) {
          store.transaction.abort();
          return;
        }
        store.add({ key: accountKey(normalized), value: account.id });
        store.add({ key: passwordKey(account.id), value: hash });
      };
    }
    if (unified) store.add({ key: 'setup:' + account.id, value: 'new' });
    return () => account;
  });
}

export async function findAccount(email?: string): Promise<Account | undefined> {
  const original = await getConfig('email');
  if (typeof original !== 'string') {
    if (await getConfig('passwordHash') !== undefined) throw new Error('Incomplete local account');
    return;
  }
  if (email === undefined || accountKey(original) === accountKey(email)) {
    return { id: DEFAULT_ACCOUNT, email: original };
  }
  const id = await getConfig(accountKey(email));
  if (typeof id === 'string') return { id, email: email.trim().toLowerCase() };
}

export const shareFields = {
  date: 'Date', time: 'Time', type: 'Type', amount: 'Amount',
  counterparty: 'Name', paymentMode: 'Payment mode', refId: 'Reference', remarks: 'Remarks',
};
export type ShareField = keyof typeof shareFields;
export type SharedRow = Partial<Pick<Transaction, ShareField>>;
export interface Share {
  shareId: string;
  sender: string;
  recipient: string;
  from: string;
  to: string;
  created: number;
  rows: SharedRow[];
}

// Use the same allowlist for the preview and stored snapshot. Never copy a whole row.
export function projectRow(row: Transaction, fields: ShareField[]): SharedRow {
  return Object.fromEntries(Object.keys(shareFields)
    .filter(field => fields.includes(field as ShareField))
    .map(field => [field, row[field as ShareField] ?? '']));
}

export function forAccount({ id, email }: Account) {
  const name = id === DEFAULT_ACCOUNT ? STORE_NAME : EXTRA_STORE;
  const key = (uuid: string) => id === DEFAULT_ACCOUNT ? uuid : [id, uuid];
  function localRow(row: Transaction): StoredTransaction {
    return { ...row, localAccountId: id, localMeta: initialMeta(new Date().toISOString()) };
  }

  function save(configKey: string, value: string) {
    return run(CONFIG_STORE_NAME, 'readwrite', store => {
      store.put({ key: configKey, value });
      return () => undefined;
    });
  }

  async function snapshotRows(selected: Transaction[], fields: ShareField[]) {
    const allowed = fields.filter(field => Object.keys(shareFields).includes(field));
    if (!selected.length || !allowed.length) {
      throw new Error('Select transactions and fields to share.');
    }
    const requests = await run(name, 'readonly', store => {
      const reads = selected.map(row => store.get(key(row.uuid)));
      return () => reads;
    });
    return requests.map(({ result }, index) => {
      if (!result || result.localMeta.deleted || result.localAccountId !== id ||
          allowed.some(field => (result[field] ?? '') !== (selected[index][field] ?? ''))) {
        throw new Error('Transactions changed. Reload and review your selection.');
      }
      return projectRow(result, allowed);
    });
  }

  return {
    snapshotRows,
    password: () => getConfig(passwordKey(id)),
    identity: async () => await getConfig('identity:' + id) ?? await getConfig('sync.local:' + id),
    saveIdentity: (uid: string) => save('identity:' + id, uid),
    setup: () => getConfig('setup:' + id),
    saveSetup: (value: 'verify' | 'connected') => save('setup:' + id, value),
    updatePassword: (hash: string) => save(passwordKey(id), hash),
    session: () => getConfig(digestKey(id)),
    saveSession: (digest: string) => save(digestKey(id), digest),

    // Reserve both directions atomically, including across tabs. No cloud call here.
    bindCloud(uid: string) {
      return run(CONFIG_STORE_NAME, 'readwrite', store => {
        const local = 'sync.local:' + id;
        const remote = 'sync.cloud:' + uid;
        const left = store.get(local);
        const right = store.get(remote);
        let matched = false;
        right.onsuccess = () => {
          if (!left.result && !right.result) {
            store.add({ key: local, value: uid });
            store.add({ key: remote, value: id });
            matched = true;
          } else {
            matched = left.result?.value === uid && right.result?.value === id;
          }
        };
        return () => matched;
      });
    },

    syncRows() {
      return run(name, 'readonly', store => {
        const request = store.index('localAccountId').getAll(id);
        return () => request.result as StoredTransaction[];
      });
    },

    // Compare the snapshot again inside the write transaction. Another tab may
    // have edited this UUID during the HTTP request.
    acceptSync(uuid: string, expected: StoredTransaction | undefined, row: Transaction | null, cloudVersion: number) {
      return run(name, 'readwrite', store => {
        const read = store.get(key(uuid));
        let applied = false;
        read.onsuccess = () => {
          const previous: StoredTransaction | undefined = read.result;
          if (JSON.stringify(previous) !== JSON.stringify(expected)) return;
          if (!row) {
            store.delete(key(uuid));
          } else {
            const meta = previous?.localMeta ?? initialMeta(null);
            const version = meta.version + 1;
            store.put({ ...row, uuid, localAccountId: id, localMeta: {
              ...meta, syncStatus: 'synced', version, syncedRevision: version, cloudVersion, deleted: false,
              updatedAt: new Date().toISOString(),
            } });
          }
          applied = true;
        };
        return () => applied;
      });
    },

    async listShareableAccounts(): Promise<string[]> {
      const items = await run(CONFIG_STORE_NAME, 'readonly', store => {
        const request = store.getAll();
        return () => request.result as ConfigItem[];
      });
      const emails: string[] = [];
      for (const item of items) {
        if (item.key === 'email' && typeof item.value === 'string' && id !== DEFAULT_ACCOUNT) {
          emails.push(item.value);
        } else if (item.key.startsWith('account:') && typeof item.value === 'string' && item.value !== id) {
          emails.push(item.key.slice('account:'.length));
        }
      }
      return emails.sort();
    },

    async share(address: string | string[], selected: Transaction[], fields: ShareField[]) {
      const addresses = Array.isArray(address) ? address : [address];
      const unique = [...new Set(addresses.map(value => value.trim().toLowerCase()))];
      if (!unique.length || unique.length > 20) throw new Error('Choose 1 to 20 recipients.');
      const recipients = await Promise.all(unique.map(async value => {
        const recipient = value && await findAccount(value);
        if (!recipient) throw new Error('Check the local account email for ' + value);
        if (recipient.id === id) throw new Error('You cannot share transactions with your own account.');
        return recipient;
      }));
      const rows = await snapshotRows(selected, fields);
      const created = Date.now();
      return run('shares', 'readwrite', store => {
        for (const recipient of recipients) {
          const snapshot: Share = {
            shareId: crypto.randomUUID(), sender: id, recipient: recipient.id,
            from: email, to: recipient.email, created, rows,
          };
          store.add(snapshot);
        }
        return () => undefined;
      });
    },

    listShares(direction: 'sender' | 'recipient') {
      return run('shares', 'readonly', store => {
        const read = store.index(direction).getAll(id);
        return () => (read.result as Share[]).sort((a, b) => b.created - a.created);
      });
    },

    revoke(shareId: string) {
      return run('shares', 'readwrite', store => {
        const read = store.get(shareId);
        read.onsuccess = () => {
          if (read.result?.sender !== id) return store.transaction.abort();
          store.delete(shareId);
        };
        return () => undefined;
      });
    },

    addTransaction(row: Transaction) {
      return run(name, 'readwrite', store => {
        store.add(localRow(row));
        return () => undefined;
      });
    },

    async restoreBackup(rows: Transaction[], preview: boolean) {
      // Serialize with manual/auto sync. Recheck in the write transaction even after preview.
      const restore = async () => {
        const uid = await getConfig('sync.local:' + id)
        if (!preview && uid && localStorage.getItem('transactionFlow.auto.' + id + '.' + uid) === 'on') {
          throw new Error('auto-enabled')
        }
        return run(name, preview ? 'readonly' : 'readwrite', store => {
          const counts = { added: 0, existing: 0, pending: 0 }
          for (const row of rows) {
            const read = store.get(key(row.uuid))
            read.onsuccess = () => {
              const previous: StoredTransaction | undefined = read.result
              if (previous) {
                if (previous.localMeta.deleted) counts.pending++
                else counts.existing++
                return
              }
              if (!preview) store.add(localRow(row))
              counts.added++
            }
          }
          return () => counts
        })
      }
      return !preview && navigator.locks
        ? navigator.locks.request('transactionFlow.sync.' + id, restore)
        : restore()
    },

    importTransactions(rows: Transaction[], expected?: StoredTransaction[]) {
      // Compare and write in one transaction so sync cannot invalidate a reviewed choice.
      const unique = new Map(rows.map(row => [row.uuid, row]));
      return run(name, 'readwrite', store => {
        if (expected) {
          const current = store.index('localAccountId').getAll(id);
          current.onsuccess = () => {
            if (JSON.stringify(current.result) !== JSON.stringify(expected)) store.transaction.abort();
          };
        }
        for (const row of unique.values()) {
          const read = store.get(key(row.uuid));
          read.onsuccess = () => {
            const previous: StoredTransaction | undefined = read.result;
            if (!previous) {
              store.add(localRow(row));
              return;
            }
            if (previous.localAccountId !== id) {
              store.transaction.abort();
              return;
            }
            const meta = previous.localMeta;
            store.put({
              ...previous, ...row, localAccountId: id,
              localMeta: { ...meta, syncStatus: meta.cloudVersion ? 'pending' : 'local-only', deleted: false, updatedAt: new Date().toISOString(), version: meta.version + 1 },
            });
          };
        }
        return () => undefined;
      });
    },

    getAllTransactions() {
      return run(name, 'readonly', store => {
        const request = store.index('localAccountId').getAll(id);
        return () => (request.result as StoredTransaction[]).filter(row => !row.localMeta.deleted);
      });
    },

    deleteTransaction(uuid: string) {
      return run(name, 'readwrite', store => {
        const read = store.get(key(uuid));
        read.onsuccess = () => {
          const previous: StoredTransaction | undefined = read.result;
          if (!previous || previous.localAccountId !== id) return;
          if (!previous.localMeta.cloudVersion) {
            store.delete(key(uuid));
            return;
          }
          // Keep only a deletion marker for records already sent to the cloud.
          store.put({ uuid, localAccountId: id, localMeta: {
            ...previous.localMeta, syncStatus: 'pending', deleted: true, version: previous.localMeta.version + 1,
          } });
        };
        return () => undefined;
      });
    },
  };
}
