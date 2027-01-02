const ledgerDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : ledgerDate.format(date);
}

export function displayTime(time: string) {
  const match = /^(\d{1,2}):([0-5]\d)(?::\d{2})?$/.exec(time);
  if (!match || Number(match[1]) > 23) return time;
  const hour = Number(match[1]);
  return (hour % 12 || 12) + ':' + match[2] + (hour >= 12 ? ' PM' : ' AM');
}

export function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), twoDigits(date.getMonth() + 1), twoDigits(date.getDate())].join('-');
}

export function twoDigits(n: number) {
  return String(n).padStart(2, '0');
}

export const formatCurrentTime = () => {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
}
