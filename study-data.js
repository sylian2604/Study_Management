'use strict';

const STORAGE_KEY = 'nep-hoc-personal-v1';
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

function loadStudyData(accountId) {
  const defaults = {checklist: [], grades: [], last: '', target: '', notes: Object.create(null)};
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(accountId ? STORAGE_KEY + '/' + accountId : STORAGE_KEY));
  } catch (error) {
    console.warn('Không đọc được dữ liệu Nếp Học.', error);
  }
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

function saveStudyData(studyData, accountId) {
  try {
    localStorage.setItem(accountId ? STORAGE_KEY + '/' + accountId : STORAGE_KEY, JSON.stringify(studyData));
    return true;
  } catch (error) {
    console.warn('Không lưu được dữ liệu Nếp Học.', error);
    return false;
  }
}

function formatGpa(grades) {
  const credits = grades.reduce((total, entry) => total + entry.credits, 0);
  if (!credits) return '—';
  const weightedTotal = grades.reduce((total, entry) => total + entry.score * entry.credits, 0);
  return gpaFormatter.format(weightedTotal / credits);
}
