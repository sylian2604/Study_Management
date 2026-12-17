'use strict';

const STORAGE_KEY = 'sm-personal-v1';
const LEGACY_STORAGE_KEY = 'nep-hoc-personal-v1';
const gpaFormatter = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEntryId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9-]+$/.test(value);
}

function isScore(value) {
  return Number.isFinite(value) && value >= 0 && value <= 4;
}

function storageKeyFor(accountId, base = STORAGE_KEY) {
  return accountId ? base + '/' + accountId : base;
}

function parseStudyData(stored) {
  const defaults = {checklist: [], grades: [], last: '', target: '', notes: Object.create(null)};
  if (!isRecord(stored)) return defaults;

  const checklist = Array.isArray(stored.checklist) ? stored.checklist.filter(item =>
    isRecord(item) && isEntryId(item.id) && isEntryId(item.subject) &&
    typeof item.title === 'string' && typeof item.done === 'boolean') : defaults.checklist;
  const grades = Array.isArray(stored.grades) ? stored.grades.filter(entry =>
    isRecord(entry) && isEntryId(entry.id) && typeof entry.name === 'string' &&
    typeof entry.term === 'string' && Number.isSafeInteger(entry.credits) &&
    entry.credits > 0 && isScore(entry.score)) : defaults.grades;
  if (isRecord(stored.notes)) {
    for (const [subjectId, note] of Object.entries(stored.notes)) {
      if (isEntryId(subjectId) && typeof note === 'string') defaults.notes[subjectId] = note;
    }
  }

  return {
    checklist,
    grades,
    last: typeof stored.last === 'string' ? stored.last : defaults.last,
    target: typeof stored.target === 'string' && stored.target.trim() && isScore(Number(stored.target)) ? stored.target : '',
    notes: defaults.notes,
  };
}

function loadStudyData(accountId) {
  try {
    const key = storageKeyFor(accountId);
    let raw = localStorage.getItem(key);
    if (raw === null) {
      // First visit since the rename: copy the old entry and leave the original as a fallback.
      raw = localStorage.getItem(storageKeyFor(accountId, LEGACY_STORAGE_KEY));
      if (raw !== null) localStorage.setItem(key, raw);
    }
    return parseStudyData(JSON.parse(raw));
  } catch (error) {
    console.warn('Không đọc được dữ liệu học tập.', error);
    return parseStudyData(null);
  }
}

function saveStudyData(studyData, accountId) {
  try {
    localStorage.setItem(storageKeyFor(accountId), JSON.stringify(studyData));
    return true;
  } catch (error) {
    console.warn('Không lưu được dữ liệu học tập.', error);
    return false;
  }
}

function hasStudyData(studyData) {
  return Boolean(studyData.checklist.length || studyData.grades.length || studyData.target || studyData.last ||
    Object.values(studyData.notes).some(note => note.trim()));
}

// Adds what target is missing. Entries that exist on both sides keep target's version.
function mergeStudyData(target, source) {
  for (const list of ['checklist', 'grades']) {
    const known = new Set(target[list].map(entry => entry.id));
    target[list].push(...source[list].filter(entry => !known.has(entry.id)));
  }
  for (const [subjectId, note] of Object.entries(source.notes)) {
    const current = target.notes[subjectId] ?? '';
    if (!current.trim()) target.notes[subjectId] = note;
    else if (!current.includes(note.trim())) target.notes[subjectId] = current + '\n\n' + note;
  }
  target.target ||= source.target;
  target.last = source.last || target.last;
}

function exportStudyData(studyData) {
  return JSON.stringify({app: 'sm', version: 1, data: studyData}, null, 2);
}

function importStudyData(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    backup = null;
  }
  if (!isRecord(backup) || backup.app !== 'sm' || backup.version !== 1 || !isRecord(backup.data)) {
    throw new Error('File này không phải bản sao lưu của Quản lý học tập.');
  }
  return parseStudyData(backup.data);
}

function calculateGpa(grades) {
  const credits = grades.reduce((total, entry) => total + entry.credits, 0);
  if (!credits) return null;
  return grades.reduce((total, entry) => total + entry.score * entry.credits, 0) / credits;
}

function formatGpa(grades) {
  const gpa = calculateGpa(grades);
  return gpa === null ? '—' : gpaFormatter.format(gpa);
}

function describeGpaTarget(grades, target) {
  if (!target) return 'Chưa đặt mục tiêu.';
  const label = gpaFormatter.format(Number(target));
  const gpa = calculateGpa(grades);
  if (gpa === null) return 'Mục tiêu ' + label + '. Nhập điểm để so sánh.';
  const gap = Math.round(Number(target) * 100) - Math.round(gpa * 100);
  return gap <= 0 ? 'Đã đạt mục tiêu ' + label + '.' : 'Còn thiếu ' + gpaFormatter.format(gap / 100) + ' để đạt mục tiêu ' + label + '.';
}
