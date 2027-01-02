import { Direction, TransactionCells } from './TransactionCells';
import { cloudList, sendCloud, shareClient } from './cloudShares';
import type { Account } from './storage';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Cloud, Monitor, ShieldCheck, ChevronDown, CalendarDays, Inbox, Loader2, Search, Send, Share2, X, RefreshCw } from 'lucide-react';
import './sharePage.css';
import { displayDate, displayTime } from './ledgerFormat';
import { shareFields, type forAccount, type Share, type SharedRow, type ShareField, type Transaction } from './storage';

const fields = Object.keys(shareFields) as ShareField[];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const tabs = ['Share', 'Received', 'Sent'] as const;
type Tab = typeof tabs[number];
const icons = { Share: Share2, Received: Inbox, Sent: Send };
type Preset = 'week' | 'month' | 'last4' | 'last8' | '';
type Props = { owner: Account; uid: string; unread: boolean; onDismiss: () => void; db: ReturnType<typeof forAccount>; transactions: Transaction[] };

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function Snapshot({ rows }: { rows: SharedRow[] }) {
  return <ol className="share-rows">{rows.map((row, index) => {
    const debit = row.type === 'debit';
    const description = row.counterparty || (row.type ? debit ? 'Money paid' : 'Money received' : 'Transaction ' + (index + 1));
    return <li key={index}>
      {row.type && <Direction debit={debit}/>}
      <div className="copy-description">
        <strong>{description}</strong>
        <small>{[row.date && displayDate(row.date), row.time && displayTime(row.time), row.paymentMode].filter(Boolean).join(' · ')}</small>
        {row.remarks && <p>{row.remarks}</p>}
        {row.refId && <small>Reference · {row.refId}</small>}
      </div>
      {row.amount !== undefined && <strong className={row.type ? debit ? 'paid' : 'received' : ''}>
        {row.type && (debit ? '−' : '+')}{currency.format(row.amount)}
      </strong>}
    </li>;
  })}</ol>;
}

export default function Sharing({ owner, uid, unread, db, transactions, onDismiss }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const [search,setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const channel = useRef<BroadcastChannel | null>(null);
  const [tab, setTab] = useState<Tab>(unread ? 'Received' : 'Share');
  const [cloud, setCloud] = useState(unread);
  const [included, setIncluded] = useState(fields);
  const [loading, setLoading] = useState(unread);
  const [loadError, setLoadError] = useState('');
  const [recipients, setRecipients] = useState<string[]>([]);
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
  const searchResults = transactions.filter(row => !query ||
    [row.counterparty,row.remarks,row.refId,row.amount,row.type,row.paymentMode,row.date]
      .some(value => String(value ?? '').toLowerCase().includes(query)));
  const visibleTransactions = searchResults.filter(row =>
    (!dateFrom || row.date >= dateFrom) && (!dateTo || row.date <= dateTo)
  ).sort((a,b) => (b.date+b.time).localeCompare(a.date+a.time));
  const selectedIds = new Set(chosen);
  const selected = transactions.filter(row => selectedIds.has(row.uuid));
  const hiddenCount = selected.length - visibleTransactions.filter(row => selectedIds.has(row.uuid)).length;
  const allVisibleSelected = visibleTransactions.length > 0 && visibleTransactions.every(row => selectedIds.has(row.uuid));

  useEffect(() => {
    window.scrollTo(0,0);
    title.current?.focus({preventScroll:true});
    const update = () => refresh(n => n + 1);
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('transactionFlow.shares');
      channel.current.onmessage = update;
    }
    window.addEventListener('focus', update);
    return () => {
      channel.current?.close();
      window.removeEventListener('focus', update);

    };
  }, []);

  useEffect(() => {
    if (tab === 'Share') return;
    let active = true;
    const timer = cloud ? window.setInterval(() => refresh(n => n + 1), 30000) : undefined;
    const request = cloud ? cloudList(owner, uid, tab === 'Sent') : db.listShares(tab === 'Sent' ? 'sender' : 'recipient');
    request.then(async list => {
      if (!active) return;
      setLoading(false);
      setLoadError('');
      setShares(list);
      if (cloud && tab === 'Received' && list.length && unread && !document.hidden) {
        const client = await shareClient(owner, uid);
        for (let i = 0; active && i < list.length; i += 50) {
          const ids = list.slice(i, i + 50).map(item => item.shareId);
          await client.from('transaction_shares').update({ seen: true }).eq('recipient', uid).in('id', ids);
        }
        if (active) window.dispatchEvent(new Event('tf-share-change'));
      }
    }).catch(() => {
      if (active) {
        setShares([]);
        setLoading(false);
        setLoadError(cloud ? 'Cloud shares unavailable. Check your connection and sign in again.' : 'Could not load shared transactions.');
      }
    });
    return () => { active = false; clearInterval(timer); };
  }, [tab, db, revision, cloud, uid, owner, unread]);

  useEffect(() => {
    if (tab !== 'Share' || cloud) return;
    let active = true;
    setIsSearchingEmails(true);
    const timer = window.setTimeout(() => {
      const query = address.trim().toLowerCase();
      db.listShareableAccounts().then(accounts => {
        if (!active) return;
        const matches = query
          ? accounts.filter(email => email.toLowerCase().includes(query))
          : accounts;
        setEmailSuggestions(matches.filter(email => !recipients.includes(email.toLowerCase())));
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
  }, [address, tab, db, cloud, recipients]);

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
    setLoading(next !== 'Share');
    setLoadError('');
    setTab(next);
    window.scrollTo(0,0);
  }

  function collect(value: string) {
    const emails = value.toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const combined = [...new Set([...recipients, ...emails])];
    if (!combined.length || combined.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      setError('Enter a valid email for each recipient.');
      return;
    }
    if (combined.length > 20) {
      setError('Choose up to 20 recipients.');
      return;
    }
    return combined;
  }

  function addRecipient(value: string) {
    const next = collect(value);
    if (!next) return;
    setRecipients(next);
    setAddress('');
    setError('');
    setHighlightedEmailIdx(-1);
    setIsEmailDropdownOpen(false);
  }

  async function save(shareId?: string) {
    setError('');
    const targets = shareId ? [] : collect(address);
    if (!targets) return;
    if (!shareId) {
      if (!selected.length) {
        setError('Please select at least one transaction to share.');
        return;
      }
    }
    setBusy(true);
    try {
      if (shareId) {
        if (cloud) {
          const client = await shareClient(owner, uid);
          const { error } = await client.from('transaction_shares').delete().eq('sender', uid).eq('id', shareId);
          if (error) throw new Error('Could not revoke access. Try again.');
        } else await db.revoke(shareId);
        setShares(current => current.filter(item => item.shareId !== shareId));
      } else {
        if (cloud) {
          const rows = await db.snapshotRows(selected, included);
          await sendCloud(owner, uid, targets, rows);
        } else await db.share(targets, selected, included);
        setRecipients([]);
        setAddress('');
        setDatesOpen(false);
        setDateFrom('');
        setDateTo('');
        setPreset('');
        setChosen([]);
        setSearch('');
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
      setChosen(searchResults.filter(row => row.date >= from && row.date <= to).map(row => row.uuid));
      return;
    }

    const count = next === 'last4' ? 4 : 8;
    setDateFrom('');
    setDateTo('');
    const latestIds = [...searchResults]
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
      .slice(0, count)
      .map(row => row.uuid);
    setChosen(latestIds);
  }

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !busy && !document.querySelector('dialog[open]')) onDismiss();
    }
    window.addEventListener('keydown',escape);
    return () => window.removeEventListener('keydown',escape);
  },[onDismiss,busy]);

  return <section className="sharing share-page" aria-labelledby="sharing-title">
    <button className="return-ledger" disabled={busy} onClick={onDismiss}><ArrowLeft size={16}/>Back to transactions</button>
    <div className="share-title">
      <div className="share-identity">
        <span><Share2 size={22}/></span>
        <div><h2 id="sharing-title" ref={title} tabIndex={-1}>Share transactions</h2>
          <p>{cloud ? 'Share across devices' : 'Share on this browser only'}</p>
        </div>
      </div>
      <div className="share-switch">
        {[false, true].map(remote => <button key={String(remote)} disabled={busy || (remote && !uid)}
          aria-pressed={cloud === remote} onClick={() => {
            if (remote === cloud) return;
            setCloud(remote);
            setRecipients([]);
            setAddress('');
            setEmailSuggestions([]);
            setIsSearchingEmails(false);
            changeTab(remote && unread ? 'Received' : tab);
          }}>{remote ? <Cloud size={16}/> : <Monitor size={16}/>}{remote ? (unread ? 'Cloud • New' : 'Cloud') : 'This browser'}</button>)}
      </div>
    </div>
      <div className="share-tabs">{tabs.map(name => {
        const Icon = icons[name];
        return <button key={name} disabled={busy} aria-pressed={name === tab}
          onClick={() => { if (name !== tab) changeTab(name); }}><Icon size={15}/>{name}</button>;
      })}</div>

    <div className="share-content">
      {tab === 'Share' ? <div className="share-layout">
        <div className="share-source">
        <div className="share-picker-header">
          <h3>Transactions <small>{visibleTransactions.length}</small></h3>
          <div className="share-picker-actions">
            {(dateFrom || dateTo) && <button onClick={() => { setDateFrom(''); setDateTo(''); setPreset(''); }}>Clear dates</button>}
            <button aria-expanded={datesOpen} onClick={() => setDatesOpen(!datesOpen)}>
              <CalendarDays size={14}/>{dateFrom || dateTo ? 'Dates applied' : 'Date range'}
            </button>
          </div>
        </div>
        <label className="share-search"><Search size={17}/><input type="search" aria-label="Search transactions" placeholder="Search name, amount or reference" value={search} onChange={e => { setPreset(''); setSearch(e.target.value); }}/></label>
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
          <small aria-live="polite">{selected.length} selected{hiddenCount > 0 && ' · ' + hiddenCount + ' hidden by filters'}</small>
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
                {allVisibleSelected ? 'Deselect' : 'Select'} {query || dateFrom || dateTo ? 'visible' : 'all'}
              </button>
            )}
          </div>
        </div>
        <div className="share-picker">
          {!visibleTransactions.length && <p>{transactions.length ? 'No matching transactions. Try another search or date range.' : 'Add a transaction before sharing.'}</p>}
          {visibleTransactions.map(row => <label className="entry" key={row.uuid}>
            <input type="checkbox" checked={selectedIds.has(row.uuid)} onChange={event => {
              setPreset('');
              setChosen(event.target.checked ? [...chosen, row.uuid] : chosen.filter(key => key !== row.uuid));
            }}/>
            <TransactionCells tx={row}/>
          </label>)}
        </div>
        </div>

        </div>
        <aside className="share-compose">
          <div className="share-cover">
            <small>{cloud ? 'Cloud sharing' : 'This browser'}</small>
            <strong aria-live="polite">{selected.length} selected</strong>
            <svg viewBox="0 0 144 96" aria-hidden="true" fill="none" stroke="currentColor">
              {Array.from({length:9},(_,i) => <path key={i} opacity={1-i*.09} transform={'translate(0 '+i*4+')'} d="M16 32 120 5 92 55 63 39 100 17 50 34Z"/>)}
              <path fill="#b9ddff" stroke="none" d="M16 32 120 5 92 55 63 39 100 17 50 34Z"/>
            </svg>
          </div>
          <div className="share-options">
        <div ref={emailWrapRef} className="share-email-wrap">
          <label htmlFor="share-address">Recipients</label>
          <small>Add up to 20 emails, separated by commas.</small>
          <div className="share-recipients">{recipients.map(email =>
            <button key={email} disabled={busy} aria-label={'Remove ' + email} onClick={() => {
              setRecipients(recipients.filter(item => item !== email));
              setError('');
            }}><span>{email}</span><X size={14}/></button>)}</div>
          <div className="share-recipient-entry">
            <div className="share-email-field">
              <Search size={15} className="share-email-icon" aria-hidden="true" />
              <input
                id="share-address"
                type="text" inputMode="email" disabled={busy}
                autoComplete="off"
                placeholder={cloud ? 'Cloud account email' : 'Search local accounts'}
                value={address}
                onFocus={() => setIsEmailDropdownOpen(!cloud)}
                onChange={event => {
                  setAddress(event.target.value);
                  setHighlightedEmailIdx(-1);
                  setError('');
                  setIsEmailDropdownOpen(!cloud);
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape' && isEmailDropdownOpen) {
                    event.preventDefault();
                    setIsEmailDropdownOpen(false);
                    return;
                  }
                  if (event.key === 'Enter' || event.key === ',') {
                    event.preventDefault();
                    addRecipient(isEmailDropdownOpen && highlightedEmailIdx >= 0
                      ? emailSuggestions[highlightedEmailIdx] ?? address : address);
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
                    setIsEmailDropdownOpen(!cloud);
                  }}
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>
            <button className="add-recipient" disabled={busy || !address.trim()} onClick={() => addRecipient(address)}>Add</button>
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
                    onClick={() => addRecipient(email)}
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

        <details><summary>Details to share <span>{included.length} of {fields.length}</span><ChevronDown size={16}/></summary>
          <div className="share-fields">{fields.map(field => <label key={field}>
            <input type="checkbox" checked={included.includes(field)} onChange={event => setIncluded(event.target.checked
              ? [...included, field] : included.filter(key => key !== field))}/>{shareFields[field]}
          </label>)}</div>
        </details>
        <button className="share-action" disabled={busy || !selected.length || !included.length}
          onClick={() => save()}><Send size={15}/>{cloud ? 'Cloud · ' : ''}{selected.length ? 'Share (' + selected.length + ')' : 'Share transactions'}</button>

          {error && <p role="alert">{error}</p>}
          <div className="share-privacy"><ShieldCheck size={17}/><small>{cloud ? 'Read-only copies across devices.' : 'Read-only copies in this browser only.'} {!uid && 'Sign in to Sync for cloud sharing.'}</small></div>
          </div>
        </aside>
      </div> : <div className="share-history">
        {loading && <p role="status">Loading shares…</p>}
        {loadError && <p role="alert">{loadError} <button onClick={() => refresh(n => n + 1)}>Retry</button></p>}
        {!loading && !loadError && !shares.length && <div className="share-empty share-welcome">
          <div className="receipt-art" aria-hidden="true">
            <svg viewBox="0 0 240 180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
              <ellipse cx="119" cy="149" rx="82" ry="12" fill="currentColor" stroke="none" opacity=".09"/>
              <path d="M46 107 72 72h96l26 35-10 31H58Z" fill="#abc9ff"/>
              <path d="M62 106 79 83h82l16 23" fill="#517cda"/>
              <g transform="rotate(-8 120 88)">
                <path d="M83 121V23l10 6 9-6 9 6 9-6 9 6 9-6 9 6 10-6v98Z" fill="var(--paper)"/>
                <path d="M97 73h44M97 83h29M97 95h44" opacity=".42" strokeDasharray="40 6"/>
                <path d="M97 43h14m-14 5h14m-11-5c10 0 10 10-2 10l9 9"/>
                <path d="M124 54h18" strokeWidth="5"/>
              </g>
              <path d="M46 107h48l8 12h36l8-12h48v27q0 10-10 10H56q-10 0-10-10Z" fill="#356ce0" stroke="#2453b7"/>
              <path d="M106 132h28" stroke="white" strokeWidth="3"/>
              <circle cx="168" cy="55" r="19" fill="#087e73" stroke="var(--paper)" strokeWidth="3"/>
              <path d="M168 47v16m-7-7 7 7 7-7" stroke="white" transform={tab==='Sent'?'rotate(180 168 55)':undefined}/>
              <path d="M50 52h12m-6-6v12m138 23h8m-4-4v8M35 87h6m-3-3v6"/>
            </svg>
          </div>
          <div className="share-message">
            <h3>{tab === 'Sent' ? 'Nothing shared yet' : 'Nothing received yet'}</h3>
            <p>{tab === 'Sent' ? 'Choose transactions and recipients to send a read-only copy. You can revoke access here later.'
              : cloud ? 'Ask the sender to select Cloud and use your account email. Shared transactions will appear here.'
              : 'Ask the sender to select This browser and share with your email on this device.'}</p>
            {tab==='Sent' ? <button onClick={()=>changeTab('Share')}><Share2 size={16}/>Start sharing</button>
              : <button onClick={()=>refresh(n=>n+1)}><RefreshCw size={16}/>Check for shares</button>}
          </div>
          <div className="share-note"><ShieldCheck size={17}/>Shared copies stay separate from your balance and exports.</div>
        </div>}
        {!!shares.length && <p>Shared copies stay separate from your balance and exports.</p>}
        {shares.map(item => <section key={item.shareId}>
          <strong>{tab === 'Sent' ? 'To ' + item.to : 'From ' + item.from}</strong>
          <small>{new Date(item.created).toLocaleString()}</small>
          <Snapshot rows={item.rows}/>
          {tab === 'Sent' && <button disabled={busy} className="underline" onClick={() => save(item.shareId)}>Revoke access</button>}
        </section>)}

      {error && <p role="alert">{error}</p>}
      </div>}
    </div>
  </section>;
}
