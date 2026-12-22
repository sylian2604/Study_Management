'use strict';

const plannerKinds = ['task', 'event', 'resource', 'roadmap', 'goal', 'daily'];
const plannerZone = 'Asia/Ho_Chi_Minh';
const plannerDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: plannerZone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const plannerTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: plannerZone, dateStyle: 'short', timeStyle: 'short',
});

function parsePlannerEntry(entry) {
  if (!isRecord(entry) || !isEntryId(entry.id) || !plannerKinds.includes(entry.kind) ||
      typeof entry.title !== 'string' || !entry.title.trim() || entry.title.length > 160) return null;
  const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
  const safeUrl = value => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048 ? url.href : '';
    } catch { return ''; }
  };
  const dueAt = validDate(entry.dueAt);
  const plannedAt = validDate(entry.plannedAt);
  const subjectId = isEntryId(entry.subjectId) ? entry.subjectId : null;
  const url = entry.kind === 'resource' ? safeUrl(entry.url) : '';
  if (entry.kind === 'task' && (!subjectId || !dueAt || (plannedAt && plannedAt > dueAt))) return null;
  if (entry.kind === 'daily' && (!plannedAt || dueAt || subjectId)) return null;
  if (entry.kind === 'event' && !plannedAt) return null;
  if (entry.kind === 'resource' && (!subjectId || !url)) return null;
  if (entry.kind === 'roadmap' && !subjectId) return null;
  return {id: entry.id, kind: entry.kind, title: entry.title.trim(), subjectId,
    note: typeof entry.note === 'string' ? entry.note.trim().slice(0, 4000) : '',
    dueAt, plannedAt, url, done: ['daily', 'task'].includes(entry.kind) && entry.done === true, week: Number.isInteger(entry.week) && entry.week >= 1 && entry.week <= 99 ? entry.week : null};
}

function plannerDay(date = new Date()) {
  const parts = Object.fromEntries(plannerDateFormat.formatToParts(date).map(({type, value}) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

function plannerShiftDay(day, delta) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function plannerWeekStart(day) {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return plannerShiftDay(day, -((weekday + 6) % 7));
}

function plannerInputToIso(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value || '')) return null;
  const instant = new Date(value + ':00+07:00');
  return Number.isFinite(instant.getTime()) ? instant.toISOString() : null;
}

function plannerIsoToInput(value) {
  return value ? new Date(Date.parse(value) + 7 * 60 * 60 * 1000).toISOString().slice(0, 16) : '';
}

function parseRoadmapCsv(source) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted && char === '"' && source[i + 1] === '"') {
      field += '"';
      i++;
    } else if (char === '"' && (quoted || field === '')) {
      quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\r' || char === '\n')) {
      row.push(field);
      field = '';
      if (char === ',') continue;
      if (char === '\r' && source[i + 1] === '\n') i++;
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  row.push(field);
  if (row.some(value => value.trim())) rows.push(row);
  const columns = (rows.shift() || []).map(value => value.trim().toLowerCase());
  if (!columns.includes('title')) throw new Error('The CSV must include a title column. Week and note are optional.');
  return rows.map((values, i) => {
    if (values.length !== columns.length) throw new Error('Column count does not match on row ' + (i + 2) + '.');
    return Object.fromEntries(columns.map((column, index) => [column, values[index]]));
  });
}

function parseRoadmapFile(text, name, subjectId) {
  const source = text.replace(/^\uFEFF/, '');
  const parsed = name.toLowerCase().endsWith('.csv') ? parseRoadmapCsv(source) : JSON.parse(source);
  const rows = Array.isArray(parsed) ? parsed : parsed?.roadmap;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) {
    throw new Error('The file must contain 1 to 200 roadmap entries.');
  }
  return rows.map((row, i) => {
    const week = row?.week == null || row.week === '' ? null : Number(row.week);
    const entry = parsePlannerEntry({id: crypto.randomUUID(), kind: 'roadmap', subjectId,
      title: row?.title, note: row?.note, week});
    if (!entry || (week !== null && entry.week === null) || (row.note != null &&
        (typeof row.note !== 'string' || row.note.length > 4000))) {
      throw new Error('Entry ' + (i + 1) + ' must have a title and a valid week (1–99, if provided).');
    }
    return entry;
  });
}
