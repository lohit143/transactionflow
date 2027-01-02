import { ArrowUpRight, ArrowDownLeft, Banknote, Smartphone } from 'lucide-react';
import { displayDate, displayTime } from './ledgerFormat';
import type { Transaction } from './storage';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function Direction({debit}: {debit: boolean}) {
  return <span className={debit ? 'direction paid' : 'direction received'}>
    {debit ? <ArrowUpRight size={18}/> : <ArrowDownLeft size={18}/>}
  </span>;
}

export function TransactionCells({tx}: {tx: Transaction}) {
  const debit = tx.type === 'debit';
  const Method = tx.paymentMode === 'cash' ? Banknote : Smartphone;
  const type = debit ? 'Debit' : 'Credit';
  const name = tx.counterparty || (debit ? 'Money paid' : 'Money received');
  return <>
    <span className="identity">
      <Direction debit={debit}/>
      <span className="entry-copy">
        <strong>{name}</strong>
        <small className="row-note">{tx.remarks || tx.category || (tx.refId ? 'Ref. ' + tx.refId : type)}</small>
      </span>
    </span>
    <span className="when">{displayDate(tx.date)}<small>{displayTime(tx.time)}</small></span>
    <span className="mode capitalize">{tx.paymentMode ? <><Method size={15}/>{tx.paymentMode}</> : '—'}</span>
    <strong className={debit ? 'paid' : 'received'}>{debit ? '−' : '+'}{currency.format(tx.amount)}</strong>
  </>;
}
