'use strict';

// Folders and subjects come from Supabase when signed in, and from this browser in guest mode.
const allFolders = () => smAccount.user ? smAccount.folders : studyData.folders;
const allSubjects = () => smAccount.user ? smAccount.subjects : studyData.subjects;
const folderOf = subject => allFolders().find(folder => folder.id === subject.folder_id);
const subjectsInFolder = folderId => allSubjects().filter(subject => (folderOf(subject)?.id ?? null) === folderId);
const folderIcon = '<svg class="folder-icon" viewBox="0 0 24 20" aria-hidden="true"><path d="M2 3a2 2 0 0 1 2-2h5l2.5 3H20a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>';

const uiIcons = {
  chevron: '<path d="m6 3.5 4.5 4.5L6 12.5"/>',
  back: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  external: '<path d="M6.5 3.5h-3v9h9v-3M9 3h4v4M13 3 7.5 8.5"/>',
  upload: '<path d="M8 10.5V3M5 6l3-3 3 3M3 10.5V13h10v-2.5"/>',
  edit: '<path d="M10.8 3.2 12.8 5.2 5.5 12.5 3 13l.5-2.5z"/>',
};
const uiIcon = name => `<svg class="ui-icon ${name}" viewBox="0 0 16 16" aria-hidden="true">${uiIcons[name]}</svg>`;
const panelSummary = (label, icon = 'plus') => '<summary>' + uiIcon(icon) + escapeHtml(label) + '</summary>';
const actionIcons = {
  edit: uiIcons.edit,
  delete: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M6.8 7v3.5M9.2 7v3.5"/>',
};
const iconButton = (icon, label, attribute, value) => `<button type="button" class="icon-button ${icon}" ${attribute}="${escapeHtml(value)}"
  aria-label="${escapeHtml(label)}" title="${icon === 'edit' ? 'Edit' : 'Delete'}"><svg viewBox="0 0 16 16" aria-hidden="true">${actionIcons[icon]}</svg></button>`;

function libraryPhase() {
  if (smAccount.phase === 'loading') return 'loading';
  return smAccount.phase === 'error' && smAccount.user ? 'error' : 'ready';
}

// Guest mode: returns the cover to keep after the form is saved.
async function localCover(form, previous) {
  const file = form?.get('image');
  if (file?.size) return imageToWebp(file, 1200, MAX_LOCAL_COVER_LENGTH);
  return form?.has('remove-image') ? null : previous ?? null;
}

async function saveFolder(id, name, form) {
  const folderId = id || crypto.randomUUID();
  if (smAccount.user) {
    await smAccount.saveFolder(folderId, name, form);
  } else {
    const cover_path = await localCover(form, studyData.folders.find(folder => folder.id === folderId)?.cover_path);
    updateOrWarn(latest => {
      const existing = latest.folders.find(folder => folder.id === folderId);
      if (existing) Object.assign(existing, {name, cover_path});
      else latest.folders.push({id: folderId, name, cover_path});
    });
  }
  return folderId;
}

async function removeFolder(id) {
  if (smAccount.user) {
    await smAccount.removeFolder(id);
    return;
  }
  updateOrWarn(latest => {
    latest.folders = latest.folders.filter(folder => folder.id !== id);
    for (const subject of latest.subjects) {
      if (subject.folder_id === id) subject.folder_id = null;
    }
  });
}

async function saveSubject(id, details, form) {
  const subjectId = id || crypto.randomUUID();
  if (smAccount.user) {
    if (id && !smAccount.subjects.some(subject => subject.id === id)) throw new Error('This subject is no longer available.');
    await smAccount.saveSubject(subjectId, details, form);
  } else {
    const cover_path = await localCover(form, studyData.subjects.find(subject => subject.id === subjectId)?.cover_path);
    updateOrWarn(latest => {
      const existing = latest.subjects.find(subject => subject.id === subjectId);
      if (existing) Object.assign(existing, details, {cover_path});
      else latest.subjects.push({id: subjectId, ...details, cover_path});
    });
  }
  if (!id && details.quiz_set) claimLegacyData(details.quiz_set, subjectId);
  return subjectId;
}

async function removeSubject(id) {
  if (smAccount.user) await smAccount.removeSubject(id);
  updateOrWarn(latest => {
    latest.subjects = latest.subjects.filter(subject => subject.id !== id);
    latest.checklist = latest.checklist.filter(item => item.subject !== id);
    delete latest.notes[id];
    latest.planner = latest.planner.filter(entry => entry.subjectId !== id);
  });
}

// Merges a backup or the guest data into whatever is currently open.
async function importStudySource(source) {
  let rest = source;
  if (smAccount.user) {
    await smAccount.importLibrary(source.folders, source.subjects);
    if (source.planner.length) await savePlannerEntries(source.planner, {importing: true});
    rest = {...source, folders: [], subjects: [], planner: []};
  }
  updateOrWarn(latest => mergeStudyData(latest, rest));
}

// Checklists and notes used to belong to the built-in subjects, which are now only quiz sets.
function legacySets() {
  return quizSets.filter(set => studyData.notes[set.id]?.trim() || studyData.checklist.some(item => item.subject === set.id));
}

function claimLegacyData(setId, subjectId) {
  if (!legacySets().some(set => set.id === setId)) return;
  updateOrWarn(latest => {
    for (const item of latest.checklist) {
      if (item.subject === setId) item.subject = subjectId;
    }
    if (latest.notes[setId]) latest.notes[subjectId] = latest.notes[setId];
    delete latest.notes[setId];
  });
}

async function restoreLegacySubjects() {
  for (const set of legacySets()) {
    await saveSubject('', {name: set.name, code: set.code, folder_id: null, quiz_set: set.id});
  }
}

function subjectCard(subject, showFolder = false) {
  const items = checklistForSubject(subject.id);
  const folder = showFolder && folderOf(subject);
  return `<article class="card">
    ${coverImage(subject.cover_path, 'subject-cover')}
    <div class="card-meta"><span class="badge">${escapeHtml(subject.code)}</span><span class="card-tools"><span>${quizCountLabel(quizzesForSubject(subject).length)}</span>${iconButton('delete', 'Delete subject ' + subject.name, 'data-remove-subject', subject.id)}</span></div>
    <h3>${escapeHtml(subject.name)}</h3>
    <p class="muted">${folder ? escapeHtml(folder.name) + ' · ' : ''}${items.length
      ? countCompletedItems(items) + '/' + items.length + ' items completed' : 'No review items yet'}</p>
    <a class="card-link" href="#subject/${escapeHtml(subject.id)}" aria-label="Open subject ${escapeHtml(subject.name)}">Open subject ${uiIcon('chevron')}</a>
  </article>`;
}

function folderCard(folder) {
  const contents = subjectsInFolder(folder.id);
  const items = contents.flatMap(subject => checklistForSubject(subject.id));
  return `<article class="card folder-card">
    ${coverImage(folder.cover_path, 'subject-cover')}
    <div class="card-meta">${folderIcon}<span class="card-tools"><span>${contents.length} subjects</span>${iconButton('delete', 'Delete folder ' + folder.name, 'data-remove-folder', folder.id)}</span></div>
    <h3>${escapeHtml(folder.name)}</h3>
    <p class="muted">${items.length ? countCompletedItems(items) + '/' + items.length + ' items completed'
      : contents.length ? escapeHtml(contents.map(subject => subject.code).join(', ')) : 'Empty folder'}</p>
    <a class="card-link" href="#folder/${escapeHtml(folder.id)}" aria-label="Open folder ${escapeHtml(folder.name)}">Open folder ${uiIcon('chevron')}</a>
  </article>`;
}

function libraryNotice() {
  const legacy = legacySets();
  const guest = smAccount.user && !allFolders().length && !allSubjects().length ? loadStudyData(null) : null;
  return (guest && (guest.folders.length || guest.subjects.length)
    ? `<div class="panel line notice"><p>You have folders or subjects created as a guest.</p>
      <button data-study-action="import-guest">Copy to account</button></div>` : '') +
    (legacy.length ? `<div class="panel line notice"><p>You have existing checklists or notes for: ${escapeHtml(legacy.map(set => set.name).join(', '))}.</p>
      <button data-study-action="restore-legacy">Restore as subjects</button></div>` : '');
}

// The root level: every folder, then the subjects that are not in one.
function libraryContents() {
  if (libraryPhase() === 'loading') return '<p role="status">Loading folders…</p>';
  if (libraryPhase() === 'error') return '<p class="panel" role="status">Could not load folders and subjects. Refresh the page to try again.</p>';
  const folders = allFolders();
  const loose = subjectsInFolder(null);
  const notice = libraryNotice();
  if (!folders.length && !loose.length) {
    return notice + `<div class="panel stack empty-library">${folderIcon}<h3>No folders yet</h3>
      <p class="muted">Create a folder such as “Semester 261”, then add your subjects.</p>
      <a class="button" href="#new-folder">Create your first folder</a></div>`;
  }
  return notice + (folders.length ? '<div class="grid">' + folders.map(folderCard).join('') + '</div>' : '') +
    (loose.length ? '<section class="section stack"><h2>Unfiled</h2><div class="grid">' +
      loose.map(subject => subjectCard(subject)).join('') + '</div></section>' : '');
}

function librarySearch(query) {
  const matches = text => normalizeSearchText(text).includes(query);
  const folders = allFolders().filter(folder => matches(folder.name));
  const subjects = allSubjects().filter(subject => matches([subject.name, subject.code,
    ...quizzesForSubject(subject).map(quiz => quiz.title)].join(' ')));
  return {
    count: folders.length + ' folders, ' + subjects.length + ' subjects',
    html: folders.length + subjects.length
      ? '<div class="grid">' + folders.map(folderCard).join('') + subjects.map(subject => subjectCard(subject, true)).join('') + '</div>'
      : '<p class="panel">No matching folders, subjects or quizzes.</p>',
  };
}

function libraryPage() {
  const ready = libraryPhase() === 'ready';
  return intro('Subjects', 'Organise your subjects into folders.') +
    (ready ? `<div class="library-toolbar"><div class="library-search"><label for="search">Search the library</label>
      <input id="search" name="search" type="search" placeholder="Folder, subject, subject code or quiz"></div>
      <div class="actions"><a class="button" href="#new-folder">${uiIcon('plus')}New folder</a>
      <a class="button secondary" href="#new-subject">${uiIcon('plus')}New subject</a></div></div>
      <p id="result-count" class="list-meta" role="status">${allFolders().length} folders, ${allSubjects().length} subjects</p>` : '') +
    '<div id="results">' + libraryContents() + '</div>';
}

function breadcrumbs(folder, current) {
  return '<nav class="crumbs" aria-label="Breadcrumb"><a href="#subjects">Subjects</a>' +
    (folder ? '<span aria-hidden="true">/</span><a href="#folder/' + escapeHtml(folder.id) + '">' + escapeHtml(folder.name) + '</a>' : '') +
    '<span aria-hidden="true">/</span><span aria-current="page">' + escapeHtml(current) + '</span></nav>';
}

function folderPage(folder) {
  const contents = subjectsInFolder(folder.id);
  return breadcrumbs(null, folder.name) + heroBanner({
    label: 'Folder',
    title: folder.name,
    subtitle: contents.length + ' subjects in this folder',
    image: coverImage(folder.cover_path, 'hero-cover'),
    actions: `<a class="button" href="#new-subject/${escapeHtml(folder.id)}">${uiIcon('plus')}New subject</a>
      <a class="button secondary" href="#edit-folder/${escapeHtml(folder.id)}">Edit folder</a>`,
  }) + `<div class="section">${contents.length
      ? '<div class="grid">' + contents.map(subject => subjectCard(subject)).join('') + '</div>'
      : '<p class="panel muted">This folder is empty. Add your first subject to get started.</p>'}</div>`;
}

function folderFormPage(folder) {
  const back = folder ? '#folder/' + folder.id : '#subjects';
  return breadcrumbs(folder, folder ? 'Edit' : 'New folder') + intro(folder ? 'Edit folder' : 'Create folder', 'For example, Semester 261 or Exam Prep.') +
    `<form id="folder-form" class="panel stack form-panel" data-id="${escapeHtml(folder?.id ?? '')}">
      <label>Folder name<input name="name" required maxlength="60" placeholder="Semester 261" value="${escapeHtml(folder?.name ?? '')}"></label>
      <label>Cover image${imageInput}</label>
      ${folder?.cover_path ? removeImageOption('Remove the current cover') : ''}
      <div class="actions"><button>${folder ? 'Save changes' : 'Create folder'}</button>
      <a class="button secondary" href="${escapeHtml(back)}">Cancel</a>
      ${folder ? '<button type="button" class="danger" data-remove-folder="' + escapeHtml(folder.id) + '">Delete folder</button>' : ''}</div>
      <p id="action-status" class="status" role="status"></p></form>`;
}

function subjectFormPage(subject, folder) {
  const option = (value, label, selected) =>
    '<option value="' + escapeHtml(value) + '"' + (selected ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
  const back = subject ? '#subject/' + subject.id : folder ? '#folder/' + folder.id : '#subjects';
  return breadcrumbs(folder, subject ? 'Edit ' + subject.name : 'New subject') +
    intro(subject ? 'Edit subject' : 'Create subject', 'Choose a different folder to move this subject.') +
    `<form id="subject-form" class="panel stack form-panel" data-id="${escapeHtml(subject?.id ?? '')}">
      <label>Subject name<input name="name" required maxlength="100" value="${escapeHtml(subject?.name ?? '')}"></label>
      <label>Subject code<input name="code" required maxlength="24" placeholder="e.g. DSA" value="${escapeHtml(subject?.code ?? '')}"></label>
      <label>Folder<select name="folder">${option('', 'Unfiled', !folder)}${allFolders().map(entry =>
        option(entry.id, entry.name, entry.id === folder?.id)).join('')}</select></label>
      <label>Quiz set<select name="quiz-set">${option('', 'None', !subject?.quiz_set)}${quizSets.map(set =>
        option(set.id, set.name + ' (' + quizCountLabel(quizzes.filter(quiz => quiz.subject === set.id).length) + ')', set.id === subject?.quiz_set)).join('')}</select></label>
      <label>Cover image${imageInput}</label>
      ${subject?.cover_path ? removeImageOption('Remove the current cover') : ''}
      <div class="actions"><button>${subject ? 'Save changes' : 'Create subject'}</button>
      <a class="button secondary" href="${escapeHtml(back)}">Cancel</a>
      ${subject ? '<button type="button" class="danger" data-remove-subject="' + escapeHtml(subject.id) + '">Delete subject</button>' : ''}</div>
      <p id="action-status" class="status" role="status"></p></form>`;
}

function readSubjectDetails(data) {
  const name = data.get('name').trim();
  const code = data.get('code').trim();
  if (!name || !code) throw new Error('Enter a subject name and code.');
  return {name, code, folder_id: data.get('folder') || null, quiz_set: data.get('quiz-set') || null};
}
