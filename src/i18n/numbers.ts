/** How a language writes its numbers. No `Intl`: browsers do not agree on Azerbaijani, and Node agrees with none of them. */
export interface Numbers {
  /** Whole, with a mark between the thousands. */
  number(v: number): string;
  /** With `digits` digits after the point. */
  decimal(v: number, digits: number): string;
  /** As many digits as it has. */
  plain(v: number): string;
}

/** Gap between thousands that never breaks a line. */
export const GAP = '\u202f';
/** Space between a number and its unit: the two stay on one line. */
export const NB = '\u00a0';

export const numbers = (thousands: string, point: string): Numbers => ({
  number: (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, thousands),
  decimal: (v, digits) => v.toFixed(digits).replace('.', point),
  plain: (v) => String(v).replace('.', point),
});

/** 2 January, 14:05. The year only when it is another one. */
export const moment = (months: string, d: Date, now = new Date()): string => {
  const two = (v: number): string => String(v).padStart(2, '0');
  const year = d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()}${NB}${months.split(' ')[d.getMonth()]}${year}, ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** Ends a sentence; an abbreviation at its end already brought the full stop. */
export const stop = (text: string): string => (text.endsWith('.') ? text : `${text}.`);

/** A short distance in tens of metres, a long one in kilometres. */
export const distance = ({ decimal }: Numbers, km: string, m: string) => (v: number): string =>
  v >= 1000 ? `${decimal(v / 1000, 1)}${NB}${km}` : `${Math.round(v / 10) * 10}${NB}${m}`;
