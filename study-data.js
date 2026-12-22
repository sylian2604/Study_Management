// Folder and subject covers in guest mode are small WebP data URLs.
const MAX_LOCAL_COVER_LENGTH = 500000;
const isLocalCover = value => typeof value === 'string' && value.length <= MAX_LOCAL_COVER_LENGTH &&
  /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(value);

'use strict';

const STORAGE_KEY = 'sm-personal-v1';
const LEGACY_STORAGE_KEY = 'nep-hoc-personal-v1';
const MAX_COVER_HEADING_LENGTH = 120;
const DEFAULT_COVER_HEADING = 'Study at your own pace.';
const gpaFormatter = new Intl.NumberFormat('en-GB', {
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
  const defaults = {folders: [], subjects: [], checklist: [], grades: [], last: '', target: '', planner: [], cover: '', coverHeading: null, notes: Object.create(null)};
  if (!isRecord(stored)) return defaults;

  const checklist = Array.isArray(stored.checklist) ? stored.checklist.filter(item =>
    isRecord(item) && isEntryId(item.id) && isEntryId(item.subject) &&
    typeof item.title === 'string' && typeof item.done === 'boolean') : defaults.checklist;
  const grades = Array.isArray(stored.grades) ? stored.grades.filter(entry =>
    isRecord(entry) && isEntryId(entry.id) && typeof entry.name === 'string' &&
    typeof entry.term === 'string' && Number.isSafeInteger(entry.credits) &&
    entry.credits > 0 && (isScore(entry.score) || (entry.score === null && isScore(entry.expected)))) : defaults.grades;
  if (isRecord(stored.notes)) {
    for (const [subjectId, note] of Object.entries(stored.notes)) {
      if (isEntryId(subjectId) && typeof note === 'string') defaults.notes[subjectId] = note;
    }
  }

  // Used in guest mode; signed-in accounts keep folders and subjects in Supabase.
  const folders = Array.isArray(stored.folders) ? stored.folders.filter(folder =>
    isRecord(folder) && isEntryId(folder.id) && typeof folder.name === 'string')
    .map(({id, name, cover_path}) => ({id, name, cover_path: isLocalCover(cover_path) ? cover_path : null})) : defaults.folders;
  const subjects = Array.isArray(stored.subjects) ? stored.subjects.filter(subject =>
    isRecord(subject) && isEntryId(subject.id) && typeof subject.name === 'string' && typeof subject.code === 'string')
    .map(({id, name, code, folder_id, quiz_set, cover_path}) => ({id, name, code,
      cover_path: isLocalCover(cover_path) ? cover_path : null,
      folder_id: isEntryId(folder_id) ? folder_id : null,
      quiz_set: isEntryId(quiz_set) ? quiz_set : null})) : defaults.subjects;

  return {
    folders,
    subjects,
    checklist,
    grades: grades.map(row => ({...row, expected: isScore(row.expected) ? row.expected : null,
      subjectId: isEntryId(row.subjectId) ? row.subjectId : '',
      subjectCode: typeof row.subjectCode === 'string' ? row.subjectCode.slice(0, 24) : ''})),
    cover: typeof stored.cover === 'string' && stored.cover.length <= 800000 &&
      /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(stored.cover) ? stored.cover : '',
    coverHeading: typeof stored.coverHeading === 'string' ? stored.coverHeading.slice(0, MAX_COVER_HEADING_LENGTH).trim() : null,
    planner: Array.isArray(stored.planner) ? stored.planner.map(parsePlannerEntry).filter(Boolean) : [],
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
    console.warn('Could not load study data.', error);
    return parseStudyData(null);
  }
}

function saveStudyData(studyData, accountId) {
  try {
    localStorage.setItem(storageKeyFor(accountId), JSON.stringify(studyData));
    return true;
  } catch (error) {
    console.warn('Could not save study data.', error);
    return false;
  }
}

function hasStudyData(studyData) {
  return Boolean(studyData.folders.length || studyData.subjects.length || studyData.checklist.length || studyData.grades.length || studyData.planner.length || studyData.cover || typeof studyData.coverHeading === 'string' || studyData.target || studyData.last ||
    Object.values(studyData.notes).some(note => note.trim()));
}

// Adds what target is missing. Entries that exist on both sides keep target's version.
function mergeStudyData(target, source) {
  for (const list of ['folders', 'subjects', 'checklist', 'grades', 'planner']) {
    const known = new Set(target[list].map(entry => entry.id));
    target[list].push(...source[list].filter(entry => !known.has(entry.id)));
  }
  for (const [subjectId, note] of Object.entries(source.notes)) {
    const current = target.notes[subjectId] ?? '';
    if (!current.trim()) target.notes[subjectId] = note;
    else if (!current.includes(note.trim())) target.notes[subjectId] = current + '\n\n' + note;
  }
  target.target ||= source.target;
  target.cover ||= source.cover;
  target.coverHeading ??= source.coverHeading;
  target.last = source.last || target.last;
}

function exportStudyData(studyData, attachments) {
  return JSON.stringify({app: 'sm', version: 1, data: studyData, attachments}, null, 2);
}

function importStudyData(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    backup = null;
  }
  if (!isRecord(backup) || backup.app !== 'sm' || backup.version !== 1 || !isRecord(backup.data)) {
    throw new Error('This file is not a Your_Space backup.');
  }
  const attachments = backup.attachments ?? {};
  const quizFiles = Array.isArray(attachments.quizFiles) ? attachments.quizFiles : [];
  const images = Array.isArray(attachments.images) ? attachments.images : [];
  if (quizFiles.some(item => !item || !isEntryId(item.id) || !isEntryId(item.subjectId) ||
      typeof item.name !== 'string' || !/\.html?$/i.test(item.name) || item.name.length > 255 ||
      typeof item.html !== 'string' || item.html.length > 12_000_000) ||
      images.some(item => !item || !(item.subjectId === null || isEntryId(item.subjectId)) ||
        typeof item.data !== 'string' || item.data.length > 5_600_000 ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(item.data))) {
    throw new Error('The backup contains invalid attachments.');
  }
  return {data: parseStudyData(backup.data), attachments: {quizFiles, images}};
}

function calculateGpa(grades) {
  grades = grades.filter(entry => isScore(entry.score));
  const credits = grades.reduce((total, entry) => total + entry.credits, 0);
  if (!credits) return null;
  return grades.reduce((total, entry) => total + entry.score * entry.credits, 0) / credits;
}

function formatGpa(grades) {
  const gpa = calculateGpa(grades);
  return gpa === null ? '—' : gpaFormatter.format(gpa);
}

function describeGpaTarget(grades, target) {
  if (!target) return 'No GPA target set.';
  const label = gpaFormatter.format(Number(target));
  const gpa = calculateGpa(grades);
  if (gpa === null) return 'Add grades to compare.';
  const gap = Math.round(Number(target) * 100) - Math.round(gpa * 100);
  return gap <= 0 ? 'Target reached.' : 'You need ' + gpaFormatter.format(gap / 100) + ' more to reach ' + label + '.';
}
