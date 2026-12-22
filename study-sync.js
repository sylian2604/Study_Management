'use strict';

// Syncs grades, checklists, notes and the GPA target with the signed-in account.
// Items are compared with the copy from the last sync, so edits and deletions made on
// different devices are combined instead of one device overwriting the other.
const syncBaseKey = userId => 'sm-sync-v1/' + userId;
let syncTimer;
let syncFailed = null; // null until the first sync finishes

function studyItems(data) {
  const items = new Map();
  for (const {id, subjectId, subjectCode, name, term, credits, score, expected} of data.grades) {
    items.set('grade/' + id, JSON.stringify({id, subjectId, subjectCode, name, term, credits, score, expected}));
  }
  for (const {id, subject, title, done} of data.checklist) {
    items.set('checklist/' + id, JSON.stringify({id, subject, title, done}));
  }
  for (const [id, note] of Object.entries(data.notes)) if (note) items.set('note/' + id, JSON.stringify(note));
  if (data.target) items.set('target/gpa', JSON.stringify(data.target));
  return items;
}

function setStudyItem(data, key, value) {
  const [kind, id] = key.split('/');
  const item = value === undefined ? undefined : JSON.parse(value);
  if (kind === 'target') data.target = item ?? '';
  else if (kind === 'note') {
    if (item === undefined) delete data.notes[id];
    else data.notes[id] = item;
  } else {
    const list = kind === 'grade' ? data.grades : data.checklist;
    const index = list.findIndex(entry => entry.id === id);
    if (item === undefined) {
      if (index >= 0) list.splice(index, 1);
    } else if (index >= 0) list[index] = item;
    else list.push(item);
  }
}

function mergeStudyItems(base, local, remote) {
  const merged = new Map();
  for (const key of new Set([...base.keys(), ...remote.keys(), ...local.keys()])) {
    const before = base.get(key);
    const mine = local.get(key);
    const theirs = remote.get(key);
    let value;
    if (mine === theirs || theirs === before) value = mine;
    else if (mine === before || mine === undefined) value = theirs;
    else if (theirs !== undefined && key.startsWith('note/')) {
      // Both devices changed this note: keep both texts.
      const [a, b] = [JSON.parse(theirs), JSON.parse(mine)];
      value = b.includes(a.trim()) ? mine : a.includes(b.trim()) ? theirs : JSON.stringify(a + '\n\n' + b);
    } else value = mine;
    if (value !== undefined) merged.set(key, value);
  }
  return merged;
}

function readSyncBase(userId) {
  try {
    // Without readable local data, missing items must not be mistaken for deletions.
    if (!isRecord(JSON.parse(localStorage.getItem(storageKeyFor(userId))))) return new Map();
    return new Map(Object.entries(JSON.parse(localStorage.getItem(syncBaseKey(userId))) || {}));
  } catch {
    return new Map();
  }
}

async function runStudySync() {
  const userId = smAccount.user?.id;
  if (!userId || smAccount.phase !== 'ready' || studyAccountId !== userId) return;
  const remote = await smAccount.loadStudyItems();
  if (studyAccountId !== userId) return;
  if (!hasUnsavedData) studyData = loadStudyData(userId);
  const local = studyItems(studyData);
  const merged = mergeStudyItems(readSyncBase(userId), local, remote);
  await smAccount.pushStudyItems([...merged].filter(([key, value]) => remote.get(key) !== value),
    [...remote.keys()].filter(key => !merged.has(key)));
  if (studyAccountId !== userId) return;

  if (!hasUnsavedData) studyData = loadStudyData(userId);
  const current = studyItems(studyData);
  // Skip anything edited while the request was running; the next sync picks it up.
  const incoming = [...new Set([...local.keys(), ...merged.keys()])]
    .filter(key => merged.get(key) !== local.get(key) && current.get(key) === local.get(key));
  if (incoming.length && !updateStudyData(data => {
    for (const key of incoming) setStudyItem(data, key, merged.get(key));
  }, false)) return;
  // The base is saved last: saving it before the data could turn a failed write into deletions.
  if (!hasUnsavedData) {
    try { localStorage.setItem(syncBaseKey(userId), JSON.stringify(Object.fromEntries(merged))); } catch {}
  }
  if (incoming.length) showSyncedData();
}

function showSyncedData() {
  const note = appRoot.querySelector('#notes textarea');
  const text = activeSubject && (studyData.notes[activeSubject.id] || '');
  const typing = note && document.activeElement === note && note.value === text;
  if (note && note.value !== text) note.value = text;
  if (typing || currentPage === 'quiz' || currentPage === 'account' || isEditingLibrary() ||
      appRoot.querySelector('.planner-form[open]')) return;
  rerender();
}

function syncMessage() {
  return !smAccount.user ? '' : syncFailed === null ? 'Syncing…' : syncFailed
    ? 'Could not sync. Your changes are kept in this browser and will be retried.' : 'Synced with your account.';
}

async function syncStudyData() {
  clearTimeout(syncTimer);
  if (!smAccount.user || smAccount.phase !== 'ready') return;
  try {
    // Only one tab syncs at a time.
    if (navigator.locks) await navigator.locks.request('sm-study-sync', runStudySync);
    else await runStudySync();
    syncFailed = false;
  } catch (error) {
    console.warn('Could not sync study data.', error);
    syncFailed = true;
  }
  const status = appRoot.querySelector('#sync-status');
  if (status) status.textContent = syncMessage();
  const noteStatus = appRoot.querySelector('#notes .status');
  if (noteStatus && syncFailed) noteStatus.textContent = syncMessage();
}

function scheduleStudySync() {
  if (!smAccount.user) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncStudyData, 1500);
}

// Entries added before the account finished loading are stored locally; move them to the account.
let uploadingPlanner = false;
async function uploadLocalPlanner() {
  const userId = smAccount.user?.id;
  if (uploadingPlanner || !userId || studyAccountId !== userId || smAccount.plannerPhase !== 'ready') return;
  const entries = studyData.planner.filter(entry =>
    !entry.subjectId || allSubjects().some(subject => subject.id === entry.subjectId));
  if (!entries.length) return;
  uploadingPlanner = true;
  try {
    await smAccount.writePlanner(entries, true);
    if (studyAccountId !== userId) return;
    const ids = new Set(entries.map(entry => entry.id));
    updateStudyData(data => { data.planner = data.planner.filter(entry => !ids.has(entry.id)); });
  } catch (error) {
    console.warn('Could not upload tasks saved in this browser.', error);
  } finally {
    uploadingPlanner = false;
  }
}

window.addEventListener('online', () => { void syncStudyData(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) void syncStudyData(); });
