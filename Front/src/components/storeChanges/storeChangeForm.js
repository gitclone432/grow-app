import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';

/**
 * 'YYYY-MM-DD', or '' when there is no usable date. While a year is being typed
 * the picker reports 0002, 0020, 0202…, so those count as not entered yet.
 */
export const toDay = (date) =>
  (date && isValid(date) && date.getFullYear() >= 2000 ? format(date, 'yyyy-MM-dd') : '');

export function emptyForm() {
  const today = new Date();
  return { mode: 'single', startDate: today, endDate: today, store: null, changeType: '', remarks: '' };
}

export function formFromRecord(record) {
  return {
    mode: record.startDate === record.endDate ? 'single' : 'range',
    startDate: parseISO(record.startDate),
    endDate: parseISO(record.endDate),
    store: record.sellerId ? { id: record.sellerId, name: record.storeName } : null,
    changeType: record.changeType,
    remarks: record.remarks || '',
  };
}

/** Returns { field: message } for everything that still needs attention. */
export function validateForm(form) {
  const errors = {};
  const start = toDay(form.startDate);
  const end = toDay(form.endDate);
  if (!start) errors.startDate = 'Enter a date';
  if (form.mode === 'range') {
    if (!end) errors.endDate = 'Enter an end date';
    else if (start && end < start) errors.endDate = 'Must be on or after the start';
  }
  if (!form.store) errors.store = 'Choose a store';
  if (!form.changeType) errors.changeType = 'Choose a change';
  return errors;
}

export function payloadFromForm(form) {
  const startDate = toDay(form.startDate);
  return {
    startDate,
    endDate: form.mode === 'single' ? startDate : toDay(form.endDate),
    sellerId: form.store.id,
    changeType: form.changeType,
    remarks: form.remarks,
  };
}

/** "18 Dec 2026", "12 – 18 Dec 2026", "28 Nov – 4 Dec 2026" */
export function formatPeriod(startDay, endDay) {
  const start = parseISO(startDay);
  const last = format(parseISO(endDay), 'd MMM yyyy');
  if (startDay === endDay) return last;
  if (startDay.slice(0, 7) === endDay.slice(0, 7)) return `${format(start, 'd')} – ${last}`;
  if (startDay.slice(0, 4) === endDay.slice(0, 4)) return `${format(start, 'd MMM')} – ${last}`;
  return `${format(start, 'd MMM yyyy')} – ${last}`;
}

/** Length of a period in days, and which day today is when it is running. */
export function periodProgress(startDay, endDay) {
  const start = parseISO(startDay);
  const days = differenceInCalendarDays(parseISO(endDay), start) + 1;
  const day = differenceInCalendarDays(new Date(), start) + 1;
  return { days, day, running: days > 1 && day >= 1 && day <= days };
}
