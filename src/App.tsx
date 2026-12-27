import React, { useState, useMemo, useLayoutEffect, useEffect, useRef, useCallback, type ReactNode } from 'react';

import { flushSync } from 'react-dom';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { v4 as uuidv4 } from 'uuid';
import { Mail, LockKeyhole, HardDrive, Ellipsis, CalendarDays, Clock3, ChevronDown, ArrowDown, ArrowUp, ArrowUpDown, Banknote, Smartphone, Check, Plus, SlidersHorizontal, Wallet, Trash2, Sun, Moon, Upload, Download, Search, X, ArrowRight, LogOut, Eye, EyeOff, FileText, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import Papa from 'papaparse';

export type TransactionType = 'credit' | 'debit';
export type paymentModeType = 'cash' | 'online' | '';
export type DBValue = Transaction | ConfigItem;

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
}

export interface ConfigItem {
  key: string;
  value: unknown;
}

export interface TransactionFormProps {
  onAddTransaction: (tx: Transaction) => Promise<void>;
  onDismiss: () => void;
  counterpartys: string[];
}

export interface TooltipProps {
  text: string;
  children: ReactNode;
}

export interface SummaryWidgetProps {
  transactions: Transaction[];
}

export interface FormData {
  date: string;
  time: string;
  amount: number | string; // form input always provides string
  counterparty: string; // This will be mapped to 'counterparty'
  remarks: string;
  refId?: string;
  type: 'debit' | 'credit';
  paymentMode: paymentModeType;
}

export interface Filters {
  startDate: string;
  endDate: string;
  type: 'all' | 'credit' | 'debit';
  paymentMode: 'cash' | 'online' | 'all';
  searchTerm: string;
}

export interface FilterControlsProps {
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  resultCount: number;
  onExportCSV: () => void;
  onExportPDF: () => Promise<void>;
  onImportCSV: (file: File) => void;
}

export interface TransactionListProps {
  transactions: Transaction[];
  loading: boolean;
  onDeleteCompleted: (deletedUuid: string) => void;
}

// types.ts or directly above the component
export interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<boolean>;
  onSetPassword: (email: string, newPassword: string) => Promise<void>;
  hasPassword: boolean;
  isDarkMode: boolean;
  toggleDarkMode: React.MouseEventHandler<HTMLButtonElement>;
}

export interface ConfirmModalProps {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  isOpen: boolean;
}

// --- Database Utility (IndexedDB) ---
const DB_NAME = 'TransactionDB';
const DB_VERSION = 1;
const STORE_NAME = 'transactions';
const CONFIG_STORE_NAME = 'config';

const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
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
    };

    request.onsuccess = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      resolve(db);
    };

    request.onerror = (event) => {
      reject((event.target as IDBOpenDBRequest).error);
    };
  });
};

const db = {
  async get<T = DBValue>(storeName: string, key: string): Promise<T | undefined> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = (event) => reject((event.target as IDBRequest).error);
    });
  },

  async set<T = DBValue>(storeName: string, value: T): Promise<IDBValidKey> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.put(value);
      request.onsuccess = () => resolve(request.result);
      request.onerror = (event) => reject((event.target as IDBRequest).error);
    });
  },

  async addTransaction(tx: Transaction): Promise<IDBValidKey> {
    return this.set<Transaction>(STORE_NAME, tx);
  },

  async getAllTransactions(): Promise<Transaction[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result as Transaction[]);
      request.onerror = (event) => reject((event.target as IDBRequest).error);
    });
  },

  async deleteTransaction(uuid: string): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.delete(uuid);
      request.onsuccess = () => resolve();
      request.onerror = (event) => reject((event.target as IDBRequest).error);
    });
  },
};

// --- Helper Functions ---
const formatDate = (date: string | number | Date) => {
  if (!date) return '';
  const d = new Date(date);
  return d.toISOString().split('T')[0];
};

function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), twoDigits(date.getMonth() + 1), twoDigits(date.getDate())].join('-');
}

function twoDigits(n: number) {
  return String(n).padStart(2, '0');
}

function displayTime(time: string) {
  const match = /^(\d{1,2}):([0-5]\d)(?::\d{2})?$/.exec(time);
  if (!match || Number(match[1]) > 23) return time;
  const hour = Number(match[1]);
  return (hour % 12 || 12) + ':' + match[2] + (hour >= 12 ? ' PM' : ' AM');
}

const formatCurrentTime = () => {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
}

const formatCurrency = (amount: number | bigint) => {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);
};

// --- Components ---

const Tooltip: React.FC<TooltipProps> = ({ text, children }) => (
  <div className="relative group flex items-center">
    {children}
    <div className="absolute right-0 top-full mt-2 w-max bg-gray-700 text-white text-xs rounded py-1 px-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
      {text}
    </div>
  </div>
);

const ConfirmModal: React.FC<ConfirmModalProps> = ({ isOpen, message, onConfirm, onCancel }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm bg-opacity-50">
      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 max-w-sm w-full shadow-2xl">
        <div className='flex justify-center mb-4 gap-4'>
          <svg className='size-10 text-amber-600' viewBox="0 0 512 512" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink">
            <g id="Page-1" stroke="none" stroke-width="1" fill="none" fillRule="evenodd">
              <g id="add" fill="currentColor" transform="translate(32.000000, 42.666667)">
                <path d="M246.312928,5.62892705 C252.927596,9.40873724 258.409564,14.8907053 262.189374,21.5053731 L444.667042,340.84129 C456.358134,361.300701 449.250007,387.363834 428.790595,399.054926 C422.34376,402.738832 415.04715,404.676552 407.622001,404.676552 L42.6666667,404.676552 C19.1025173,404.676552 7.10542736e-15,385.574034 7.10542736e-15,362.009885 C7.10542736e-15,354.584736 1.93772021,347.288125 5.62162594,340.84129 L188.099293,21.5053731 C199.790385,1.04596203 225.853517,-6.06216498 246.312928,5.62892705 Z M224,272 C208.761905,272 197.333333,283.264 197.333333,298.282667 C197.333333,313.984 208.415584,325.248 224,325.248 C239.238095,325.248 250.666667,313.984 250.666667,298.624 C250.666667,283.264 239.238095,272 224,272 Z M245.333333,106.666667 L202.666667,106.666667 L202.666667,234.666667 L245.333333,234.666667 L245.333333,106.666667 Z" id="Combined-Shape">

                </path>
              </g>
            </g>
          </svg>
          <p className="text-gray-900 dark:text-gray-100 mb-6">{message}</p>
        </div>
        <div className="flex space-x-2">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-gray-300 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-400 dark:hover:bg-gray-600 transition font-semibold"
          >
            No, Cancel
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 flex gap-1 items-center justify-center px-4 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 transition font-semibold"
          >
            Yes, Delete
          </button>
        </div>
      </div>
    </div>
  );
};

function FlowLines() {
  return (
        <svg aria-hidden="true" viewBox="0 0 200 160" preserveAspectRatio="none">
          {Array.from({length:24}, (_, i) => <path key={i} d={`M0 ${185+i*3} C100 ${160-i*6} 115 ${200-i*8} 220 ${-15+i*5}`}/>)}
        </svg>
  );
}

function RollingAmount({ value }: { value: number }) {
  const formatted = formatCurrency(value);
  return (
    <strong className="rolling">
      <span className="sr-only">{formatted}</span>
      <bdi aria-hidden="true">
        {Array.from(formatted, (char, i) => /[0-9]/.test(char) ? (
          <i key={formatted.length - i} className="digit">
            <i style={{ transform: 'translateY(-' + char + '0%)' }}>0123456789</i>
          </i>
        ) : char)}
      </bdi>
    </strong>
  );
}

const SummaryWidget: React.FC<SummaryWidgetProps> = ({ transactions }) => {
  const summary = transactions.reduce(
    (acc, tx) => {
      if (tx.type === 'credit') {
        acc.credit += tx.amount;
      } else {
        acc.debit += tx.amount;
      }
      return acc;
    },
    { credit: 0, debit: 0 }
  );

  const totalAmount = summary.credit - summary.debit;
  return (
    <section className="totals" aria-label="Transaction summary">
      <div className="balance">
        <FlowLines/>
        <span><Wallet size={18}/>Net balance</span><RollingAmount value={totalAmount}/>
      </div>
      <div><span><Direction debit={false}/>Total credit</span><RollingAmount value={summary.credit}/></div>
      <div><span><Direction debit/>Total debit</span><RollingAmount value={summary.debit}/></div>
    </section>
  );
};

function Direction({debit}: {debit: boolean}) {
  return <span className={debit ? 'direction paid' : 'direction received'}>
    {debit ? <ArrowUpRight size={18}/> : <ArrowDownLeft size={18}/>}
  </span>;
}

const TransactionForm: React.FC<TransactionFormProps> = ({ onAddTransaction, counterpartys, onDismiss }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('#amount')?.focus({ preventScroll: true });
  }, []);

  const dismiss = async () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.classList.contains('leaving')) return;
    dialog.classList.add('leaving');
    await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
    dialog.close();
    onDismiss();
  };

  const { register, handleSubmit, watch, setValue, clearErrors, formState: { errors, isSubmitting } } = useForm<FormData>({
    defaultValues: {
      date: localDay(),
      type: 'debit',
      paymentMode: '',
      time: formatCurrentTime(),
      counterparty: '',
    }
  });

  const date = watch('date');
  const [hour, minute] = watch('time').split(':').map(Number);
  const updateTime = (h: number, m: number) =>
    setValue('time', twoDigits(h) + ':' + twoDigits(m), { shouldDirty: true });

  const [showExtras, setShowExtras] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const shakeTimeoutRef = useRef<number | null>(null);
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const userInputWrapperRef = useRef<HTMLDivElement>(null);
  const userDropdownRef = useRef<HTMLDivElement>(null);

  // Watch paymentMode, type, and counterparty to react to changes
  const paymentMode = watch('paymentMode');
  const transactionType = watch('type');
  const counterpartyValue = watch('counterparty') || '';

  const cleanedUsers = Array.from(
    new Set(counterpartys.map((cp) => cp.trim()).filter(Boolean))
  );
  const filteredUsers = cleanedUsers.filter((cp) =>
    cp.toLowerCase().includes(counterpartyValue.trim().toLowerCase())
  );

  const userLabel =
    transactionType === 'debit'
      ? 'Paid to'
      : transactionType === 'credit'
        ? 'Received from'
        : 'Paid to / Received from';

  useEffect(() => {
    if (!isUserDropdownOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        userInputWrapperRef.current?.contains(target) ||
        userDropdownRef.current?.contains(target)
      ) {
        return;
      }
      setIsUserDropdownOpen(false);
      setHighlightedIndex(-1);
    };

    document.addEventListener('mousedown', handleClickOutside);

    return () => {

      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isUserDropdownOpen]);

  useEffect(() => {
    clearErrors('refId');
  }, [clearErrors]);

  useEffect(() => {
    return () => {
      if (shakeTimeoutRef.current) {
        window.clearTimeout(shakeTimeoutRef.current);
      }
    };
  }, []);

  const triggerShake = () => {
    if (shakeTimeoutRef.current) {
      window.clearTimeout(shakeTimeoutRef.current);
    }
    setIsShaking(false);
    requestAnimationFrame(() => {
      setIsShaking(true);
      shakeTimeoutRef.current = window.setTimeout(() => {
        setIsShaking(false);
      }, 450);
    });
  };

  const getInputClass = (hasError: boolean) =>
    `w-full px-2.5 py-1.5 text-sm rounded-lg text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 border focus:outline-none focus:ring-0 transition-colors ${
      hasError
        ? 'border-red-500 dark:border-red-500 focus:border-red-500 focus:ring-red-500 bg-red-50/40 dark:bg-red-950/20'
        : 'bg-transparent border-gray-300 dark:border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'
    } ${hasError && isShaking ? 'animate-shake' : ''}`;

  const renderRadioGroup = (
    name: 'type',
    selectedValue: string,
    requiredMessage: string,
    options: { value: string; label: string }[],
    errorMessage?: string
  ) => (
    <div className="choices">
      {options.map(({value, label}) => {
        const Icon = {debit: ArrowUpRight, credit: ArrowDownLeft, cash: Banknote, online: Smartphone}[value] ?? Wallet;
        return (
          <label key={value} className={selectedValue === value ? 'chosen' : ''}>
            <input className="sr-only" type="radio" value={value} {...register(name, { required: requiredMessage })}/>
            <Icon size={18}/>{label}
          </label>
        );
      })}
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </div>
  );

  const counterpartyField = register('counterparty');

  const [notice, setNotice] = useState('');
  const onSubmit: SubmitHandler<FormData> = async (data) => {
    const newTransaction: Transaction = {
      uuid: uuidv4(),
      date: data.date,
      time: data.time,
      amount: typeof data.amount === 'string' ? parseFloat(data.amount) : data.amount,
      type: data.type,
      paymentMode: data.paymentMode,
      counterparty: data.counterparty?.trim() || '',
      remarks: data.remarks?.trim() || '',
      refId: data.refId?.trim() || undefined,
    };

    try {
      await onAddTransaction(newTransaction);

      setIsUserDropdownOpen(false);
    } catch {
      setNotice('Could not save. Please try again.');
      return;
    }

    await dismiss();
  };

  return (
    <dialog ref={dialogRef} className="new-dialog" aria-labelledby="new-heading"
      onCancel={event => { event.preventDefault(); if (!isSubmitting) dismiss(); }}
      onClick={event => {
        if (event.target === event.currentTarget && !isSubmitting) dismiss();
      }}>
      <div className="dialog-heading">
        <h2 id="new-heading">New transaction</h2>
        <button type="button" aria-label="Close dialog" disabled={isSubmitting} onClick={dismiss}><X size={20}/></button>
      </div>
    <form className="transaction-form" onSubmit={handleSubmit(onSubmit, triggerShake)}
      onChange={() => setNotice('')} noValidate>
      <div className="fields essentials">
        <div>
          <label htmlFor="amount">Amount</label>
          <div className="money-field">
            <span aria-hidden="true">₹</span>
            <input id="amount" inputMode="decimal" aria-invalid={!!errors.amount}
              aria-describedby={errors.amount ? 'amount-error' : undefined}
                type="number"
                step="0.01"
                {...register('amount', {
                  required: 'Amount is required',
                  valueAsNumber: true,
                  validate: (value) => {
                    const num = Number(value);
                    if (Number.isNaN(num)) return 'Amount is required';
                    if (num <= 0) return 'Amount must be greater than 0';
                    return true;
                  },
                })}
                placeholder="0.00"
                className={getInputClass(Boolean(errors.amount))}
              />
          </div>
          {errors.amount && <p id="amount-error" role="alert">{errors.amount.message}</p>}
        </div>
        <fieldset>
          <legend>Transaction type</legend>
              {renderRadioGroup(
                'type',
                transactionType,
                'Transaction type is required',
                [
                  { value: 'debit', label: 'Debit' },
                  { value: 'credit', label: 'Credit' },
                ],
                errors.type?.message
              )}
        </fieldset>
        <div className="date-time">
          <div>
            <div className="picker-title">
              <label htmlFor="date">Date</label>
              {[0, -1].map(offset => (
                <button key={offset} type="button" aria-pressed={date === localDay(offset)}
                  onClick={() => setValue('date', localDay(offset), { shouldDirty: true, shouldValidate: true })}>
                  {offset === 0 ? 'Today' : 'Yesterday'}
                </button>
              ))}
            </div>
            <div className="date-box">
              <CalendarDays size={18} aria-hidden="true"/>
              <input id="date" type="date" {...register('date', { required: 'Date is required' })}
                aria-invalid={!!errors.date} className={getInputClass(Boolean(errors.date))}
                onClick={event => event.currentTarget.showPicker?.()}/>
            </div>
            {errors.date && <p role="alert">{errors.date.message}</p>}
          </div>
          <div>
            <div className="picker-title">
              <label htmlFor="time">Time</label>
              <button type="button" onClick={() => setValue('time', formatCurrentTime(), { shouldDirty: true })}>Now</button>
            </div>
            <div className="clock-box" role="group" aria-label="Transaction time">
              <Clock3 size={18} aria-hidden="true"/>
              <select id="time" aria-label="Hour" value={hour % 12 || 12}
                onChange={e => updateTime(Number(e.target.value) % 12 + (hour >= 12 ? 12 : 0), minute)}>
                {Array.from({length: 12}, (_, i) => <option key={i} value={i + 1}>{twoDigits(i + 1)}</option>)}
              </select>
              <span>:</span>
              <select aria-label="Minute" value={minute} onChange={e => updateTime(hour, Number(e.target.value))}>
                {Array.from({length: 60}, (_, i) => <option key={i} value={i}>{twoDigits(i)}</option>)}
              </select>
              {['AM', 'PM'].map((period, i) => (
                <button key={period} type="button" aria-pressed={Math.floor(hour / 12) === i}
                  onClick={() => updateTime(hour % 12 + i * 12, minute)}>{period}</button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <button type="button" className="extras-toggle" aria-expanded={showExtras} aria-controls="optional-fields"
        onClick={() => setShowExtras(open => !open)}>
        Optional details <ChevronDown size={16}/>
      </button>
      <div id="optional-fields" className="fields extra">
        <fieldset>
          <legend>Payment mode <small>(optional)</small></legend>
          <div className="choices">
            {(['cash', 'online'] as const).map(mode => (
              <button key={mode} type="button" aria-pressed={paymentMode === mode}
                className={paymentMode === mode ? 'chosen' : ''}
                onClick={() => setValue('paymentMode', paymentMode === mode ? '' : mode, { shouldDirty: true })}>
                {mode === 'cash' ? <><Banknote size={18}/>Cash</> : <><Smartphone size={18}/>Online</>}
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="party">{userLabel} <small>(optional)</small></label>
            <div ref={userInputWrapperRef} className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="party" type="text"
                autoComplete="off"
                {...counterpartyField}
                onFocus={() => {

                  setIsUserDropdownOpen(true);
                  setHighlightedIndex(-1);
                }}
                onChange={(e) => {
                  counterpartyField.onChange(e);

                  setIsUserDropdownOpen(true);
                  setHighlightedIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Tab") setIsUserDropdownOpen(false);
                  if (!isUserDropdownOpen || filteredUsers.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedIndex((prev) => (prev + 1) % filteredUsers.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedIndex((prev) => (prev <= 0 ? filteredUsers.length - 1 : prev - 1));
                  } else if (e.key === 'Enter' && highlightedIndex >= 0) {
                    e.preventDefault();
                    setValue('counterparty', filteredUsers[highlightedIndex], { shouldDirty: true });
                    setIsUserDropdownOpen(false);
                    setHighlightedIndex(-1);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setIsUserDropdownOpen(false);
                    setHighlightedIndex(-1);
                  }
                }}
                placeholder="Search or enter a name"
                className={`${getInputClass(false)} pl-8 pr-8`}
              />
              {counterpartyValue && (
                <button
                  type="button"
                  onClick={() => {
                    setValue('counterparty', '', { shouldDirty: true });
                    setHighlightedIndex(-1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  aria-label="Clear user"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

            {isUserDropdownOpen &&
              filteredUsers.length > 0 &&
              (
                <div ref={userDropdownRef}
                  className="absolute inset-x-0 top-full mt-1 z-10 max-h-40 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1">
                  {filteredUsers.map((user, idx) => (
                    <button
                      key={user}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setValue('counterparty', user, { shouldDirty: true });
                        setIsUserDropdownOpen(false);
                        setHighlightedIndex(-1);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-sm transition-colors ${
                        idx === highlightedIndex || counterpartyValue === user
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium'
                          : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/70'
                      }`}
                    >
                      {user}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        <div>
          <label htmlFor="reference">Reference ID <small>(optional)</small></label>
          <input id="reference" {...register('refId')} placeholder="e.g. INV-12345" className={getInputClass(false)}/>
        </div>
        <div>
          <label htmlFor="remarks">Remarks <small>(optional)</small></label>
          <textarea id="remarks" rows={2} {...register('remarks')} placeholder="What was this transaction for?" className={getInputClass(false)}/>
        </div>
      </div>
      <footer>
        <span role="status">{notice}</span>
        <button type="submit" disabled={isSubmitting}><Check size={18}/>{isSubmitting ? 'Saving…' : 'Save transaction'}</button>
      </footer>
    </form>
    </dialog>
  );
};

const FilterControls: React.FC<FilterControlsProps> = ({
  filters,
  setFilters,
  resultCount,
  onExportCSV,
  onExportPDF,
  onImportCSV,
}) => {
  const importInputRef = useRef<HTMLInputElement>(null);

  const update = (patch: Partial<Filters>) => setFilters(prev => ({ ...prev, ...patch }));

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportCSV(file);
      e.target.value = ''; // reset file selection for repeated imports
    }
  };
  const files = useRef<HTMLDivElement>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const closeFiles = () => setFilesOpen(false);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!files.current?.contains(event.target as Node)) closeFiles();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { startDate, endDate, type, paymentMode, searchTerm } = filters;
  const today = localDay();
  const ranges = [
    { label: 'All dates', start: '', end: '' },
    { label: 'Today', start: today, end: today },
    { label: 'Yesterday', start: localDay(-1), end: localDay(-1) },
    { label: 'Last 7 days', start: localDay(-6), end: today },
    { label: 'This month', start: today.slice(0, 8) + '01', end: today },
  ];
  const range = ranges.find(item => item.start === startDate && item.end === endDate);
  const invalid = Boolean(startDate && endDate && startDate > endDate);
  const active: { label: string; clear: Partial<Filters> }[] = [];
  if (startDate || endDate) {
    const label = range?.label || [startDate && 'From ' + displayDate(startDate), endDate && 'To ' + displayDate(endDate)].filter(Boolean).join(' · ');
    active.push({ label, clear: { startDate: '', endDate: '' } });
  }
  if (type !== 'all') active.push({ label: type === 'credit' ? 'Credit' : 'Debit', clear: { type: 'all' } });
  if (paymentMode !== 'all') active.push({ label: paymentMode === 'cash' ? 'Cash' : 'Online', clear: { paymentMode: 'all' } });

  return (
    <div className="tools">
      <div className="toolbar">
        <label className="lookup">
          <Search size={18}/>
          <input type="search" name="searchTerm" aria-label="Search transactions by name, reference or remarks"
            placeholder="Search" title="Search by name, ID or remarks" value={searchTerm} onChange={e => update({searchTerm: e.target.value})}/>
        </label>
        <button className="filter-toggle" aria-expanded={expanded} aria-controls="filter-panel" onClick={() => setExpanded(!expanded)}>
          <SlidersHorizontal size={16}/>Filters
          {active.length > 0 && <b>{active.length}</b>}<ChevronDown size={15}/>
        </button>
        <input type="file" accept=".csv" hidden ref={importInputRef} onChange={handleFileImport}/>
        <div className="file-actions" ref={files}
          onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeFiles(); }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              closeFiles();
              files.current?.querySelector('button')?.focus();
            }
          }}>
          <button type="button" className="file-trigger" aria-expanded={filesOpen}
            onClick={() => setFilesOpen(open => !open)}
            aria-label="Import or export transactions" title="Import or export transactions">
            <Ellipsis size={19}/><span>Import / Export</span>
          </button>
          {filesOpen && <div className="file-list">
            <button onClick={() => { closeFiles(); importInputRef.current?.click(); }}><Upload size={16}/>Import CSV</button>
            <button disabled={invalid} onClick={() => { closeFiles(); onExportCSV(); }}><Download size={16}/>Export CSV</button>
            <button disabled={exporting || invalid} aria-busy={exporting}
              onClick={async () => {
                setExporting(true);
                try { await onExportPDF(); } finally { setExporting(false); closeFiles(); }
              }}>
              <FileText size={16}/>{exporting ? 'Saving…' : 'Export PDF'}
            </button>
          </div>}
        </div>
      </div>
      <div id="filter-panel" hidden={!expanded}>
        <div className="criteria">
          <div className="range-options" role="group" aria-label="Date range">
            <CalendarDays size={17}/>
            {ranges.map(item => (
              <button key={item.label} aria-pressed={range === item}
                onClick={() => update({ startDate: item.start, endDate: item.end })}>{item.label}</button>
            ))}
          </div>
          <label>From<input type="date" name="startDate" value={startDate} max={endDate || undefined}
            onChange={e => update({startDate: e.target.value})}/></label>
          <label>To<input type="date" name="endDate" value={endDate} min={startDate || undefined}
            aria-invalid={invalid} onChange={e => update({endDate: e.target.value})}/></label>
          <fieldset><legend>Transaction type</legend>
            <div className="filter-options">
              {(['all','credit','debit'] as const).map(value => (
                <button key={value} aria-pressed={type === value} onClick={() => update({type: value})}>{value}</button>
              ))}
            </div>
          </fieldset>
          <fieldset><legend>Payment mode</legend>
            <div className="filter-options">
              {(['all','cash','online'] as const).map(value => (
                <button key={value} aria-pressed={paymentMode === value} onClick={() => update({paymentMode: value})}>{value}</button>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
      {invalid && <p role="alert">Choose an end date on or after the start date.</p>}
      {Boolean(active.length || searchTerm) && <div className="applied">
        <span role="status">{resultCount} {resultCount === 1 ? 'result' : 'results'}</span>
        {active.map(item => <button key={item.label} aria-label={'Remove ' + item.label}
          onClick={() => update(item.clear)}>{item.label}<X size={14}/></button>)}
        <button className="reset" onClick={() => update({startDate:'', endDate:'', type:'all', paymentMode:'all', searchTerm:''})}>Clear all</button>
      </div>}
    </div>
  );
};

const ledgerDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : ledgerDate.format(date);
}

const TransactionList: React.FC<TransactionListProps> = ({ transactions, loading, onDeleteCompleted }) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sort, setSort] = useState<{ field: 'date' | 'amount'; descending: boolean }>({
    field: 'date', descending: true,
  });
  const ordered = useMemo(() => [...transactions].sort((a, b) => {
    const difference = sort.field === 'amount'
      ? a.amount - b.amount
      : (a.date + a.time).localeCompare(b.date + b.time);
    return sort.descending ? -difference : difference;
  }), [transactions, sort]);

  function sortControl(field: 'date' | 'amount', label: string) {
    const active = sort.field === field;
    const Icon = !active ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
    return (
      <button type="button" className={active ? 'sorted' : ''}
        aria-label={`Sort by ${field} ${active && sort.descending ? 'ascending' : 'descending'}`}
        onClick={() => setSort({ field, descending: !active || !sort.descending })}>
        {label}<Icon size={14}/>
      </button>
    );
  }

  const [visibleCount, setVisibleCount] = useState(15);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const deleting = useRef(false);
  const rows = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const previous = positions.current;
    const next = new Map<string, number>();
    const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let enteringRows = 0;
    rows.current?.querySelectorAll<HTMLElement>('[data-row]').forEach(row => {
      const id = row.dataset.row!;
      const top = row.offsetTop;
      next.set(id, top);
      if (!motion) return;
      const before = previous.get(id);
      if (before === top) return;
      const entering = before === undefined;
      const offset = entering ? 15 : before - top;
      // Stagger only newly inserted rows, restarting for each load-more batch.
      const order = entering ? enteringRows++ : 0;
      const delay = Math.min(order, 6) * 110 + Math.max(0, order - 6) * 40;
      row.animate([
        { transform: 'translateY(' + offset + 'px)', opacity: before === undefined ? 0 : 1 },
        { transform: 'translateY(0)', opacity: 1 }
      ], {
        duration: entering ? 440 : 260, delay,
        easing: 'cubic-bezier(.22,.75,.2,1)', fill: 'backwards'
      });
    });
    positions.current = next;
  }, [ordered, visibleCount, loading, expandedId]);

  const observer = useRef<IntersectionObserver | null>(null);

  const lastTransactionElementRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (loading) return;
      if (observer.current) observer.current.disconnect();
      observer.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && visibleCount < transactions.length) {
          setVisibleCount((prev) => prev + 15);
        }
      });
      if (node) observer.current.observe(node);
    },
    [loading, visibleCount, transactions.length]
  );

  // Instead of deleting immediately, open the confirmation modal
  const confirmDelete = (uuid: string) => {
    setSelectedId(uuid);
    setIsConfirmOpen(true);
  };

  // Called when user confirms deletion in modal
  const handleDeleteConfirmed = async () => {
    if (!selectedId || deleting.current) return;
    deleting.current = true;
    try {
      await db.deleteTransaction(selectedId);
      setIsConfirmOpen(false);
      const row = rows.current?.querySelector<HTMLElement>('[data-row="' + CSS.escape(selectedId) + '"]');
      if (row && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await row.animate(
          [{ opacity: 1 }, { opacity: 0, transform: 'translateX(12px)' }],
          { duration: 150, easing: 'ease-in', fill: 'forwards' }
        ).finished.catch(() => {});
      }
      setExpandedId(null);
      onDeleteCompleted(selectedId);
      setSelectedId(null);
    } catch (error) {
      console.error("Failed to delete transaction:", error);
      alert('Could not delete the transaction. Please try again.');
      setIsConfirmOpen(false);
      setSelectedId(null);
    } finally {
      deleting.current = false;
    }
  };

  const cancelDelete = () => {
    if (deleting.current) return;
    setIsConfirmOpen(false);
    setSelectedId(null);
  };

  if (loading) {
    return (
      <div className="list-placeholder" role="status">
        <span className="sr-only">Loading transactions…</span>
        {[0, 1, 2, 3].map(index => (
          <div key={index} aria-hidden="true"><i/><i/><i/></div>
        ))}
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="text-center p-6 bg-white dark:bg-gray-800 rounded-xl">
        <h3 className="text-base font-semibold text-gray-700 dark:text-gray-200">
          No Transactions Found
        </h3>
        <p className="text-gray-500 dark:text-gray-400 mt-2">
          Try adjusting your filters or add a new transaction.
        </p>
      </div>
    );
  }
  return (
    <div className="ledger">
      <div className="entry headings">
        <span>Activity <b>{transactions.length}</b></span>
        <select className="mobile-order" aria-label="Sort transactions"
          value={sort.field + (sort.descending ? '-desc' : '-asc')}
          onChange={e => setSort({field: e.target.value.startsWith('date') ? 'date' : 'amount', descending: e.target.value.endsWith('desc')})}>
          <option value="date-desc">Newest first</option>
          <option value="date-asc">Oldest first</option>
          <option value="amount-desc">Highest amount</option>
          <option value="amount-asc">Lowest amount</option>
        </select>
        {sortControl('date', 'Date')}
        <span className="method-heading">Payment mode</span>
        {sortControl('amount', 'Amount')}
      </div>
      <div className="row-stack" ref={rows}>
        {ordered.slice(0, visibleCount).map((tx, index) => {
          const debit = tx.type === 'debit';
          const expanded = expandedId === tx.uuid;
          const Method = tx.paymentMode === 'cash' ? Banknote : Smartphone;
          const type = debit ? 'Debit' : 'Credit';
          const name = tx.counterparty || (debit ? 'Money paid' : 'Money received');
          return (
            <div key={tx.uuid || index} data-row={tx.uuid || index} className="ledger-item"
              ref={index === visibleCount - 1 ? lastTransactionElementRef : null}>
              <button type="button" className="entry transaction-line" aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : tx.uuid)}>
                <span className="identity">
                  <Direction debit={debit}/>
                  <span className="entry-copy">
                    <strong>{name}</strong>
                    <small className="row-note">{tx.remarks || (tx.refId ? 'Ref. ' + tx.refId : type)}</small>
                  </span>
                </span>
                <span className="when">{displayDate(tx.date)}<small>{displayTime(tx.time)}</small></span>
                <span className="mode capitalize">{tx.paymentMode ? <><Method size={15}/>{tx.paymentMode}</> : '—'}</span>
                <strong className={debit ? 'paid' : 'received'}>{debit ? '−' : '+'}{formatCurrency(tx.amount)}</strong>
                <ChevronDown className="disclosure" size={17}/>
              </button>
              {expanded && (
                <div className="entry-details">
                  <dl>
                    <div><dt>Type</dt><dd>{type}</dd></div>
                    {tx.refId && <div><dt>Reference ID</dt><dd>{tx.refId}</dd></div>}
                    {tx.remarks && <div><dt>Remarks</dt><dd>{tx.remarks}</dd></div>}
                  </dl>
                  <button type="button" aria-label="Delete transaction" onClick={() => confirmDelete(tx.uuid)}>
                    <Trash2 size={15}/>Delete
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {visibleCount < transactions.length && (
        <div className="text-center p-4">
          <button
            onClick={() => setVisibleCount((prev) => prev + 15)}
            className="text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Load More
          </button>
        </div>
      )}

      {/* Confirmation Modal */}
      <ConfirmModal
        isOpen={isConfirmOpen}
        message="Are you sure you want to delete this transaction?"
        onConfirm={handleDeleteConfirmed}
        onCancel={cancelDelete}
      />
    </div>
  );
};

const sessionKey = 'transactionFlow.session';

function PasswordField({label, name, login = false}: {label: string; name: string; login?: boolean}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="secret-field">
        <LockKeyhole size={17} aria-hidden="true"/>
        <input id={name} name={name} type={visible ? 'text' : 'password'} required
          placeholder={login ? 'Enter your password' : name === 'confirm' ? 'Re-enter your password' : 'Create a password'}
          autoComplete={login ? 'current-password' : 'new-password'}
          aria-describedby={!login && name === 'password' ? 'password-help' : undefined}/>
        <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={18}/> : <Eye size={18}/>}
        </button>
      </div>
    </div>
  );
}

function WalletArt() {
  return (
    <svg className="wallet-art" viewBox="0 0 420 260" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="leather" x2=".85" y2="1">
          <stop stopColor="#498bff"/><stop offset="1" stopColor="#1747b6"/>
        </linearGradient>
        <linearGradient id="coin" x2=".55" y2="1">
          <stop stopColor="#fff1a8"/><stop offset="1" stopColor="#ffb639"/>
        </linearGradient>
      </defs>
      <g stroke="currentColor">
        <ellipse cx="210" cy="137" rx="193" ry="76" transform="rotate(-14 210 137)" strokeDasharray="4 6"/>
        <circle cx="210" cy="135" r="119"/><circle cx="210" cy="135" r="99"/>
      </g>
      <g transform="rotate(-7 210 150)">
        <rect x="111" y="82" width="189" height="136" rx="19" fill="#102e6b"/>
        <g transform="rotate(-14 189 111)">
          <rect x="135" y="48" width="130" height="79" rx="9" fill="#31b890"/>
          <rect x="139" y="43" width="130" height="79" rx="9" fill="#87efd1"/>
          <rect x="147" y="51" width="114" height="63" rx="6" stroke="#36b390" strokeWidth="2"/>
          <circle cx="204" cy="82" r="22" fill="#36b390"/>
          <path d="M195 69h18m-18 7h18m-13-7c14 0 14 14 0 14h-4l13 13" stroke="white" strokeWidth="3" strokeLinecap="round"/>
        </g>
        <g transform="rotate(16 250 104)">
          <rect x="177" y="66" width="117" height="72" rx="9" fill="#eef6ff"/>
          <path d="M177 79h117v13H177z" fill="#769ce2"/>
        </g>
        <rect x="111" y="100" width="193" height="126" rx="18" fill="#133c98"/>
        <rect x="111" y="95" width="193" height="126" rx="18" fill="url(#leather)"/>
        <rect x="119" y="103" width="177" height="110" rx="13" stroke="#a8ccff" strokeDasharray="4 4"/>
        <path d="M140 131h43l-11 7h-32zm15 10h9l-7 20h-9zm11 0h13l-15 7z" fill="#e0eeff"/>
        <path d="M260 140h47a7 7 0 017 7v27a7 7 0 01-7 7h-47a20.5 20.5 0 010-41" fill="#112f70" stroke="#678ee4"/>
        <circle cx="261" cy="160" r="8" fill="url(#coin)"/>
      </g>
      {[[101,192,32],[318,68,22]].map(([x,y,r], index) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${r / 32})`}>
          <g className={index === 0 ? 'wallet-coin' : 'wallet-coin small-coin'}>
            <circle cy="4" r="32" fill="#d7861b"/><circle r="32" fill="url(#coin)"/>
            <circle r="26" stroke="#e39728" strokeWidth="2"/>
            <path d="M-10-13h20m-20 7h20m-15-7c15 0 15 15 0 15h-4L6 16" stroke="#a85a10" strokeWidth="3.5" strokeLinecap="round"/>
          </g>
        </g>
      ))}
      <path d="M81 70v20M71 80h20m239 99v16m-8-8h16" stroke="#6299ff" strokeWidth="4" strokeLinecap="round"/>
    </svg>
  );
}

function LoginScreen({ onLogin, onSetPassword, hasPassword, isDarkMode, toggleDarkMode }: LoginScreenProps) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    if (!hasPassword && password.length < 6) return setError('Use at least 6 characters.');
    if (!hasPassword && password !== data.get('confirm')) return setError('Passwords do not match.');
    setBusy(true);
    try {
      if (!hasPassword) await onSetPassword(email, password);
      else if (!await onLogin(email, password)) setError('Incorrect email or password. Try again.');
    } catch {
      setError('Could not complete this request. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flow auth-screen">
      <div className="auth-brand">
        <img src="./transactionflow-logo.png" alt="" width="34" height="34"/>
        Transaction Flow
        <button type="button" onClick={toggleDarkMode} aria-label="Toggle theme" aria-pressed={isDarkMode}
          title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
          {isDarkMode ? <Sun size={19}/> : <Moon size={19}/>}
        </button>
      </div>
      <div className="auth-layout">
        <div className="auth-intro">
          <WalletArt/>
          <p>Track money in and out.</p>
        </div>
        <section className="auth-panel" aria-labelledby="auth-title">
        <form onSubmit={submit} onChange={() => setError('')}>
          <div>
            <h1 id="auth-title">{hasPassword ? 'Welcome back' : 'Set up your account'}</h1>
            <p>{hasPassword ? 'Sign in to view your transactions.' : 'Choose an email and password for this browser.'}</p>
          </div>
          <div>
            <label htmlFor="email">Email address</label>
            <div className="secret-field">
              <Mail size={17} aria-hidden="true"/>
              <input id="email" name="email" type="email" autoComplete="username" placeholder="you@example.com" required/>
            </div>
          </div>
          <div>
            <PasswordField label={hasPassword ? 'Password' : 'Create password'} name="password" login={hasPassword}/>
            {!hasPassword && <small id="password-help">Use at least 6 characters.</small>}
          </div>
          {!hasPassword && <PasswordField label="Confirm password" name="confirm"/>}
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : hasPassword ? 'Sign in' : 'Set password'} <ArrowRight size={18}/>
          </button>
        </form>
        <div className="auth-storage"><HardDrive size={16}/>Transactions are stored in this browser.</div>
        </section>
      </div>
    </main>
  );
}


// --- Main App Component ---
export default function App() {

  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [filters, setFilters] = useState<Filters>({
    startDate: '',
    endDate: '',
    type: 'all',
    paymentMode: 'all',
    searchTerm: '',
  });
  const [uniqueUsers, setUniqueUsers] = useState<string[]>([]);

  // Authentication State
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [authError, setAuthError] = useState(false);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const [credential, session] = await Promise.all([
          db.get<ConfigItem>(CONFIG_STORE_NAME, 'passwordHash'),
          db.get<ConfigItem>(CONFIG_STORE_NAME, sessionKey),
        ]);
        if (!active) return;
        const token = sessionStorage.getItem(sessionKey);
        setIsAuthenticated(Boolean(credential && token && token === session?.value));
        setHasPassword(Boolean(credential));
      } catch {
        if (active) setAuthError(true);
      }
    };
    restoreSession();
    return () => { active = false; };
  }, []);

  // Load saved theme on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
      setIsDarkMode(true);
      document.documentElement.classList.add('dark');
    } else {
      setIsDarkMode(false);
      document.documentElement.classList.remove('dark');
    }
  }, []);

  // Toggle handler
  const toggleDarkMode = (event: React.MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const newTheme = !isDarkMode;
    const applyTheme = () => {
      root.classList.toggle('dark', newTheme);
      setIsDarkMode(newTheme);
      localStorage.setItem('theme', newTheme ? 'dark' : 'light');
    };
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyTheme();
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--theme-origin', `${x}px ${y}px`);
    root.style.setProperty('--theme-radius', `${Math.ceil(radius)}px`);
    document.startViewTransition(() => flushSync(applyTheme));
  };

  const fetchData = async () => {
    if (!isAuthenticated) return;


    try {
      const data: Transaction[] = await db.getAllTransactions();

      // Sort by date descending
      const sortedData = data.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );

      setAllTransactions(sortedData);

      // Extract unique counterparties (users)
      const users = [...new Set(data.map(tx => tx.counterparty || ""))];
      setUniqueUsers(users);
    } catch (error) {
      console.error('Failed to fetch transactions:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [isAuthenticated]);

  const transactions = useMemo(() => {
    let filtered = [...allTransactions];

    if (filters.startDate) {
      filtered = filtered.filter(tx => new Date(tx.date) >= new Date(filters.startDate));
    }
    if (filters.endDate) {
      filtered = filtered.filter(tx => new Date(tx.date) <= new Date(filters.endDate));
    }
    if (filters.type !== 'all') {
      filtered = filtered.filter(tx => tx.type === filters.type);
    }
    if (filters.paymentMode !== 'all') {
      filtered = filtered.filter(tx => tx.paymentMode === filters.paymentMode);
    }
    if (filters.searchTerm) {
      const term = filters.searchTerm.trim().toLowerCase();
      filtered = filtered.filter(tx =>
        (tx.remarks && tx.remarks.toLowerCase().includes(term)) ||
        (tx.uuid && tx.uuid.toLowerCase().includes(term)) ||
        (tx.refId && tx.refId.toLowerCase().includes(term)) ||
        (tx.counterparty && tx.counterparty.toLowerCase().includes(term))
      );
    }

    return filtered;
  }, [filters, allTransactions]);

  const handleAddTransaction: (newTransaction: Transaction) => Promise<void> = async (newTransaction) => {
    await db.addTransaction(newTransaction);
    await fetchData();
  };

  const handleDeleteCompleted = (deletedUuid: string) => {
    setAllTransactions(prev => prev.filter(tx => tx.uuid !== deletedUuid));
  };

  const startSession = async (newAccount = false) => {
    const existing = newAccount ? undefined : await db.get<ConfigItem>(CONFIG_STORE_NAME, sessionKey);
    const saved = typeof existing?.value === 'string' ? existing.value : '';
    const token = saved || uuidv4();
    if (!saved) await db.set(CONFIG_STORE_NAME, { key: sessionKey, value: token });
    sessionStorage.setItem(sessionKey, token);
    setIsAuthenticated(true);
  };

  const handleSetPassword: (email: string, newPassword: string) => Promise<void> = async (email, password) => {
    // In a real app, use a proper hashing library like bcrypt.
    // For this client-side example, a simple approach is used.
    const hash = btoa(password); // Simple encoding, not true hashing
    await db.set(CONFIG_STORE_NAME, { key: 'email', value: email });
    await db.set(CONFIG_STORE_NAME, { key: 'passwordHash', value: hash });
    setHasPassword(true);
    await startSession(true);
  };

  const handleLogin = async (email: string, password: string) => {
    const storedEmail = await db.get(CONFIG_STORE_NAME, 'email');
    const storedHash = await db.get(CONFIG_STORE_NAME, 'passwordHash');

    const hash = btoa(password);

    if (storedEmail && 'value' in storedEmail && storedHash && 'value' in storedHash) {
      if (storedEmail.value === email && storedHash.value === hash) {
        await startSession();
        return true;
      }
    }

    return false;
  };

  const handleLogout = () => {
    sessionStorage.removeItem(sessionKey);
    setLoading(true);
    setAllTransactions([]);
    setIsAuthenticated(false);
  };

  // --- Data Handlers ---
  const handleExportCSV = () => {
    const headers: (keyof Transaction)[] = [
      'uuid',
      'date',
      'time',
      'paymentMode',
      'type',
      'amount',
      'counterparty',
      'remarks',
      'refId',
    ];

    const csvRows = [
      headers.join(','), // the header row as a string
      ...transactions.map((tx) =>
        headers.map((header) => `"${tx[header] ?? ''}"`).join(',')
      ),
    ];

    const csvString = csvRows.join('\n');
    const blob = new Blob([csvString], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `transactions_${formatDate(new Date())}.csv`;
    a.click();

    URL.revokeObjectURL(url);
  };

  const handleImportCSV = (file: File) => {
    const reader = new FileReader();

    reader.onload = async (event: ProgressEvent<FileReader>) => {
      const csv = event.target?.result as string;

      Papa.parse(csv, {
        header: true,
        skipEmptyLines: true,
        complete: async (results) => {
          for (const row of results.data as any[]) {
            const {
              uuid,
              date,
              time,
              type,
              paymentMode,
              amount,
              counterparty,
              remarks,
              refId = '',
            } = row;

            if (uuid && date && time && type && amount) {
              const tx = {
                uuid,
                date,
                time,
                type: type.toLowerCase() as 'credit' | 'debit',
                paymentMode: (paymentMode || '').toLowerCase() as paymentModeType,
                amount: parseFloat(amount),
                counterparty: counterparty || '',
                remarks: remarks || '',
                refId,
              };

              await db.addTransaction(tx);
            }
          }

          fetchData();
        },
      });
    };

    reader.readAsText(file);
  };

  const handleExportPDF = async () => {
    try {
      const { exportStatement } = await import('./statement');
      exportStatement(transactions, filters, localDay(), displayDate, displayTime);
    } catch (error) {
      console.error("Error generating PDF:", error);
      alert("Could not create the PDF. Please try again.");
    }
  };

  if (authError) return (
    <main className="flow auth-screen">
      <div role="alert">Could not open local data. <button className="underline" onClick={() => location.reload()}>Try again</button></div>
    </main>
  );
  if (hasPassword === null) return <main className="flow auth-screen" aria-busy="true" />;
  if (!isAuthenticated) {
    return <LoginScreen onLogin={handleLogin} onSetPassword={handleSetPassword} hasPassword={hasPassword} isDarkMode={isDarkMode} toggleDarkMode={toggleDarkMode} />;
  }

  return (
    <div className="flow min-h-screen">
      <header>
        <div className="max-w-6xl mx-auto px-3 sm:px-8">
          <div className="flex justify-between items-center py-1.5">
            <div className='flex items-center'>
              <img src="./transactionflow-logo.png" alt="Transaction Flow Logo" className="h-10 w-10 rounded-full inline-block mr-2" />
              <h1 className="font-bold">Transaction Flow</h1>
            </div>
            <div className="flex items-center space-x-2">
              <Tooltip text={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}>
                <button
                  aria-label="Toggle theme" aria-pressed={isDarkMode} onClick={toggleDarkMode}
                  className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                >
                  {isDarkMode ? (
                    <Sun className="size-5 text-yellow-400" />
                  ) : (
                    <Moon className="h-6 w-6 text-gray-700" />
                  )}
                </button>
              </Tooltip>
              <Tooltip text="Logout">
                <button aria-label="Log out" onClick={handleLogout} className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors">
                  <LogOut className="size-5 text-red-500" />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-8 py-3 sm:py-5 space-y-3 sm:space-y-4">
        <div className="page-title">
          <h2>Transactions</h2>
          <button aria-haspopup="dialog" onClick={() => setAdding(true)}>
            <Plus size={18}/>Add<span className="hidden sm:inline">transaction</span>
          </button>
        </div>

        {loading ? (
          <div className="totals summary-placeholder" aria-hidden="true">
            <div className="balance"><i/><i/></div><div><i/><i/></div><div><i/><i/></div>
          </div>
        ) : <SummaryWidget transactions={transactions} />}
        <section className="records">
          <FilterControls
            filters={filters}
            setFilters={setFilters}
            resultCount={transactions.length}
            onExportCSV={handleExportCSV}
            onImportCSV={handleImportCSV}
            onExportPDF={handleExportPDF}
          />
          <TransactionList
            transactions={transactions}
            loading={loading}
            onDeleteCompleted={handleDeleteCompleted}
          />
        </section>
        {adding && (
          <TransactionForm onAddTransaction={handleAddTransaction} counterpartys={uniqueUsers}
            onDismiss={() => setAdding(false)} />
        )}

      </main>
    </div>
  );
}
