import { Direction, TransactionCells } from './TransactionCells';
import { useShareBadge } from './cloudShares';
import Spaces from './Spaces';
import SpaceBoard from './SpaceBoard';
import { useSpaceIdentity } from './useSpaceIdentity';
import { pendingDevice, pairingCode, forgetDevice } from './pairing';
import EmailCode, { codeLength } from './EmailCode';
import { displayDate, displayTime, localDay } from './ledgerFormat';
import React, { useState, useMemo, useLayoutEffect, useEffect, useRef, useCallback, type ReactNode } from 'react';

import { flushSync } from 'react-dom';
import TransactionForm from './TransactionForm';
import { v4 as uuidv4 } from 'uuid';
import { CloudAccount, CloudReturn } from './CloudAccount';
import type { Session } from '@supabase/supabase-js';
import { receiveApproval, confirmOtp, clearRequest, requestEmailCheck, checkVerifiedEmail, listenForEmail, cloudClient, cloudError, remember, clearCloud, connectProfile, credentials, disconnect, redirect } from './cloud';
import BackupDialog from './BackupDialog';
import Sharing from './Sharing';
import { Share2, Mail, LockKeyhole, HardDrive, Ellipsis, CalendarDays, ChevronDown, ArrowDown, ArrowUp, ArrowUpDown, Plus, SlidersHorizontal, Wallet, Trash2, Sun, Moon, Upload, Download, Search, X, ArrowRight, LogOut, Eye, EyeOff, FileText } from 'lucide-react';
import { emailError, passwordError, hashPassword, verifyPassword, sessionDigest } from './auth';
import PasswordStrength from './PasswordStrength';
import ImportDialog from './ImportDialog';

import { findAccount, forAccount, createAccount, sessionKey, type Account, type Transaction } from './storage';
export type { Transaction, TransactionType, paymentModeType } from './storage';

export interface TooltipProps {
  text: string;
  children: ReactNode;
}

export interface SummaryWidgetProps {
  transactions: Transaction[];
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
  onBackup: () => void;
  onExportCSV: () => void;
  onExportPDF: () => Promise<void>;
  onImportCSV: (file: File) => void;
}

export interface TransactionListProps {
  transactions: Transaction[];
  loading: boolean;
  db: ReturnType<typeof forAccount>;
  onDeleteCompleted: (deletedUuid: string) => void;
}

// types.ts or directly above the component
export interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<boolean>;
  onSetPassword: (email: string, newPassword: string, session?: Session) => Promise<void>;
  isDarkMode: boolean;
  toggleDarkMode: React.MouseEventHandler<HTMLButtonElement>;
}

interface ConfirmModalProps {
  transaction: Transaction;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}


// --- Helper Functions ---
const formatDate = (date: string | number | Date) => {
  if (!date) return '';
  const d = new Date(date);
  return d.toISOString().split('T')[0];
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

function ConfirmModal({ transaction: tx, onConfirm, onCancel }: ConfirmModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const debit = tx.type === 'debit';

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function remove() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await onConfirm();
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <dialog className="new-dialog delete-dialog" ref={dialog} aria-labelledby="delete-title"
      aria-describedby="delete-warning delete-summary"
      onCancel={event => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && !pending) onCancel();
      }}>
      <div className="delete-body">
        <div className="delete-heading">
          <span><Trash2 size={21} aria-hidden="true"/></span>
          <div>
            <h2 id="delete-title">Delete transaction?</h2>
            <p id="delete-warning">This action can’t be undone.</p>
          </div>
        </div>
        <div id="delete-summary">
          <div>
            <strong>{tx.counterparty || (debit ? 'Money paid' : 'Money received')}</strong>
            <p>{displayDate(tx.date)} · {displayTime(tx.time)}</p>
          </div>
          <strong>{debit ? '−' : '+'}{formatCurrency(tx.amount)}</strong>
        </div>
        {failed && <p role="alert">Couldn’t delete this transaction. Please try again.</p>}
        <div className="delete-actions">
          <button type="button" disabled={pending} onClick={onCancel}>Cancel</button>
          <button type="button" disabled={pending} onClick={remove}>{pending ? 'Deleting…' : 'Delete'}</button>
        </div>
      </div>
    </dialog>
  );
}

function FlowLines() {
  return (
        <svg aria-hidden="true" viewBox="0 0 200 160" preserveAspectRatio="none">
          {Array.from({length:24}, (_, i) => <path key={i} d={`M0 ${185+i*3} C100 ${160-i*6} 115 ${200-i*8} 220 ${-15+i*5}`}/>)}
        </svg>
  );
}

const formatCurrency = (amount: number | bigint) => {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);
};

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

const FilterControls: React.FC<FilterControlsProps> = ({
  filters,
  setFilters,
  resultCount,
  onBackup,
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
            <button onClick={() => { closeFiles(); onBackup(); }}><HardDrive size={16}/>Backup &amp; restore</button>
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

const TransactionList: React.FC<TransactionListProps> = ({ db, transactions, loading, onDeleteCompleted }) => {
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
  const [selected, setSelected] = useState<Transaction | null>(null);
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

  const handleDeleteConfirmed = async () => {
    if (!selected) return;
    const id = selected.uuid;
    await db.deleteTransaction(id);
    const row = rows.current?.querySelector<HTMLElement>('[data-row="' + CSS.escape(id) + '"]');
    setSelected(null);
    if (row && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await row.animate(
        [{ opacity: 1 }, { opacity: 0, transform: 'translateX(12px)' }],
        { duration: 150, easing: 'ease-in', fill: 'forwards' }
      ).finished.catch(() => {});
    }
    setExpandedId(current => current === id ? null : current);
    onDeleteCompleted(id);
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
          const type = debit ? 'Debit' : 'Credit';
          return (
            <div key={tx.uuid || index} data-row={tx.uuid || index} className="ledger-item"
              ref={index === visibleCount - 1 ? lastTransactionElementRef : null}>
              <button type="button" className="entry transaction-line" aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : tx.uuid)}>
                <TransactionCells tx={tx}/>
                <ChevronDown className="disclosure" size={17}/>
              </button>
              {expanded && (
                <div className="entry-details">
                  <dl>
                    <div><dt>Type</dt><dd>{type}</dd></div>
                    {tx.refId && <div><dt>Reference ID</dt><dd>{tx.refId}</dd></div>}
                    {tx.remarks && <div><dt>Remarks</dt><dd>{tx.remarks}</dd></div>}
                  </dl>
                  <button type="button" aria-label="Delete transaction" onClick={() => setSelected(tx)}>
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
      {selected && <ConfirmModal transaction={selected} onConfirm={handleDeleteConfirmed}
        onCancel={() => setSelected(null)}/>}
    </div>
  );
};

const sessionEmail = sessionKey + '.email';

function PasswordField({label, name, login = false, error, shake = false, onValueChange}: {label: string; name: string; login?: boolean; error?: string; shake?: boolean; onValueChange?: (value: string) => void}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className={`secret-field ${error && shake ? 'field-shake' : ''}`}>
        <LockKeyhole size={17} aria-hidden="true"/>
        <input id={name} name={name} type={visible ? 'text' : 'password'} required
          placeholder={login ? 'Enter your password' : name === 'confirm' ? 'Re-enter your password' : 'Create a password'}
          autoComplete={login ? 'current-password' : 'new-password'}
          onChange={onValueChange ? event => onValueChange(event.target.value) : undefined}
          aria-invalid={!!error} aria-describedby={error ? name + '-error' : !login && name === 'password' ? 'password-help' : undefined}/>
        <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={18}/> : <Eye size={18}/>}
        </button>
      </div>
      {error && <p id={name + '-error'} role="alert">{error}</p>}
    </div>
  );
}

// Fixed positions keep the scene stable while typing and switching themes.
const lights = [
  [4, 43], [10, 64], [20, 37], [26, 59], [31, 82], [13, 87],
  [40, 91], [55, 86], [68, 72], [75, 46], [89, 35], [95, 57], [86, 83], [97, 92],
];
// Flower heads in the two matching photos, measured as percentages of the scene.
// Each patch pivots below its centre, with a delayed gust travelling left to right.
const flowerPatches = [
  [3, 56, 8, 15], [7, 70, 14, 17], [16, 77, 14, 13], [23, 85, 14, 15],
  [30, 76, 10, 12], [36, 85, 13, 14], [45, 94, 15, 13], [56, 91, 13, 14],
  [64, 82, 13, 15], [70, 73, 10, 12], [77, 82, 14, 14], [86, 89, 15, 15],
  [94, 77, 11, 14], [97, 58, 6, 16],
];

function BloomScene() {
  return (
    <div className="bloom-scene" aria-hidden="true">
      <i/><i/>
      {lights.map(([x, y], index) => (
        <span key={x} className="firefly" style={{
          left: x + '%', top: y + '%',
          animationDuration: (10 + index % 7) + 's, ' + (3.6 + index % 4) + 's',
          animationDelay: -index * 2.3 + 's, ' + -index * 1.7 + 's',
        }}/>
      ))}
      {flowerPatches.map(([x, y, width, height]) => (
        <span key={'patch-' + x} className="bloom-patch" style={{
          left: (x - width / 2) + '%', top: (y - height / 2) + '%',
          width: width + '%', height: height + '%',
          backgroundPosition: (x - width / 2) / (100 - width) * 100 + '% ' +
            (y - height / 2) / (100 - height) * 100 + '%',
          animationDelay: (x * .026 - 6) + 's',
        }}/>
      ))}
    </div>
  );
}

type EmailCheck = Awaited<ReturnType<typeof checkVerifiedEmail>>;
let verification: Promise<EmailCheck> | undefined;
let linkConsumed = false;
const emailLink = typeof redirect === 'object' && redirect.kind === 'email' ? redirect : null;

function LoginScreen({ onLogin, onSetPassword, isDarkMode, toggleDarkMode }: LoginScreenProps) {
  const [error, setError] = useState('');
  const [device, setDevice] = useState(() => emailLink ? undefined : pendingDevice());
  const [step, setStep] = useState<'email' | 'checking' | 'sent' | 'login' | 'create' | 'pair' | 'approved'>(emailLink && !linkConsumed ? 'checking' : device ? 'sent' : 'email');
  const [verified, setVerified] = useState<EmailCheck>();
  const hasPassword = step === 'login';
  const enteringPassword = hasPassword || step === 'create';
  const [draftEmail, setDraftEmail] = useState(device?.email ?? '');
  const [draftPassword, setDraftPassword] = useState('');
  const [draftConfirm, setDraftConfirm] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);

  const finishCheck = useCallback((result: EmailCheck) => {
    if (device) {
      clearRequest(device);
      forgetDevice();
      setDevice(undefined);
    }
    setError('');
    setDraftEmail(result.email);
    setVerified(result);
    setStep(result.pairing ? 'pair' : result.hasPassword ? 'login' : 'create');
  }, [device]);

  useEffect(() => {
    if (step !== 'sent' || !device) return;
    const controller = new AbortController();
    const {signal} = controller;
    const stop = listenForEmail(device.channel, device.email, finishCheck,
      () => setError('Continue in the tab opened by your email link.'));
    let checking = false;
    let failures = 0;
    async function poll() {
      if (!device || checking || document.hidden || !navigator.onLine || signal.aborted || busy) return;
      checking = true;
      try {
        const result = await receiveApproval(device, signal);
        if (result && !signal.aborted && Date.now() < device.expires) finishCheck(result);
        failures = 0;
      } catch {
        if (!signal.aborted && ++failures === 3) setError('Device pairing unavailable. Use the email code if you have not opened the link.');
      }
      finally { checking = false; }
    }
    function tick() {
      if (!device) return;
      const remaining = device.expires - Date.now();
      setCooldown(Math.max(0, Math.ceil((remaining - 540000) / 1000)));
      if (remaining <= 0 && !busy) {
        clearRequest(device);
        forgetDevice();
        setDevice(undefined);
        setStep('email');
        setError('Device pairing expired. Request a new email to continue.');
      }
    }
    tick();
    void poll();
    const timer = window.setInterval(poll, 4000);
    const clock = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    return () => {
      controller.abort();
      stop?.();
      window.clearInterval(timer);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    };
  }, [step, device, finishCheck, busy]);

  useEffect(() => {
    if (!emailLink || step !== 'checking') return;
    let active = true;
    verification ??= checkVerifiedEmail(emailLink);
    verification.then(result => {
      if (!active) return;
      linkConsumed = true;
      verification = undefined;
      finishCheck(result);
    }).catch(() => {
      if (!active) return;
      setStep('email');
      linkConsumed = true;
      verification = undefined;
      setError('Could not verify your account. Open the latest link in the same browser or request a new one.');
    });
    return () => { active = false; };
  }, [step, finishCheck]);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [isShaking, setIsShaking] = useState(false);
  const shakeTimer = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    };
  }, []);

  function triggerShake() {
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    setIsShaking(false);
    requestAnimationFrame(() => {
      setIsShaking(true);
      shakeTimer.current = window.setTimeout(() => setIsShaking(false), 450);
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || step === 'checking' || step === 'approved') return;
    setError('');
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim().toLowerCase();
    const password = String(data.get('password'));
    const form = event.currentTarget;
    const fields = {
      email: emailError(email, true) || (form.querySelector<HTMLInputElement>('#email')?.validity.typeMismatch ? 'Enter a valid email address.' : ''),
      password: enteringPassword ? passwordError(password, email, hasPassword) : '',
      confirm: step === 'create' ? (!data.get('confirm') ? 'Confirm your password.' : password !== data.get('confirm') ? 'Passwords do not match.' : '') : '',
    };
    setIssues(fields);
    const first = Object.entries(fields).find(([, message]) => message);
    if (first) {
      triggerShake();
      form.querySelector<HTMLInputElement>('#' + first[0])?.focus();
      return;
    }
    if (!window.crypto?.subtle) return setError('Open this app over HTTPS or localhost to continue.');
    setBusy(true);
    try {
      if (step === 'pair') {
        if (!verified?.pairing || !(event.nativeEvent as SubmitEvent).submitter) return;
        try {
          await verified.pairing.approve();
          setVerified(undefined);
          setStep('approved');
        } catch { setError('Could not pair devices. Retry or continue here.'); }
        return;
      }
      if (step === 'sent') {
        const code = data.getAll('otp').join('');
        if (code.length !== codeLength || !/^\d+$/.test(code)) return setError('Enter all 8 digits from your email.');
        try { finishCheck(await confirmOtp(email, code)); }
        catch {
          const digits = form.querySelectorAll<HTMLInputElement>('input[name="otp"]');
          digits.forEach(input => { input.value = ''; });
          digits[0]?.focus();
          setError('Code invalid or expired. Check the latest email.');
        }
        return;
      }
      if (!enteringPassword) {
        const owner = await findAccount(email);
        setDraftEmail(email);
        if (owner) {
          const hash = await forAccount(owner).password();
          if (!hash) return setError('This profile is incomplete. Restore your backup before continuing.');
          return setStep('login');
        }
        const invalid = emailError(email, false);
        if (invalid) return setIssues({email: invalid});
        if (!navigator.onLine) return setStep('create');
        try {
          setDevice(await requestEmailCheck(email));
          setStep('sent');
        } catch (reason) { setError(cloudError(reason)); }
        return;
      }
      if (verified) {
        if (email !== verified.email || await findAccount(email)) return setError('Return to the email step and try again.');
        if (!hasPassword) {
          try { await verified.setPassword(password); }
          catch { return setError('Could not set your password. Try a stronger password or request a new link.'); }
          setVerified({...verified, hasPassword: true});
          setStep('login');
        }
        const auth = await cloudClient();
        const { data: login, error } = await auth.signInWithPassword({ email, password });
        if (error || login.session?.user.email?.toLowerCase() !== email) return setError(error ? cloudError(error) : 'Sign in again.');
        await onSetPassword(email, password, login.session);
      } else if (!hasPassword) await onSetPassword(email, password);
      else if (!await onLogin(email, password)) setError('Incorrect email or password. Try again.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'ConstraintError') {
        return setError('This email already has a local account. Sign in instead.');
      }
      setError('Could not access your local account. Reload the page and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flow auth-screen">
      <BloomScene/>
      <div className="auth-brand">
        <img src="./transactionflow-logo.png" alt="" width="34" height="34"/>
        Transaction Flow
        <button type="button" onClick={toggleDarkMode} aria-label="Toggle theme" aria-pressed={isDarkMode}
          title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
          {isDarkMode ? <Sun size={19}/> : <Moon size={19}/>}
        </button>
      </div>
      <div className="auth-layout">
        <section className="auth-panel" aria-labelledby="auth-title">
        <form key={step} noValidate onSubmit={submit} onChange={event => {
          setError('');
          const name = (event.target as HTMLInputElement).name;
          setIssues(prev => ({...prev, [name]: '', ...(name === 'password' ? {confirm: ''} : {})}));
        }}>
          <div>
            <h1 id="auth-title">{{email:'Welcome', checking:'Checking your account', sent:'Check your inbox', pair:'Approve your other device?', approved:'Device approved', login:'Welcome back', create:'Set your password'}[step]}</h1>
            <p>{step === 'email' ? 'Enter your email to sign in or get started.' :
              step === 'checking' ? 'Verifying your email...' :
              step === 'sent' ? 'Enter your email code or open the link in the same email.' :
              step === 'pair' ? 'Only approve if you started this request and the number matches the one on your other device. Approval gives that device access to your account.' :
              step === 'approved' ? 'Return to your original device. Keep the app open and online to continue.' :
              hasPassword ? 'Enter your password to continue.' :
              verified ? 'Choose a password to use on all your devices.' : 'You’re offline. Set a password for this device. Sign in online to connect with the same credentials.'}</p>
          </div>
          <div>
            <label htmlFor="email">Email address</label>
            <div className={`secret-field ${issues.email && isShaking ? 'field-shake' : ''}`}>
              <Mail size={17} aria-hidden="true"/>
              <input id="email" name="email" value={draftEmail} readOnly={step !== 'email' || busy} type="email" autoComplete="username" placeholder="you@example.com" required autoCapitalize="none" spellCheck={false}
                onChange={event => setDraftEmail(event.target.value)}
                aria-invalid={!!issues.email} aria-describedby={issues.email ? "email-error" : undefined}/>
            </div>
            {issues.email && <p role="alert" id="email-error">{issues.email}</p>}
          </div>
          {step === 'sent' && device && <>
            <EmailCode key={device.channel} busy={busy}/>
            <div className="pair-hint">
              <strong>Device number {pairingCode(device.mailbox)}</strong>
              <small>Opening the link elsewhere? Match this number there within 10 minutes. Keep this screen open.</small>
            </div>
          </>}
          {step === 'pair' && verified?.pairing && <div className="pair-hint">
            <strong>Device number {verified.pairing.code}</strong>
            <small>If the numbers differ, close this tab.</small>
          </div>}
          {enteringPassword && <div>
            <PasswordField label={hasPassword ? 'Password' : 'Create password'} name="password" error={issues.password} login={hasPassword}
              shake={isShaking} onValueChange={hasPassword ? undefined : setDraftPassword}/>
            {!hasPassword && <div id="password-help"><PasswordStrength password={draftPassword} email={draftEmail} /></div>}
          </div>}
          {step === 'create' && (
            <div>
              <PasswordField label="Confirm password" name="confirm" error={issues.confirm} shake={isShaking} onValueChange={setDraftConfirm}/>
              {!issues.confirm && draftConfirm.length > 0 && (
                <p className={`pw-match ${draftConfirm === draftPassword ? 'match' : 'mismatch'}`} role={draftConfirm !== draftPassword ? 'alert' : undefined}>
                  {draftConfirm === draftPassword ? 'Passwords match.' : 'Passwords do not match.'}
                </p>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {step !== 'checking' && step !== 'approved' && <button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : step === 'email' ? 'Continue' : step === 'sent' ? 'Verify code' : step === 'pair' ? 'Numbers match, approve' : hasPassword ? 'Sign in' : 'Set password'} <ArrowRight size={18}/>
          </button>}
          {step === 'pair' && verified && <button type="button" disabled={busy}
            onClick={() => finishCheck({...verified, pairing:undefined})}>Continue on this device only</button>}
          {step === 'sent' && <button type="button" disabled={busy || cooldown > 0} onClick={async () => {
            setBusy(true);
            setError('');
            try { setDevice(await requestEmailCheck(draftEmail)); }
            catch (reason) { setError(cloudError(reason)); }
            finally { setBusy(false); }
          }}>{cooldown ? 'Resend email in ' + cooldown + 's' : 'Resend email'}</button>}
          {hasPassword && navigator.onLine && <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const auth = await cloudClient();
              const {error} = await auth.resetPasswordForEmail(draftEmail, {redirectTo: location.origin + '/'});
              setError(error ? cloudError(error) : 'If your account is eligible, check your inbox for a reset link.');
            } catch { setError('Could not send a reset link. Try again later.'); }
            finally { setBusy(false); }
          }}>Forgot password?</button>}
          {step !== 'email' && step !== 'checking' && (
            <button type="button" className="font-semibold py-1" disabled={busy} onClick={() => {
              setIssues({});
              setError('');
              setDraftPassword('');
              setDraftConfirm('');
              if (device) { clearRequest(device); forgetDevice(); setDevice(undefined); }
              setVerified(undefined);
              setStep('email');
            }}>
              Use a different email
            </button>
          )}
        </form>
        <div className="auth-storage"><HardDrive size={16}/>Transactions stay on this device until you sync.</div>
        </section>
      </div>
    </main>
  );
}


// --- Main App Component ---
export default function App() {
  // Unmount the entire workspace on logout, including pending reads, filters and dialogs.
  const [generation, reset] = useState(0);
  if (redirect && !emailLink) return <CloudReturn/>;
  return <Workspace key={generation} onExit={() => reset(value => value + 1)} />;
}

const sessionSpace = 'transactionFlow.space';

function Workspace({ onExit }: { onExit: () => void }) {

  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [csvFile, setCsvFile] = useState<File>();
  const [backup, setBackup] = useState(false);
  const [sharing, setSharing] = useState(location.hash === '#sharing');
  useEffect(() => {
    const navigate = () => setSharing(location.hash === '#sharing');
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  function closeSharing() {
    if (history.state?.fromLedger) history.back();
    else {
      history.replaceState(null, '', location.pathname + location.search);
      setSharing(false);
    }
  }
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
  const [account, setAccount] = useState<Account>();
  const badge = useShareBadge(account);
  // Kept for this tab only. The key ties it to one account and cloud identity.
  const [workspace, setWorkspace] = useState<{name:string; id:string; key:string} | undefined>(() => {
    try { return JSON.parse(sessionStorage.getItem(sessionSpace) ?? 'null') ?? undefined } catch { return undefined }
  })
  const spaceUid = useSpaceIdentity(account,badge.uid)
  const scope = account?.id + ':' + spaceUid
  const activeSpace = workspace?.key === scope && spaceUid ? workspace.id : ''
  const switchSpace = (id:string,name='') => {
    if(sharing) closeSharing()
    setWorkspace(id ? {id,name,key:scope} : undefined)
  }
  const updateSpaceName = useCallback((name:string)=>setWorkspace(w=>w && w.name!==name ? {...w,name} : w),[])
  useEffect(() => {
    if (workspace) sessionStorage.setItem(sessionSpace, JSON.stringify(workspace));
    else sessionStorage.removeItem(sessionSpace);
  }, [workspace])
  const [cloudNotice, setCloudNotice] = useState('');
  const [unified, setUnified] = useState(false);
  const db = useMemo(() => account && forAccount(account), [account]);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [authError, setAuthError] = useState(false);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const primary = await findAccount();
        const token = sessionStorage.getItem(sessionKey);
        const email = sessionStorage.getItem(sessionEmail);
        const owner = email === null ? primary : await findAccount(email);
        if ((!emailLink || linkConsumed) && owner && token && crypto.subtle &&
            await sessionDigest(token) === await forAccount(owner).session() && active) {
          setUnified(Boolean(await forAccount(owner).setup()));
          setAccount(owner);
        }
        if (active) setHasPassword(Boolean(primary));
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

  const fetchData = useCallback(async () => {
    if (!db) return;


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
  }, [db]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
    if (!db) return;
    await db.addTransaction(newTransaction);
    window.dispatchEvent(new Event('ledger-change'));
    await fetchData();
  };

  const personalIds = useMemo(() => new Set(allTransactions.map(tx => tx.uuid)), [allTransactions]);
  const addPersonalCopy = async (copy: Transaction) => {
    if (!db) throw new Error('No local account');
    // Keep an existing copy and any edits made to it. Importing also revives a deleted one.
    if (!(await db.getAllTransactions()).some(tx => tx.uuid === copy.uuid)) {
      await db.importTransactions([copy]);
      window.dispatchEvent(new Event('ledger-change'));
    }
    await fetchData();
  };

  const handleDeleteCompleted = (deletedUuid: string) => {
    window.dispatchEvent(new Event('ledger-change'));
    setAllTransactions(prev => prev.filter(tx => tx.uuid !== deletedUuid));
  };

  const startSession = async (owner: Account, password: string, session?: Session) => {
    const token = uuidv4();
    await forAccount(owner).saveSession(await sessionDigest(token));
    clearCloud();
    const sharedLogin = Boolean(await forAccount(owner).setup());
    setUnified(sharedLogin);
    if (session) {
      await forAccount(owner).saveIdentity(session.user.id);
      await forAccount(owner).saveSetup('connected');
      remember(owner.id, session);
    }
    setCloudNotice(!session && sharedLogin ? await connectProfile(owner, password) : '');
    sessionStorage.setItem(sessionEmail, owner.email);
    sessionStorage.setItem(sessionKey, token);
    setAccount(owner);
  };

  const handleSetPassword = async (email: string, password: string, session?: Session) => {
    if (await findAccount(email)) throw new DOMException('Duplicate account', 'ConstraintError');
    const owner = await createAccount(email, await hashPassword(password), Boolean(hasPassword), true);
    setHasPassword(true);
    await startSession(owner, password, session);
  };

  const handleLogin = async (email: string, password: string) => {
    const owner = await findAccount(email);
    if (!owner) return false;
    const storage = forAccount(owner);
    const hash = await storage.password();
    if (typeof hash !== 'string') return false;
    const matches = await verifyPassword(password, hash);
    if (navigator.onLine && await storage.setup() === 'connected') {
      const identity = await storage.identity();
      if (identity || matches) {
        const auth = await cloudClient();
        const { data, error } = await auth.signInWithPassword({ email, password });
        if (error && error.status && error.status < 500) return false;
        if (data.session) {
          if (data.session.user.email?.toLowerCase() !== email || (identity && data.session.user.id !== identity)) return false;
          if (!matches) await storage.updatePassword(await hashPassword(password));
          await startSession(owner, password, data.session);
          return true;
        }
      }
    }
    if (!matches) return false;
    if (!hash.includes('$')) await storage.updatePassword(await hashPassword(password));
    await startSession(owner, password);
    return true;
  };

  const handleLogout = () => {
    if (account) disconnect(account.id);
    sessionStorage.removeItem(sessionKey);
    sessionStorage.removeItem(sessionEmail);
    sessionStorage.removeItem(sessionSpace);
    onExit();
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
        headers.map((header) => `"${String(tx[header] ?? '').replaceAll('"', '""')}"`).join(',')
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
      <div role="alert">Could not open local data. Close other Transaction Flow tabs and retry. <button className="underline" onClick={() => location.reload()}>Try again</button></div>
    </main>
  );
  if (hasPassword === null) return <main className="flow auth-screen" aria-busy="true" />;
  if (!account || !db) {
    return <LoginScreen onLogin={handleLogin} onSetPassword={handleSetPassword} isDarkMode={isDarkMode} toggleDarkMode={toggleDarkMode} />;
  }

  return (
    <div className="flow min-h-screen">
      <header>
        <div className="max-w-6xl mx-auto px-3 sm:px-8">
          <div className="flex justify-between items-center py-1.5">
            <div className='flex items-center'>
              <img src="./transactionflow-logo.png" alt="Transaction Flow Logo" className="h-10 w-10 rounded-full inline-block mr-2" />
              <div>
                <h1 className="font-bold leading-tight">Transaction Flow</h1>
                <Spaces key={scope} account={account} uid={spaceUid} current={activeSpace}
                  currentName={activeSpace ? workspace?.name : undefined} select={switchSpace}/>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <div hidden={!!activeSpace} style={activeSpace ? {display:'none'} : {display:'contents'}}>
              <CloudAccount signIn={handleLogout} account={account} unified={unified} onSync={fetchData} onConnected={() => setCloudNotice('')}/>
              <Tooltip text="Share transactions">
                <button className="share-trigger" aria-label="Share transactions" aria-pressed={sharing} onClick={() => {
                  if (sharing) return closeSharing();
                  history.pushState({fromLedger:true}, '', '#sharing');
                  setSharing(true);
                }}><Share2 size={17}/>{badge.unread && <span className="share-dot" title="New cloud shares"/>}</button>
              </Tooltip>
              </div>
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
              <Tooltip text="Log out or switch account">
                <button aria-label="Log out" onClick={handleLogout} className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors">
                  <LogOut className="size-5 text-red-500" />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </header>
      {cloudNotice && !credentials(account.id) && <div className="setup-notice" role="status">{cloudNotice}
        <button aria-label="Dismiss notice" onClick={() => setCloudNotice('')}><X size={16}/></button>
      </div>}

      <main className="max-w-6xl mx-auto px-3 sm:px-8 py-3 sm:py-5 space-y-3 sm:space-y-4">
        {activeSpace ? <SpaceBoard key={scope+activeSpace} spaceName={workspace?.name} sid={activeSpace} onName={updateSpaceName} account={account} uid={spaceUid} select={switchSpace}
          personalIds={personalIds} addPersonal={addPersonalCopy}/> :
        sharing ? <Sharing key={badge.uid} owner={account} {...badge} transactions={transactions} db={db} onDismiss={closeSharing}/> : <>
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
            onBackup={() => setBackup(true)}
            onExportCSV={handleExportCSV}
            onImportCSV={setCsvFile}
            onExportPDF={handleExportPDF}
          />
          <TransactionList
            transactions={transactions}
            loading={loading}
            db={db}
            onDeleteCompleted={handleDeleteCompleted}
          />
        </section>
        {backup && <BackupDialog email={account.email} db={db} onClose={() => setBackup(false)} onRestore={fetchData}/>}
        {csvFile && <ImportDialog db={db} file={csvFile} close={() => setCsvFile(undefined)} reload={fetchData}/>}
        {adding && (
          <TransactionForm onAddTransaction={handleAddTransaction} counterpartys={uniqueUsers}
            onDismiss={() => setAdding(false)} />
        )}

        </>}
      </main>
    </div>
  );
}
