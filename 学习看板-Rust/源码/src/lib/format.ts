export const DAY_MS = 86_400_000;

export function startOfDay(value: number | Date): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function nextDayStart(value: number | Date): number {
  return addDays(startOfDay(value), 1);
}

export function startOfWeekMonday(value: number | Date): number {
  const date = new Date(startOfDay(value));
  const day = date.getDay();
  const distance = day === 0 ? 6 : day - 1;
  date.setDate(date.getDate() - distance);
  return date.getTime();
}

export function addDays(value: number | Date, amount: number): number {
  const date = new Date(value);
  date.setDate(date.getDate() + amount);
  return date.getTime();
}

export function dateKey(value: number | Date): string {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return null;
  return date.getTime();
}

export function isWeekend(value: number | Date): boolean {
  const day = new Date(value).getDay();
  return day === 0 || day === 6;
}

export function formatTimer(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export function formatMinutesCN(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  if (minutes > 0 && rounded === 0) return '不足1分';
  if (rounded < 60) return `${rounded}分`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours}时` : `${hours}时${String(rest).padStart(2, '0')}分`;
}

export function formatMsCN(ms: number): string {
  return formatMinutesCN(ms / 60_000);
}

export function formatDateCN(value: number | Date, withYear = false): string {
  const date = new Date(value);
  const base = `${date.getMonth() + 1}月${date.getDate()}日`;
  return withYear ? `${date.getFullYear()}年${base}` : base;
}

export function formatMonthDayShort(value: number | Date): string {
  const date = new Date(value);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatWeekdayCN(value: number | Date): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][
    new Date(value).getDay()
  ];
}

export function formatTimeHM(value: number): string {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
}

export function formatTimeRange(startTs: number, endTs: number): string {
  return `${formatTimeHM(startTs)}–${formatTimeHM(endTs)}`;
}

export function formatRangeCaption(startTs: number, endTs: number): string {
  const start = new Date(startTs);
  const end = new Date(endTs);
  if (dateKey(start) === dateKey(end)) {
    return formatDateCN(start);
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `${start.getMonth() + 1}月${start.getDate()}日–${formatDateCN(end)}`;
  }
  return `${formatDateCN(start, true)}–${formatDateCN(end, true)}`;
}

export function toDatetimeLocal(value: number): string {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
