import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import CategoryField from './CategoryField';
import { v4 as uuidv4 } from 'uuid';
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarDays, Check, ChevronDown, Clock3, Search, Smartphone, Wallet, X } from 'lucide-react';
import { formatCurrentTime, localDay, twoDigits } from './ledgerFormat';
import type { Transaction, paymentModeType } from './storage';

interface Fields {
  date: string;
  time: string;
  amount: number | string; // form input always provides string
  counterparty: string;
  remarks: string;
  refId?: string;
  category?: string;
  type: 'debit' | 'credit';
  paymentMode: paymentModeType;
}

const commonCategories = ['Groceries', 'Housing', 'Travel', 'Food', 'Bills', 'Salary', 'Health', 'Other'];

interface Props {
  onAddTransaction: (tx: Transaction) => Promise<void>;
  onDismiss: () => void;
  counterpartys: string[];
  categories?: string[]; // used before, offered as suggestions
  // Shared spaces reuse this dialog with the options below.
  title?: string;
  submitLabel?: string;
  hint?: string;
  initial?: Partial<Fields>;
  expenseOnly?: boolean;
  amountLocked?: boolean;
  maxLength?: { party: number; remarks: number };
  issue?: string; // blocks saving and is shown next to the save button
  onAmount?: (value: string) => void;
  children?: ReactNode; // extra required fields
  footerOption?: ReactNode;
}

export default function TransactionForm({
  onAddTransaction, counterpartys, categories = [], onDismiss, title = 'New transaction', submitLabel = 'Save transaction', hint = '',
  initial, expenseOnly, amountLocked, maxLength, issue, onAmount, children, footerOption,
}: Props) {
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

  const { control, register, handleSubmit, watch, setValue, clearErrors, formState: { errors, isSubmitting } } = useForm<Fields>({
    defaultValues: {
      date: localDay(),
      type: 'debit',
      paymentMode: '',
      time: formatCurrentTime(),
      counterparty: '',
      category: '',
      ...initial,
    }
  });

  const date = watch('date');
  // Shared entries saved before times were recorded have none.
  const time = watch('time');
  const [hour, minute] = (time || '00:00').split(':').map(Number);
  const updateTime = (h: number, m: number) =>
    setValue('time', twoDigits(h) + ':' + twoDigits(m), { shouldDirty: true });

  const [showExtras, setShowExtras] = useState(Boolean(initial && (initial.paymentMode || initial.counterparty || initial.refId || initial.remarks)));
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

  const suggestions = [...new Set([...commonCategories, ...categories.map(item => item.trim()).filter(Boolean)])];
  const categoryField = (
    <Controller name="category" control={control} render={({ field }) =>
      <CategoryField className={expenseOnly ? undefined : 'space-category'} options={suggestions}
        value={field.value ?? ''} onChange={field.onChange}/>}/>
  );

  const counterpartyField = register('counterparty');

  const [notice, setNotice] = useState('');
  const onSubmit: SubmitHandler<Fields> = async (data) => {
    if (issue) {
      setNotice(issue);
      return;
    }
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
      category: data.category?.trim() || '',
    };

    try {
      await onAddTransaction(newTransaction);

      setIsUserDropdownOpen(false);
    } catch (error) {
      setNotice(onAmount && error instanceof Error ? error.message : 'Could not save. Please try again.');
      return;
    }

    await dismiss();
  };

  return (
    <dialog ref={dialogRef} className="new-dialog entry-dialog" aria-labelledby="new-heading"
      onCancel={event => { event.preventDefault(); if (!isSubmitting) dismiss(); }}
      onClick={event => {
        if (event.target === event.currentTarget && !isSubmitting) dismiss();
      }}>
      <div className="dialog-heading">
        <h2 id="new-heading"><Wallet size={17} aria-hidden="true"/>{title}</h2>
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
                readOnly={amountLocked}
                {...register('amount', {
                  required: 'Amount is required',
                  valueAsNumber: true,
                  onChange: event => onAmount?.(event.target.value),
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
        {!expenseOnly && <fieldset>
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
        </fieldset>}
        {expenseOnly && categoryField}
        {expenseOnly && children}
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
              <select id="time" aria-label="Hour" value={time ? hour % 12 || 12 : ''}
                onChange={e => updateTime(Number(e.target.value) % 12 + (hour >= 12 ? 12 : 0), minute)}>
                {!time && <option value="" disabled>--</option>}
                {Array.from({length: 12}, (_, i) => <option key={i} value={i + 1}>{twoDigits(i + 1)}</option>)}
              </select>
              <span>:</span>
              <select aria-label="Minute" value={time ? minute : ''} onChange={e => updateTime(hour, Number(e.target.value))}>
                {!time && <option value="" disabled>--</option>}
                {Array.from({length: 60}, (_, i) => <option key={i} value={i}>{twoDigits(i)}</option>)}
              </select>
              {['AM', 'PM'].map((period, i) => (
                <button key={period} type="button" aria-pressed={!!time && Math.floor(hour / 12) === i}
                  onClick={() => updateTime(hour % 12 + i * 12, minute)}>{period}</button>
              ))}
            </div>
          </div>
        </div>
        {!expenseOnly && categoryField}
        {!expenseOnly && children}
      </div>
      <button type="button" className="extras-toggle" aria-expanded={showExtras} aria-controls="optional-fields"
        onClick={() => setShowExtras(open => !open)}>
        Optional details <small aria-hidden="true">Payment mode, reference &amp; notes</small><ChevronDown size={16}/>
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
                id="party" type="text" maxLength={maxLength?.party}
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
          <input id="reference" maxLength={maxLength?.party} {...register('refId')} placeholder="e.g. INV-12345" className={getInputClass(false)}/>
        </div>
        <div>
          <label htmlFor="remarks">Remarks <small>(optional)</small></label>
          <textarea id="remarks" maxLength={maxLength?.remarks} rows={2} {...register('remarks')} placeholder="What was this transaction for?" className={getInputClass(false)}/>
        </div>
      </div>
      <footer>
        <span role="status">{notice || hint}</span>
        {footerOption}
        {!footerOption && <button className="entry-cancel" type="button" disabled={isSubmitting} onClick={dismiss}>Cancel</button>}
        <button type="submit" disabled={isSubmitting}><Check size={18}/>{isSubmitting ? 'Saving…' : submitLabel}</button>
      </footer>
    </form>
    </dialog>
  );
}
