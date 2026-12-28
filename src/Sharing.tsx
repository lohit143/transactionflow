import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Inbox, Loader2, Search, Send, Share2, X } from 'lucide-react';
import { displayDate, displayTime } from './ledgerFormat';
import { shareFields, type forAccount, type Share, type SharedRow, type ShareField, type Transaction } from './storage';

const fields = Object.keys(shareFields) as ShareField[];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const tabs = ['Share', 'Received', 'Sent'] as const;
type Tab = typeof tabs[number];
const icons = { Share: Share2, Received: Inbox, Sent: Send };
type Preset = 'week' | 'month' | 'last4' | 'last8' | '';
type Props = { onDismiss: () => void; db: ReturnType<typeof forAccount>; transactions: Transaction[] };

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function Snapshot({ rows }: { rows: SharedRow[] }) {
  return <ol className="share-rows">{rows.map((row, index) =>
    <li key={index}>{fields.filter(field => field in row).map(field =>
      <span key={field}><small>{shareFields[field]}</small> {field === 'amount'
        ? currency.format(Number(row[field])) : field === 'time' && row.time ? displayTime(row.time)
        : field === 'date' && row.date ? displayDate(row.date) : row[field] || '—'}</span>)}</li>
  )}</ol>;
}

export default function Sharing({ db, transactions, onDismiss }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const [tab, setTab] = useState<Tab>('Share');
  const [address, setAddress] = useState('');
  const [emailSuggestions, setEmailSuggestions] = useState<string[]>([]);
  const [isSearchingEmails, setIsSearchingEmails] = useState(false);
  const [isEmailDropdownOpen, setIsEmailDropdownOpen] = useState(false);
  const [highlightedEmailIdx, setHighlightedEmailIdx] = useState(-1);
  const emailWrapRef = useRef<HTMLDivElement>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [datesOpen, setDatesOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  const visibleTransactions = transactions.filter(row => {
    if (dateFrom && row.date < dateFrom) return false;
    if (dateTo && row.date > dateTo) return false;
    return true;
  });
  const selected = transactions.filter(row => chosen.includes(row.uuid));
  const hiddenCount = selected.length - visibleTransactions.filter(row => chosen.includes(row.uuid)).length;
  const TabIcon = icons[tab];
  const allVisibleSelected = visibleTransactions.length > 0 && visibleTransactions.every(row => chosen.includes(row.uuid));

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const update = () => refresh(n => n + 1);
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('transactionFlow.shares');
      channel.current.onmessage = update;
    }
    window.addEventListener('focus', update);
    return () => {
      channel.current?.close();
      window.removeEventListener('focus', update);
      node.close();
    };
  }, []);

  useEffect(() => {
    if (tab === 'Share') return;
    let active = true;
    db.listShares(tab === 'Sent' ? 'sender' : 'recipient').then(list => {
      if (active) setShares(list);
    }).catch(() => {
      if (active) {
        setShares([]);
        setError('Could not load shared transactions.');
      }
    });
    return () => { active = false; };
  }, [tab, db, revision]);

  useEffect(() => {
    if (tab !== 'Share') return;
    let active = true;
    setIsSearchingEmails(true);
    const timer = window.setTimeout(() => {
      const query = address.trim().toLowerCase();
      db.listShareableAccounts().then(accounts => {
        if (!active) return;
        const matches = query
          ? accounts.filter(email => email.toLowerCase().includes(query))
          : accounts;
        setEmailSuggestions(matches);
        setHighlightedEmailIdx(-1);
      }).catch(() => {
        if (active) setEmailSuggestions([]);
      }).finally(() => {
        if (active) setIsSearchingEmails(false);
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [address, tab, db]);

  useEffect(() => {
    if (!isEmailDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (!emailWrapRef.current?.contains(event.target as Node)) {
        setIsEmailDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isEmailDropdownOpen]);

  function changeTab(next: Tab) {
    setError('');
    setIsEmailDropdownOpen(false);
    setShares([]);
    setTab(next);
  }

  async function save(shareId?: string) {
    setError('');
    if (!shareId) {
      const trimmed = address.trim().toLowerCase();
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!trimmed || !emailPattern.test(trimmed)) {
        setError('Please enter a valid email address.');
        return;
      }
      if (!selected.length) {
        setError('Please select at least one transaction to share.');
        return;
      }
    }
    setBusy(true);
    try {
      if (shareId) {
        await db.revoke(shareId);
        setShares(current => current.filter(item => item.shareId !== shareId));
      } else {
        await db.share(address, selected, fields);
        setAddress('');
        setDatesOpen(false);
        setDateFrom('');
        setDateTo('');
        setPreset('');
        setChosen([]);
        setIsEmailDropdownOpen(false);
        changeTab('Sent');
      }
      channel.current?.postMessage('refresh');
      refresh(n => n + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update sharing.');
    } finally {
      setBusy(false);
    }
  }

  function applyPreset(next: Exclude<Preset, ''>) {
    setPreset(next);
    if (next === 'week' || next === 'month') {
      const today = new Date();
      const start = new Date(today);
      if (next === 'week') {
        start.setDate(today.getDate() - 7);
      } else {
        start.setMonth(today.getMonth() - 1);
      }
      const from = toIsoDate(start);
      const to = toIsoDate(today);
      setDateFrom(from);
      setDateTo(to);
      setChosen(transactions.filter(row => row.date >= from && row.date <= to).map(row => row.uuid));
      return;
    }

    const count = next === 'last4' ? 4 : 8;
    setDateFrom('');
    setDateTo('');
    const latestIds = [...transactions]
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
      .slice(0, count)
      .map(row => row.uuid);
    setChosen(latestIds);
  }

  return <dialog ref={dialog} className="new-dialog sharing" aria-labelledby="sharing-title"
    onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}>
    <div className="dialog-heading">
      <div><h2 id="sharing-title">Local sharing</h2>
        <small>Share read-only copies with accounts in this browser.</small></div>
      <button aria-label="Close" disabled={busy} onClick={onDismiss}><X size={18}/></button>
    </div>
    <div className="share-content">
      <div className="share-tabs">{tabs.map(name => {
        const Icon = icons[name];
        return <button key={name} disabled={busy} aria-pressed={name === tab}
          onClick={() => { if (name !== tab) changeTab(name); }}><Icon size={15}/>{name}</button>;
      })}</div>
      {tab === 'Share' ? <>
        <div ref={emailWrapRef} className="share-email-wrap">
          <label htmlFor="share-address">Share with</label>
            <div className="share-email-field">
              <Search size={15} className="share-email-icon" aria-hidden="true" />
              <input
                id="share-address"
                type="email"
                autoComplete="off"
                placeholder="Search local accounts by email"
                value={address}
                onFocus={() => setIsEmailDropdownOpen(true)}
                onChange={event => {
                  setAddress(event.target.value);
                  setError('');
                  setIsEmailDropdownOpen(true);
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape' && isEmailDropdownOpen) {
                    event.preventDefault();
                    setIsEmailDropdownOpen(false);
                    return;
                  }
                  if (event.key === 'Tab') setIsEmailDropdownOpen(false);
                  if (!isEmailDropdownOpen || !emailSuggestions.length) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setHighlightedEmailIdx(prev => (prev + 1) % emailSuggestions.length);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setHighlightedEmailIdx(prev => (prev <= 0 ? emailSuggestions.length - 1 : prev - 1));
                  } else if (event.key === 'Enter' && highlightedEmailIdx >= 0) {
                    event.preventDefault();
                    setAddress(emailSuggestions[highlightedEmailIdx]);
                    setError('');
                    setIsEmailDropdownOpen(false);
                  }
                }}
              />
              {isSearchingEmails ? (
                <span className="share-email-trailing" aria-label="Searching accounts">
                  <Loader2 size={15} className="share-email-spin" />
                </span>
              ) : address ? (
                <button
                  type="button"
                  className="share-email-trailing"
                  aria-label="Clear email"
                  onClick={() => {
                    setAddress('');
                    setError('');
                    setIsEmailDropdownOpen(true);
                  }}
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>
          {isEmailDropdownOpen && (
            <div className="share-email-dropdown" role="listbox" aria-label="Matching accounts">
              {isSearchingEmails ? (
                <div className="share-email-status">
                  <Loader2 size={14} className="share-email-spin" />
                  <span>Searching accounts...</span>
                </div>
              ) : emailSuggestions.length > 0 ? (
                emailSuggestions.map((email, idx) => (
                  <button
                    key={email}
                    type="button"
                    role="option"
                    aria-selected={idx === highlightedEmailIdx}
                    onClick={() => {
                      setAddress(email);
                      setError('');
                      setIsEmailDropdownOpen(false);
                    }}
                  >
                    {email}
                  </button>
                ))
              ) : (
                <div className="share-email-status">
                  <span>
                    {address.trim()
                      ? `No matching account found for "${address.trim()}"`
                      : 'No other local accounts on this browser yet'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="share-picker-header">
          <strong>Transactions</strong>
          <div className="share-picker-actions">
            {(dateFrom || dateTo) && <button onClick={() => { setDateFrom(''); setDateTo(''); setPreset(''); }}>Clear dates</button>}
            <button aria-expanded={datesOpen} onClick={() => setDatesOpen(!datesOpen)}>
              <CalendarDays size={14}/>{dateFrom || dateTo ? 'Dates applied' : 'Date range'}
            </button>
          </div>
        </div>
        {datesOpen && <div className="share-date-range">
          <label>From
            <input type="date" value={dateFrom} max={dateTo || undefined}
              onChange={event => { setPreset(''); setDateFrom(event.target.value); }}/>
          </label>
          <label>To
            <input type="date" value={dateTo} min={dateFrom || undefined}
              onChange={event => { setPreset(''); setDateTo(event.target.value); }}/>
          </label>
        </div>}
        <div className="share-presets" role="group" aria-label="Quick select">
          <small>Quick select</small>
          <button type="button" aria-pressed={preset === 'week'} onClick={() => applyPreset('week')}>Last week</button>
          <button type="button" aria-pressed={preset === 'month'} onClick={() => applyPreset('month')}>Last month</button>
          <button type="button" aria-pressed={preset === 'last4'} onClick={() => applyPreset('last4')}>Latest 4</button>
          <button type="button" aria-pressed={preset === 'last8'} onClick={() => applyPreset('last8')}>Latest 8</button>
        </div>
        <div className="share-ledger">
        <div className="share-picker-header">
          <small aria-live="polite">{selected.length} selected{hiddenCount > 0 && ' · ' + hiddenCount + ' hidden by dates'}</small>
          <div className="share-picker-actions">
            {hiddenCount > 0 && <button onClick={() => { setChosen([]); setPreset(''); }}>Clear all</button>}
            {visibleTransactions.length > 0 && (
              <button type="button" onClick={() => {
                setPreset('');
                if (allVisibleSelected) {
                  const visibleIds = new Set(visibleTransactions.map(row => row.uuid));
                  setChosen(chosen.filter(id => !visibleIds.has(id)));
                } else {
                  setChosen(Array.from(new Set([...chosen, ...visibleTransactions.map(row => row.uuid)])));
                }
              }}>
                {allVisibleSelected ? 'Deselect' : 'Select'} {dateFrom || dateTo ? 'visible' : 'all'}
              </button>
            )}
          </div>
        </div>
        <div className="share-picker">
          {!visibleTransactions.length && <p>{transactions.length ? 'No transactions in this date range.' : 'Add a transaction before sharing.'}</p>}
          {visibleTransactions.map(row => <label key={row.uuid}>
            <input type="checkbox" checked={chosen.includes(row.uuid)} onChange={event => {
              setPreset('');
              setChosen(event.target.checked ? [...chosen, row.uuid] : chosen.filter(key => key !== row.uuid));
            }}/>
            <span>{row.counterparty || (row.type === 'credit' ? 'Money received' : 'Money paid')}
              <small>{[displayDate(row.date), displayTime(row.time), row.remarks || row.refId].filter(Boolean).join(' · ')}</small></span>
            <b className={row.type === 'credit' ? 'received' : 'paid'}>{row.type === 'credit' ? '+' : '−'}{currency.format(row.amount)}</b>
          </label>)}
        </div>
        </div>
        <button className="share-action" disabled={busy || !selected.length}
          onClick={() => save()}><Send size={15}/>{selected.length ? 'Share (' + selected.length + ')' : 'Share transactions'}</button>
      </> : <>
        {!shares.length && <div className="share-empty"><TabIcon size={26}/>
          <strong>{tab === 'Sent' ? 'Nothing shared yet' : 'Nothing received yet'}</strong>
          <p>{tab === 'Sent' ? 'You can revoke access here after sharing.' : 'Transactions shared with you will appear here.'}</p>
        </div>}
        {!!shares.length && <p>Shared copies stay separate from your balance and exports.</p>}
        {shares.map(item => <section key={item.shareId}>
          <strong>{tab === 'Sent' ? 'To ' + item.to : 'From ' + item.from}</strong>
          <small>{new Date(item.created).toLocaleString()}</small>
          <Snapshot rows={item.rows}/>
          {tab === 'Sent' && <button disabled={busy} className="underline" onClick={() => save(item.shareId)}>Revoke access</button>}
        </section>)}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </dialog>;
}
