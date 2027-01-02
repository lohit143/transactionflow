import { jsPDF } from 'jspdf';
import type { Filters, Transaction } from './App';

const navy = '#102D50';
const muted = '#50647A';
const green = '#08745B';
const red = '#B13837';
const amount = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const titleCase = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : '-';

export function exportStatement(
  transactions: Transaction[], filters: Filters, today: string,
  date: (s: string) => string, time: (s: string) => string,
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  doc.setProperties({ title: 'Transaction report', author: 'Transaction Flow' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const left = 36, right = width - left, inner = right - left;
  const bottom = height - 62;
  const text = (value: string, x: number, y: number, size = 10, color = navy,
    bold = false, align: 'left' | 'right' | 'center' = 'left', limit = inner) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
    const measured = doc.getTextWidth(value);
    if (measured > limit) doc.setFontSize(size * limit / measured);
    doc.text(value, x, y, { align });
  };
  const rule = (y: number) => doc.setDrawColor('#DCE4EE').setLineWidth(0.65).line(left, y, right, y);

  // Keep Latin text selectable. Let the browser shape other scripts, including Bangla.
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const scale = 4;
  const font = '40px "Segoe UI", "Nirmala UI", sans-serif';
  const unicode = /[^\x20-\x7e]/;
  const wrap = (value: string, max: number): string[] => {
    const clean = value.trim().replace(/\s+/g, ' ');
    if (!unicode.test(clean)) {
      doc.setFont('helvetica', 'normal').setFontSize(10);
      return doc.splitTextToSize(clean, max);
    }
    ctx.font = font;
    const lines: string[] = [];
    let line = '';
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    for (const word of clean.split(' ')) {
      if (line && ctx.measureText(line + ' ' + word).width > max * scale) {
        lines.push(line);
        line = '';
      }
      if (line) line += ' ';
      for (const { segment } of segments.segment(word)) {
        if (line && ctx.measureText(line + segment).width > max * scale) {
          lines.push(line);
          line = '';
        }
        line += segment;
      }
    }
    return [...lines, line];
  };
  const lineText = (line: string, x: number, y: number, max: number, secondary = false) => {
    const color = secondary ? muted : navy;
    if (!unicode.test(line)) return text(line, x, y, secondary ? 9 : 10, color, false, 'left', max);
    canvas.width = max * scale + 8;
    canvas.height = 18 * scale;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(line, 4, 12 * scale);
    doc.addImage(canvas, 'PNG', x - 1, y - 12, max + 2, 18);
  };

  const rows = [...transactions].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  let credit = 0, debit = 0;
  for (const tx of rows) {
    if (tx.type === 'credit') credit += tx.amount;
    else debit += tx.amount;
  }
  const start = filters.startDate || rows.at(-1)?.date;
  const end = filters.endDate || rows[0]?.date;
  const period = start && end ? (start === end ? date(start) : date(start) + '  -  ' + date(end))
    : start ? 'From ' + date(start) : end ? 'Through ' + date(end) : 'All dates';
  const scope = [
    filters.type !== 'all' && titleCase(filters.type),
    filters.paymentMode !== 'all' && titleCase(filters.paymentMode),
    filters.searchTerm.trim() && 'Search: ' + filters.searchTerm.trim(),
  ].filter(Boolean).join('  /  ');

  function masthead() {
    doc.setFillColor(navy).circle(left + 11, 37, 11, 'F');
    text('TF', left + 11, 40, 8, '#FFFFFF', true, 'center');
    text('Transaction Flow', left + 40, 41, 12, navy, true);
    text('Generated ' + date(today), right, 40, 9, muted, false, 'right');
    rule(60);
  }
  masthead();
  text('Transaction report', left, 98, 24, navy, true);
  text(period, left, 119, 11, muted);
  text(rows.length + (rows.length === 1 ? ' transaction' : ' transactions'), right, 119, 10, muted, false, 'right');
  let y = 138;
  if (scope) {
    const lines = wrap(scope, inner - 6);
    lineText(lines.length > 1 ? lines[0] + '...' : lines[0], left, y, inner, true);
    y += 18;
  }

  const third = inner / 3;
  doc.setFillColor('#F1F5FA').roundedRect(left, y, inner, 76, 7, 7, 'F');
  doc.setFillColor(navy).roundedRect(left, y, third, 76, 7, 7, 'F');
  doc.setDrawColor('#D4DFEB').line(left + 2 * third, y + 15, left + 2 * third, y + 61);
  function metric(index: number, label: string, value: number, color: string) {
    const x = left + index * third + 15;
    text(label, x, y + 24, 10, index ? muted : '#D4E5FB', true);
    text('INR ' + amount.format(value), x, y + 52, index ? 16 : 18, color, true, 'left', third - 30);
  }
  metric(0, 'Net balance', credit - debit, '#FFFFFF');
  metric(1, 'Total credit', credit, green);
  metric(2, 'Total debit', debit, red);
  y += 106;

  function tableHead() {
    text('Transaction details', left, y, 13, navy, true);
    text('Amounts in INR', right, y, 9, muted, false, 'right');
    y += 11;
    doc.setFillColor(navy).roundedRect(left, y, inner, 29, 4, 4, 'F');
    ['Date & time', 'Name / Reference', 'Remarks', 'Type / Mode'].forEach((label, i) =>
      text(label, [46, 131, 261, 381][i], y + 18, 9, '#FFFFFF', true));
    text('Amount', right - 10, y + 18, 9, '#FFFFFF', true, 'right');
    y += 29;
  }
  function nextPage() {
    doc.addPage();
    masthead();
    y = 87;
    tableHead();
  }
  tableHead();
  if (!rows.length) text('No transactions match this selection.', width / 2, y + 34, 11, muted, false, 'center');

  const capacity = () => Math.floor((bottom - y - 18) / 15);
  for (const tx of rows) {
    const names = wrap(tx.counterparty || '-', 116);
    const refs = tx.refId ? wrap('Ref: ' + tx.refId, 116) : [];
    const identity = [...names, ...refs];
    const notes = wrap(tx.remarks || (tx.category ? '' : '-'), 106).filter(Boolean);
    const remarks = [...notes, ...(tx.category ? wrap('Category: ' + tx.category, 106) : [])];
    const count = Math.max(2, identity.length, remarks.length);
    const incoming = tx.type === 'credit';
    const color = incoming ? green : red;
    // Keep normal entries intact and split oversized notes across continuation pages.
    if (capacity() < count && count <= Math.floor((bottom - 127 - 18) / 15)) nextPage();
    for (let offset = 0; offset < count;) {
      if (capacity() < 2) nextPage();
      const lines = Math.min(count - offset, capacity());
      const baseline = y + 19;
      if (!offset) {
        text(date(tx.date), 46, baseline, 9.5, navy, true, 'left', 78);
        text(time(tx.time), 46, baseline + 15, 9, muted);
        text(titleCase(tx.type), 381, baseline, 10, color, true);
        text(titleCase(tx.paymentMode), 381, baseline + 15, 9, muted);
        text((incoming ? '+' : '-') + amount.format(tx.amount), right - 10, baseline, 11, color, true, 'right', 100);
      } else {
        text('Continued', 46, baseline, 9, muted);
      }
      for (let i = 0; i < lines; i++) {
        const n = offset + i;
        if (identity[n]) lineText(identity[n], 131, baseline + i * 15, 116, n >= names.length);
        if (remarks[n]) lineText(remarks[n], 261, baseline + i * 15, 106, n >= notes.length);
      }
      y += 18 + lines * 15;
      rule(y);
      offset += lines;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    rule(height - 44);
    text('Transaction Flow', left, height - 25, 9, muted, true);
    text('Page ' + page + ' of ' + pages, right, height - 25, 9, muted, false, 'right');
  }
  doc.save('transactions_' + today + '.pdf');
}
