// Returns a Date at 00:00 UTC for any date-like input (e.g. "2026-11-01" or an ISO string)
function toDate(v) {
  if (!v) return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return undefined;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function today() {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
}

function addDays(date, days) {
  return new Date(new Date(date).getTime() + days * 86400000);
}

// ONE date format for the whole app: mm-dd-yy  (example: 03-25-26)
const DATE_FORMAT = 'mm-dd-yy';
const DATE_FORMATS = [DATE_FORMAT];

// Old saved values ('dd-mm-yyyy', 'd-m-Y' ...) and anything the frontend sends are all treated as mm-dd-yy.
const normalizeDateFormat = () => DATE_FORMAT;
const parseDateFormat = () => DATE_FORMAT; // never null -> "date_format must be one of" error can no longer happen

function fmtDate(date) {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCFullYear() % 100)}`;
}

const isoDay = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);

module.exports = { toDate, today, addDays, fmtDate, DATE_FORMAT, DATE_FORMATS, normalizeDateFormat, parseDateFormat, isoDay };