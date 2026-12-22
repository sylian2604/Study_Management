'use strict';

const {subjects: quizSets, quizzes} = window.SM_CATALOG;
const appRoot = document.querySelector('#app');
let studyAccountId = smAccount.phase === 'loading' ? 'pending' : null;
let studyData = loadStudyData(studyAccountId);
let hasUnsavedData = false;
let currentPage = 'overview';
let editingGradeId = '';
let editingTarget = false;
let lastSubjectId = '';

const quizGroups = {'theo-chuong': 'By chapter', 'giua-ky': 'Midterm', 'cuoi-ky': 'Final'};
const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const normalizeSearchText = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const intro = (title, subtitle) => '<div class="page-title"><h1>' + title + '</h1><p>' + subtitle + '</p></div>';
const link = (href, label) => '<a class="button" href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
const heroBanner = ({label, title, subtitle, actions, image = ''}) => `<section class="hero">${image}
    <p class="hero-label">${escapeHtml(label)}</p>
    <div class="hero-bottom"><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>
    <div class="actions">${actions}</div></div>
  </section>`;
const quizCountLabel = count => count + (count === 1 ? ' quiz' : ' quizzes');
const quizzesForSubject = subject => quizzes.filter(quiz => quiz.subject === subject.quiz_set);
const checklistForSubject = id => studyData.checklist.filter(item => item.subject === id);
const imageInput = '<input type="file" name="image" accept="image/jpeg,image/png,image/webp"><small class="muted">JPEG, PNG or WebP, up to 4 MB</small>';
const removeImageOption = text => '<label class="check"><input type="checkbox" name="remove-image">' + text + '</label>';
const countCompletedItems = items => items.filter(item => item.done).length;

// Applies a change on top of the latest stored data, so another open tab is not overwritten.
function updateStudyData(change, sync = true) {
  if (!hasUnsavedData) studyData = loadStudyData(studyAccountId);
  change(studyData);
  hasUnsavedData = !saveStudyData(studyData, studyAccountId);
  if (sync) scheduleStudySync();
  return !hasUnsavedData;
}

function updateOrWarn(change) {
  if (!updateStudyData(change)) {
    alert('Your browser could not save the data. Changes are available only in this session.');
  }
}

// The <base> tag makes "#section" links leave the srcdoc page, so quizzes scroll to the target themselves.
const quizAnchorScript = `<script>document.addEventListener('click', event => {
  const anchor = event.target.closest?.('a[href^="#"]');
  if (!anchor || event.defaultPrevented) return;
  event.preventDefault();
  let id = anchor.getAttribute('href').slice(1);
  try { id = decodeURIComponent(id); } catch {}
  const target = id ? document.getElementById(id) || document.getElementsByName(id)[0] : document.documentElement;
  target?.scrollIntoView();
});</script>`;

// Shrinks an image into a WebP data URL for covers kept in this browser.
async function imageToWebp(file, maxSide = 1400, maxLength = 800000) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP image under 4 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/webp', .75);
    if (!/^data:image\/webp;base64,/.test(url) || url.length > maxLength) {
      throw new Error('Could not save the image. Try a smaller image.');
    }
    return url;
  } finally {
    image.close();
  }
}

function coverImage(path, className) {
  const url = smAccount.images.get(path) || (isLocalCover(path) ? path : '');
  return url ? '<img class="' + className + '" data-image-path="' + escapeHtml(path) + '" src="' + escapeHtml(url) +
    '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '';
}

function currentCoverUrl() {
  return smAccount.images.get(smAccount.profile?.background_path) || studyData.cover;
}

function applyAccountImages() {
  const background = currentCoverUrl();
  if (background) document.body.style.setProperty('--account-background', 'url(' + JSON.stringify(background) + ')');
  else document.body.style.removeProperty('--account-background');
  applyCoverPalette(background);
  for (const image of appRoot.querySelectorAll('[data-image-path]')) {
    const url = smAccount.images.get(image.dataset.imagePath);
    if (url && image.src !== url) image.src = url;
  }
}

function quizLink(quiz) {
  return link('#quiz/' + encodeURIComponent(quiz.url), 'Open quiz');
}

async function renderQuiz(quiz) {
  const linked = allSubjects().filter(entry => entry.quiz_set === quiz.subject);
  const subject = linked.find(entry => entry.id === lastSubjectId) ?? linked[0];
  const backHref = subject ? '#subject/' + subject.id : '#subjects';
  appRoot.innerHTML = '<div class="stack">' + '<a class="button secondary" href="' + escapeHtml(backHref) + '">' + uiIcon('back') + 'Back to subject</a>' +
    '<h1>' + escapeHtml(quiz.title) + '</h1><p role="status">Loading quiz…</p></div>';
  const status = appRoot.querySelector('[role="status"]');
  try {
    const source = new URL(quiz.url, location.href);
    const quizDirectory = new URL('quizzes/', location.href);
    if (source.origin !== quizDirectory.origin || !source.pathname.startsWith(quizDirectory.pathname)) {
      throw new Error('The quiz link is invalid.');
    }
    const response = await fetch(source.href + '.quiz.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const {html} = await response.json();
    if (typeof html !== 'string') throw new Error('The quiz content is invalid.');
    if (!status.isConnected) return;

    const frame = document.createElement('iframe');
    frame.className = 'quiz-frame';
    frame.title = quiz.title;
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    const base = '<base href="' + escapeHtml(source.href) + '">';
    frame.srcdoc = '<!doctype html>' + base + quizAnchorScript + html.replace(/^\s*<!doctype html\s*>/i, '');
    status.replaceWith(frame);
    if (studyData.last !== quiz.url) {
      updateOrWarn(data => { data.last = quiz.url; });
    }
  } catch (error) {
    console.warn('Could not open the quiz.', error);
    status.textContent = 'Could not open the quiz. Rebuild the site and try again.';
  }
}

function studyDataPanel() {
  const canImportGuest = smAccount.user && hasStudyData(loadStudyData(null));
  return `<section class="panel stack section"><h2>Study data</h2>
    <p class="muted">${smAccount.user ? 'Folders, subjects, schedules, roadmaps, checklists, notes and grades sync with your account. Personal HTML quizzes and the cover heading' : 'Study data and personal HTML quizzes'} are stored in this browser. Download a backup before changing devices or clearing browser data.</p>
    <div class="actions"><button data-study-action="export">Download backup</button>
    <button class="secondary" data-study-action="import">Import backup</button>
    ${canImportGuest ? '<button class="secondary" data-study-action="import-guest">Merge guest data</button>' : ''}</div>
    <input id="backup-file" type="file" accept="application/json,.json" hidden>
    <p id="sync-status" class="muted" role="status">${syncMessage()}</p>
    <p id="study-data-status" class="status" role="status"></p></section>`;
}

function coverSettings() {
  return `<form id="personal-background" class="panel stack section">
    <h2>Cover image and colours</h2><label>Choose an image${imageInput}</label>
    ${currentCoverUrl() ? removeImageOption('Use the default cover') : ''}
    <button>Save cover image</button><p id="cover-status" role="status"></p>
  </form>`;
}

function coverHeadingSettings() {
  const heading = studyData.coverHeading ?? DEFAULT_COVER_HEADING;
  return `<form id="cover-heading-form" class="panel stack section">
    <h2>Cover heading</h2>
    <label>Heading text<textarea name="heading" rows="2" maxlength="${MAX_COVER_HEADING_LENGTH}" aria-describedby="cover-heading-help">
${escapeHtml(heading)}</textarea></label>
    <p class="muted" id="cover-heading-help">Leave blank to show only the cover image.</p>
    <button>Save heading</button><p role="status"></p>
  </form>`;
}

async function saveCover(formData) {
  if (smAccount.user) {
    await smAccount.saveBackground(formData);
    if (studyData.cover && formData.has('remove-image')) updateOrWarn(data => { data.cover = ''; });
  } else {
    const file = formData.get('image');
    let cover = '';
    if (file?.size) {
      cover = await imageToWebp(file);
    } else if (!formData.has('remove-image')) throw new Error('Choose an image or select the default cover.');
    updateOrWarn(data => { data.cover = cover; });
  }
  applyAccountImages();
  render();
  const status = appRoot.querySelector('#cover-status');
  if (status) status.textContent = 'Cover image and colours updated.';
}

function accountSection() {
  const heading = '';
  if (smAccount.phase === 'unconfigured') {
    return heading + '<p class="panel">Sign-in is available once the site is connected to Supabase.</p>';
  }
  if (smAccount.phase === 'loading') return heading + '<p role="status">Loading account…</p>';
  if (smAccount.phase === 'error') {
    return heading + '<div class="panel stack"><p role="status">Could not load your account. Refresh the page to try again.</p>' +
      (smAccount.user ? '<button data-account-action="sign-out">Sign out</button>' : '') +
      '<p id="action-status" role="status"></p></div>';
  }
  if (!smAccount.user) {
    return heading + `<section class="panel stack"><h2>Your study space</h2>
      <p>Sign in with Google to sync folders, subjects and images across devices.</p>
      <button data-account-action="sign-in">Continue with Google</button>
      <p id="action-status" role="status"></p></section>`;
  }
  return heading + `<section class="panel line">
    <p class="account-identity">${escapeHtml(smAccount.user.email ?? 'Signed in')}</p>
    <button class="secondary" data-account-action="sign-out">Sign out</button>
    </section><p id="action-status" class="status" role="status"></p>`;
}

// A short message at the bottom of the screen, with an optional action such as Undo.
let toastTimer;
function showToast(message, actionLabel, onAction) {
  const toast = document.querySelector('#toast');
  clearTimeout(toastTimer);
  toast.innerHTML = '<span>' + escapeHtml(message) + '</span>' + (actionLabel ? '<button type="button">' + escapeHtml(actionLabel) + '</button>' : '');
  toast.hidden = false;
  toast.classList.remove('leaving');
  if (actionLabel) toast.querySelector('button').onclick = () => { hideToast(); onAction(); };
  toastTimer = setTimeout(hideToast, actionLabel ? 6000 : 3000);
}

function hideToast() {
  const toast = document.querySelector('#toast');
  clearTimeout(toastTimer);
  toast.classList.add('leaving');
  toastTimer = setTimeout(() => { toast.hidden = true; toast.classList.remove('leaving'); }, 180);
}

// Moves the pill behind the active tab so switching pages shows where you went.
function placeNavIndicator() {
  const nav = document.querySelector('.site-header nav');
  let pill = nav.querySelector('.nav-indicator');
  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'nav-indicator';
    pill.setAttribute('aria-hidden', 'true');
    nav.prepend(pill);
  }
  const active = nav.querySelector('a[aria-current]');
  pill.style.opacity = active ? '1' : '0';
  if (active) {
    pill.style.width = active.offsetWidth + 'px';
    pill.style.height = active.offsetHeight + 'px';
    pill.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
  }
}
addEventListener('resize', () => placeNavIndicator());

async function performAction(control, action) {
  const status = control.closest('form, section')?.querySelector('[role=status]') || appRoot.querySelector('#action-status');
  control.disabled = true;
  if (status) status.textContent = 'Working…';
  try {
    await action();
  } catch (error) {
    const message = error.message || 'Could not complete the action. Try again.';
    if (status?.isConnected) status.textContent = message;
    else alert(message);
  } finally {
    if (control.isConnected) control.disabled = false;
  }
}

function subjectPage(subject) {
  const items = checklistForSubject(subject.id);
  const folder = folderOf(subject);
  return breadcrumbs(folder, subject.name) + heroBanner({
    label: subject.code,
    title: subject.name,
    subtitle: quizCountLabel(quizzesForSubject(subject).length) + ' · ' + countCompletedItems(items) + '/' + items.length + ' items completed',
    actions: '<a class="button secondary" href="#gpa/' + escapeHtml(subject.id) + '">Grades</a><a class="button secondary" href="#edit-subject/' + escapeHtml(subject.id) + '">Edit or move</a>',
    image: coverImage(subject.cover_path, 'hero-cover'),
  }) + plannerNotices() + subjectPlanner(subject, {
    notes: '<section id="notes" class="panel stack"><h2>Lecture notes</h2><textarea name="note" rows="8" aria-label="Lecture notes">' +
      escapeHtml(studyData.notes[subject.id] || '') + '</textarea><p class="status" role="status">Notes are saved as you type.</p></section>',
    checklist: '<section class="panel stack"><h2>Review checklist</h2>' + (items.length ?
      '<div>' + items.map(item => '<div class="line row"><label class="check"><input type="checkbox" data-mark="' + escapeHtml(item.id) +
        '"' + (item.done ? ' checked' : '') + '><span>' + escapeHtml(item.title) + '</span></label>' +
        iconButton('delete', 'Delete ' + item.title, 'data-remove', item.id) + '</div>').join('') + '</div>' :
      '<p class="muted">No review items yet.</p>') +
      '<form id="checklist" class="daily-form"><input name="title" aria-label="Study item" placeholder="Add a study item…" required maxlength="160"><button>Add</button></form></section>',
  });
}

function progressPage() {
  const row = subject => {
    const items = checklistForSubject(subject.id);
    return '<div class="stack row"><div class="line"><a href="#subject/' + escapeHtml(subject.id) + '">' + escapeHtml(subject.name) +
      '</a><span>' + countCompletedItems(items) + '/' + items.length + ' items completed</span></div><progress aria-label="Progress for ' +
      escapeHtml(subject.name) + '" value="' + countCompletedItems(items) + '" max="' + Math.max(1, items.length) + '"></progress></div>';
  };
  const groups = [...allFolders(), {id: null, name: 'Unfiled'}]
    .map(folder => ({name: folder.name, contents: subjectsInFolder(folder.id)})).filter(group => group.contents.length);
  return intro('Study progress', 'Progress is based on the items you mark as complete.') + (groups.length
    ? '<div class="stack">' + groups.map(group => '<section class="panel stack"><h2>' + escapeHtml(group.name) + '</h2>' +
      group.contents.map(row).join('') + '</section>').join('') + '</div>'
    : libraryContents());
}

// A saved target is shown as a number; the input only appears while setting or editing it.
// Current GPA as a bar on the 4.00 scale, with a tick where the target sits.
function targetMeter(grades, target) {
  const gpa = calculateGpa(grades);
  if (gpa === null) return '';
  const percent = value => Math.min(100, Math.max(0, value / 4 * 100)).toFixed(1) + '%';
  return `<div class="target-meter${gpa >= target ? ' reached' : ''}" role="img"
    aria-label="Current GPA ${gpaFormatter.format(gpa)} of target ${gpaFormatter.format(target)}">
    <span class="target-fill" style="width:${percent(gpa)}"></span><span class="target-mark" style="left:${percent(target)}"></span></div>
    <div class="target-scale"><span>Now ${gpaFormatter.format(gpa)}</span><span>Target ${gpaFormatter.format(target)}</span></div>`;
}

function targetPanel(grades) {
  const {target} = studyData;
  if (target && !editingTarget) {
    return `<section class="panel stack"><div class="line target-heading"><h2>GPA target</h2>
      ${iconButton('edit', 'Edit GPA target', 'data-target', 'edit')}</div>
      <p class="metric">${gpaFormatter.format(Number(target))} / 4.00</p>
      ${targetMeter(grades, Number(target))}
      <p class="muted">${describeGpaTarget(grades, target)}</p></section>`;
  }
  return `<form class="panel stack" id="target"><h2>GPA target</h2>
    <label>Target on a 4.00 scale<input type="number" name="target" min="0" max="4" step="0.01" value="${escapeHtml(target)}" required></label>
    <div class="actions"><button>Save target</button>
    ${target ? '<button type="button" class="secondary" data-target="cancel">Cancel</button>' : ''}</div></form>`;
}

function gradeForm(editing, open) {
  const number = (label, name, value, attributes) => `<label>${label}<input name="${name}" type="number" ${attributes} value="${value ?? ''}"></label>`;
  const score = 'min="0" max="4" step="0.01"';
  return `<details class="planner-form" data-panel="grade" ${open ? 'open' : ''}>
    ${editing.id ? panelSummary('Edit grade', 'edit') : panelSummary('Add grade')}
    <form class="stack" id="grade" data-id="${escapeHtml(editing.id || '')}"><div class="fields grade-fields">
      <label>Existing subject<select name="subject"><option value="">Enter a subject name</option>${allSubjects().map(subject =>
        `<option value="${escapeHtml(subject.id)}" ${editing.subjectId === subject.id ? 'selected' : ''}>${escapeHtml(subject.name)}</option>`).join('')}</select></label>
      <label>Subject name<input name="name" required maxlength="100" value="${escapeHtml(editing.name || '')}"></label>
      <label>Semester<input name="term" placeholder="e.g. Semester 261" required maxlength="40" value="${escapeHtml(editing.term || '')}"></label>
      ${number('Credits', 'credits', editing.credits, 'min="1" step="1" required')}
      ${number('Actual grade (4.00 scale)', 'score', editing.score, score)}
      ${number('Expected grade (optional)', 'expected', editing.expected, score)}
    </div><div class="actions"><button>${editing.id ? 'Save changes' : 'Add grade'}</button>
    ${editing.id ? '<button type="button" class="secondary" data-cancel>Cancel</button>' : ''}</div></form></details>`;
}

function gpaPage(editId, subjectId) {
  const subject = allSubjects().find(row => row.id === subjectId);
  const editing = studyData.grades.find(row => row.id === editId) ||
    (subject && studyData.grades.find(row => row.subjectId === subject.id || row.subjectCode === subject.code)) ||
    (subject ? {name: subject.name, term: folderOf(subject)?.name || '', subjectId} : {});
  const actual = studyData.grades.filter(row => isScore(row.score));
  const terms = [...new Set(actual.map(row => row.term))];
  return intro('Goals', 'Track your GPA and long-term goals.') +
    '<div class="goals-grid"><div class="stack"><section class="panel stack"><h2>Cumulative GPA</h2><p class="metric">' + formatGpa(actual) +
    (actual.length ? ' / 4.00' : '') + '</p></section>' + targetPanel(actual) + '</div>' +
    '<section class="panel stack"><h2>GPA by semester</h2>' + gradeChart(studyData.grades) +
    (terms.length ? '<div>' + terms.map(term => '<p class="line row"><span>' + escapeHtml(term) + '</span><strong class="score">' +
      formatGpa(actual.filter(row => row.term === term)) + '</strong></p>').join('') + '</div>' : '') + '</section></div>' +
    '<section class="panel section stack"><h2>Grades</h2>' + gradeForm(editing, Boolean(editing.id || subject)) + (studyData.grades.length ?
    '<div class="scroll"><table><thead><tr><th>Subject</th><th>Semester</th><th>Credits</th><th>Actual grade</th><th>Expected grade</th><th>Actions</th></tr></thead><tbody>' +
    studyData.grades.map(row => '<tr><td>' + escapeHtml(row.name) + '</td><td>' + escapeHtml(row.term) + '</td><td>' + row.credits +
      '</td><td class="score">' + (isScore(row.score) ? gpaFormatter.format(row.score) : '—') + '</td><td class="score">' +
      (isScore(row.expected) ? gpaFormatter.format(row.expected) : '—') + '</td><td><div class="icon-actions">' + iconButton('edit', 'Edit ' + row.name, 'data-edit', row.id) +
      iconButton('delete', 'Delete ' + row.name, 'data-delete', row.id) + '</div></td></tr>').join('') + '</tbody></table></div>' :
    '<p class="muted">No grades yet.</p>') + '</section>' + ambitionGoals();
}

let activeSubject;

// Pages below "Subjects". Returns undefined when the folder or subject in the address does not exist.
function libraryRoute(page, id) {
  const folder = allFolders().find(entry => entry.id === id);
  const subject = allSubjects().find(entry => entry.id === id);
  switch (page) {
    case 'folder':
      if (folder) selectedMaterialFolder = folder.id;
      return folder && folderPage(folder);
    case 'new-folder': return folderFormPage();
    case 'edit-folder': return folder && folderFormPage(folder);
    case 'new-subject': return subjectFormPage(null, folder);
    case 'edit-subject': return subject && subjectFormPage(subject, folderOf(subject));
    case 'subject':
      activeSubject = subject;
      if (subject) lastSubjectId = subject.id;
      return subject && subjectPage(subject);
    default: return libraryPage();
  }
}

const libraryPages = ['subjects', 'folder', 'new-folder', 'edit-folder', 'new-subject', 'edit-subject', 'subject'];

// Account and settings open in a side panel over the page the user came from.
let settingsReturn = '#overview';

const settingsIcon = paths => '<svg viewBox="0 0 20 20" aria-hidden="true">' + paths + '</svg>';
const settingsSections = [
  {group: 'Account', items: [
    {id: 'account', label: 'Account', icon: '<circle cx="10" cy="10" r="7.5"/><circle cx="10" cy="8.2" r="2.6"/><path d="M5.2 15.6c1-2 2.8-3 4.8-3s3.8 1 4.8 3"/>'},
  ]},
  {group: 'App', items: [
    {id: 'appearance', label: 'Appearance', icon: '<circle cx="10" cy="10" r="3.2"/><path d="M10 2.5v1.6M10 15.9v1.6M2.5 10h1.6M15.9 10h1.6M4.7 4.7l1.1 1.1M14.2 14.2l1.1 1.1M4.7 15.3l1.1-1.1M14.2 5.8l1.1-1.1"/>'},
    {id: 'notifications', label: 'Notifications', icon: '<path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.2 1.5H4.3zM8.3 17h3.4"/>'},
  ]},
  {group: 'Data & Privacy', items: [
    {id: 'data', label: 'Data controls', icon: '<path d="M10 2.8l6 2.2v4.3c0 3.8-2.6 6.6-6 7.9-3.4-1.3-6-4.1-6-7.9V5z"/>'},
  ]},
];

function appearanceSettings() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return `<section class="panel stack section"><h2>Theme</h2>
    <div class="segmented" role="group" aria-label="Theme">
      <button type="button" class="${dark ? 'secondary' : ''}" data-theme-choice="light" aria-pressed="${!dark}">Light</button>
      <button type="button" class="${dark ? '' : 'secondary'}" data-theme-choice="dark" aria-pressed="${dark}">Dark</button></div>
  </section>` + coverSettings() + coverHeadingSettings();
}

function settingsPane(section) {
  if (smAccount.phase === 'loading' && section !== 'appearance') return '<p role="status">Loading account…</p>';
  return {account: accountSection, appearance: appearanceSettings, notifications: remindersPanel, data: studyDataPanel}[section]();
}

function settingsDrawer(chosen) {
  const all = settingsSections.flatMap(group => group.items);
  const current = all.find(item => item.id === chosen) ?? all[0];
  const menu = settingsSections.map(group => `<p class="settings-group">${group.group}</p>` + group.items.map(item =>
    `<a href="#account/${item.id}"${item.id === current.id ? ' aria-current="page"' : ''}>${settingsIcon(item.icon)}<span>${item.label}</span></a>`).join('')).join('');
  return `<div class="drawer-backdrop" data-close-settings></div>
  <aside class="settings-drawer${chosen ? ' has-section' : ''}" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <nav class="settings-menu" aria-label="Settings"><div class="drawer-head"><h2 id="settings-title">Settings</h2>
      <button type="button" class="icon-button settings-close-menu" data-close-settings aria-label="Close settings" title="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>${menu}</nav>
    <div class="settings-pane"><div class="drawer-head">
      <a class="icon-button settings-back" href="#account" aria-label="All settings" title="Back">${uiIcon('back')}</a>
      <h2 tabindex="-1">${current.label}</h2>
      <button type="button" class="icon-button" data-close-settings aria-label="Close settings" title="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>
      <div class="drawer-body stack">${settingsPane(current.id)}</div></div>
  </aside>`;
}

function closeSettings() {
  location.hash = settingsReturn;
}

function render() {
  const [hashPage, section] = location.hash.slice(1).split('/');
  const drawerOpen = hashPage === 'account';
  if (!drawerOpen) settingsReturn = location.hash.startsWith('#quiz/') || !location.hash ? '#overview' : location.hash;
  document.querySelector('.settings-toggle')?.setAttribute('aria-expanded', String(drawerOpen));
  document.body.classList.toggle('drawer-open', drawerOpen);
  renderPage(drawerOpen ? settingsReturn : location.hash);
  if (drawerOpen) {
    currentPage = 'account';
    appRoot.insertAdjacentHTML('beforeend', settingsDrawer(section));
  }
}

function renderPage(hash) {
  const [page, id] = hash.slice(1).split('/');
  activeSubject = undefined;
  const activeQuiz = page === 'quiz' && quizzes.find(quiz => encodeURIComponent(quiz.url) === id);
  const inLibrary = libraryPages.includes(page);
  currentPage = activeQuiz ? 'quiz' : page;
  const activeNav = inLibrary || activeQuiz ? 'subjects' : ['progress', 'gpa', 'organizing'].includes(page) ? page : 'overview';
  document.querySelectorAll('.site-header nav a').forEach(anchor => {
    if (anchor.hash === '#' + activeNav) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  });
  placeNavIndicator();
  if (activeQuiz) {
    void renderQuiz(activeQuiz);
    updatePomodoroDisplay();
    return;
  }
  if (inLibrary) {
    appRoot.innerHTML = libraryPhase() === 'ready'
      ? libraryRoute(page, id) ?? intro('Not found', 'This folder or subject no longer exists.') + '<a class="button" href="#subjects">' + uiIcon('back') + 'Subjects</a>'
      : libraryPage();
    if (activeSubject) void renderLocalQuizList(activeSubject.id);
    updatePomodoroDisplay();
    return;
  }
  appRoot.innerHTML = ({progress: progressPage, gpa: () => gpaPage(editingGradeId, id), organizing: organizingPage}[activeNav] || overviewDashboard)();
  updatePomodoroDisplay();
}

function fieldSelector(field) {
  return (field.form ? '#' + field.form.id + ' ' : '') + '[name="' + field.name + '"]';
}

// Redraws the page without losing text that is typed but not submitted, or the caret position.
function rerender() {
  // Notes are saved on every keystroke, so the stored value is already the latest one.
  const isChanged = field => field.options
    ? [...field.options].some(option => option.selected !== option.defaultSelected) : field.value !== field.defaultValue;
  const drafts = [...appRoot.querySelectorAll(
    'input[name]:not([type="file"], [type="checkbox"]), textarea[name]:not([name="note"]), select[name]')]
    .filter(isChanged)
    .map(field => ({selector: fieldSelector(field), value: field.value}));
  const focused = appRoot.contains(document.activeElement) && document.activeElement.name ? document.activeElement : null;
  const focus = focused && {selector: fieldSelector(focused), start: focused.selectionStart, end: focused.selectionEnd};
  const openPanels = [...appRoot.querySelectorAll('details[open][data-panel]')].map(panel => panel.dataset.panel);
  render();
  for (const name of openPanels) {
    const panel = appRoot.querySelector('[data-panel="' + name + '"]');
    if (panel) panel.open = true;
  }
  for (const {selector, value} of drafts) {
    const field = appRoot.querySelector(selector);
    if (!field || (field.options && ![...field.options].some(option => option.value === value))) continue;
    field.value = value;
    if (field.id === 'search') field.dispatchEvent(new Event('input', {bubbles: true}));
  }
  const field = focus && appRoot.querySelector(focus.selector);
  if (!field) return;
  field.focus({preventScroll: true});
  if (typeof focus.start === 'number') field.setSelectionRange(focus.start, focus.end);
}

appRoot.addEventListener('input', event => {
  if (event.target.name === 'note') {
    const saved = updateStudyData(data => { data.notes[activeSubject.id] = event.target.value; });
    appRoot.querySelector('#notes .status').textContent = saved
      ? 'Notes saved.'
      : 'Could not save the notes. They are available only in this session.';
    return;
  }
  if (event.target.id !== 'search') return;
  const query = normalizeSearchText(event.target.value.trim());
  const results = query ? librarySearch(query)
    : {count: allFolders().length + ' folders, ' + allSubjects().length + ' subjects', html: libraryContents()};
  document.querySelector('#result-count').textContent = results.count;
  document.querySelector('#results').innerHTML = results.html;
});

appRoot.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const button = form.querySelector('button');
  if (handlePlannerForm(form, data, button)) return;
  if (form.id === 'cover-heading-form') {
    const heading = data.get('heading').slice(0, MAX_COVER_HEADING_LENGTH).trim();
    const saved = updateStudyData(latest => { latest.coverHeading = heading; });
    form.elements.heading.value = heading;
    form.querySelector('[role=status]').textContent = saved ? 'Cover heading saved.' :
      'Your browser could not save the heading. It will last only for this session.';
    return;
  }
  if (form.id === 'personal-background') {
    void performAction(button, () => saveCover(data));
    return;
  }
  if (form.id === 'folder-form') {
    void performAction(button, async () => {
      const name = data.get('name').trim();
      if (!name) throw new Error('Enter a folder name.');
      location.hash = '#folder/' + await saveFolder(form.dataset.id, name, data);
    });
    return;
  }
  if (form.id === 'subject-form') {
    void performAction(button, async () => {
      const details = readSubjectDetails(data);
      const id = await saveSubject(form.dataset.id, details, data);
      location.hash = form.dataset.id ? '#subject/' + id : details.folder_id ? '#folder/' + details.folder_id : '#subjects';
    });
    return;
  }
  if (form.id === 'checklist') {
    const title = data.get('title').trim();
    if (!title) return;
    const item = {id: crypto.randomUUID(), subject: activeSubject.id, title, done: false};
    updateOrWarn(latest => latest.checklist.push(item));
  }
  if (form.id === 'target') {
    updateOrWarn(latest => { latest.target = data.get('target'); });
    editingTarget = false;
  }
  if (form.id === 'grade') {
    const subjectId = data.get('subject');
    const name = data.get('name').trim();
    const term = data.get('term').trim();
    if (!name || !term) return;
    const readScore = key => data.get(key) === '' ? null : Number(data.get(key));
    const subjectCode = allSubjects().find(row => row.id === subjectId)?.code || '';
    const gradeEntry = {id: form.dataset.id || crypto.randomUUID(), subjectId, subjectCode, name, term,
      credits: Number(data.get('credits')), score: readScore('score'), expected: readScore('expected')};
    if (!Number.isSafeInteger(gradeEntry.credits) || gradeEntry.credits < 1 ||
        (!isScore(gradeEntry.score) && !isScore(gradeEntry.expected))) {
      alert('Enter an actual or expected grade from 0 to 4.');
      return;
    }
    updateOrWarn(latest => {
      const existingGrade = latest.grades.find(entry => entry.id === gradeEntry.id) ||
        (!form.dataset.id && latest.grades.find(entry => subjectId
          ? entry.subjectId === subjectId || (subjectCode && entry.subjectCode === subjectCode)
          : !entry.subjectId && normalizeSearchText(entry.name) === normalizeSearchText(name)));
      if (existingGrade) gradeEntry.id = existingGrade.id;
      if (existingGrade) Object.assign(existingGrade, gradeEntry);
      else latest.grades.push(gradeEntry);
    });
    editingGradeId = '';
    if (location.hash.startsWith('#gpa/')) { location.hash = '#gpa'; return; }
    closePlannerForm(form);
  }
  form.reset();
  rerender();
  if (form.id === 'checklist') document.querySelector('#checklist input').focus();
  if (form.id === 'target') appRoot.querySelector('[data-target="edit"]')?.focus();
});

appRoot.addEventListener('change', event => {
  if (handlePlannerChange(event.target)) return;
  if (event.target.id === 'forecast-toggle') {
    event.target.closest('.gpa-chart').classList.toggle('show-forecast', event.target.checked);
    return;
  }
  if (event.target.form?.id === 'grade' && event.target.name === 'subject') {
    const subject = allSubjects().find(item => item.id === event.target.value);
    if (subject) {
      event.target.form.elements.name.value = subject.name;
      if (!event.target.form.elements.term.value) event.target.form.elements.term.value = folderOf(subject)?.name || '';
    }
    return;
  }
  if (event.target.id === 'backup-file') {
    void importBackup(event.target);
    return;
  }
  if (event.target.name === 'quiz-set') {
    const set = quizSets.find(entry => entry.id === event.target.value);
    const {name, code} = event.target.form.elements;
    if (set && !name.value.trim()) name.value = set.name;
    if (set && !code.value.trim()) code.value = set.code;
    return;
  }
  const id = event.target.dataset.mark;
  if (!id) return;
  const done = event.target.checked;
  updateOrWarn(latest => {
    const item = latest.checklist.find(row => row.id === id);
    if (item) item.done = done;
  });
  rerender();
  document.querySelector('[data-mark="' + CSS.escape(id) + '"]')?.focus();
});

function showStudyDataStatus(message) {
  render();
  const status = appRoot.querySelector('#study-data-status');
  if (status) status.textContent = message;
}

async function downloadBackup() {
  const accountId = studyAccountId;
  const subjects = allSubjects();
  const data = {...loadStudyData(accountId), folders: allFolders(), subjects, planner: plannerEntries()};
  const [quizFiles, images] = await Promise.all([exportLocalQuizzes(subjects), exportAccountImages(subjects)]);
  if (accountId !== studyAccountId) throw new Error('Your sign-in session has changed.');
  const text = exportStudyData(data, {quizFiles, images});
  const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'your-space-backup-' + plannerDay() + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStudyDataStatus('Backup downloaded.');
}

async function importBackup(input) {
  const accountId = studyAccountId;
  try {
    if (!input.files[0]) return;
    if (input.files[0].size > 120_000_000) throw new Error('The backup exceeds 120 MB.');
    const {data, attachments} = importStudyData(await input.files[0].text());
    if (accountId !== studyAccountId || !input.isConnected) return;
    if (!smAccount.user && attachments.images.length) {
      throw new Error('Sign in to restore a backup containing account images.');
    }
    await importStudySource(data);
    if (accountId !== studyAccountId) return;
    await importLocalQuizzes(attachments.quizFiles, allSubjects());
    if (smAccount.user) await importAccountImages(attachments.images, accountId);
    if (accountId === studyAccountId) {
      applyAccountImages();
      showStudyDataStatus('Backup merged with your current data.');
    }
  } catch (error) {
    if (accountId === studyAccountId) showStudyDataStatus(error.message);
  }
}

appRoot.addEventListener('click', event => {
  const action = event.target.closest('button');
  if (!action) return;
  if (handlePlannerClick(action) || handleLocalQuizClick(action) || handleReminderClick(action)) return;
  if (action.dataset.accountAction) {
    void performAction(action, action.dataset.accountAction === 'sign-in' ? smAccount.signIn : smAccount.signOut);
    return;
  }
  if (action.dataset.studyAction === 'export') void performAction(action, downloadBackup);
  if (action.dataset.studyAction === 'import') appRoot.querySelector('#backup-file').click();
  if (action.dataset.studyAction === 'import-guest') {
    void performAction(action, async () => {
      await importStudySource(loadStudyData(null));
      showStudyDataStatus('Guest data merged into this account.');
    });
    return;
  }
  if (action.dataset.studyAction === 'restore-legacy') {
    void performAction(action, async () => {
      await restoreLegacySubjects();
      render();
    });
    return;
  }
  if (action.dataset.removeFolder && confirm('Delete this folder? Its subjects will move to “Unfiled”.')) {
    void performAction(action, async () => {
      await removeFolder(action.dataset.removeFolder);
      if (location.hash === '#subjects') render(); else location.hash = '#subjects';
    });
    return;
  }
  if (action.dataset.removeSubject && confirm('Delete this subject, its checklist and notes?')) {
    const folder = folderOf(allSubjects().find(subject => subject.id === action.dataset.removeSubject) ?? {});
    void performAction(action, async () => {
      await removeSubject(action.dataset.removeSubject);
      const next = folder ? '#folder/' + folder.id : '#subjects';
      if (location.hash === next) render(); else location.hash = next;
    });
    return;
  }
  if (action.dataset.target) {
    editingTarget = action.dataset.target === 'edit';
    if (!editingTarget) action.form.reset();
    rerender();
    appRoot.querySelector(editingTarget ? '#target input' : '[data-target="edit"]')?.focus();
    return;
  }
  if (action.dataset.edit || action.hasAttribute('data-cancel')) {
    editingGradeId = action.dataset.edit ?? '';
    // On "#gpa/<subject>" the address itself opens the grade for editing.
    if (!editingGradeId && location.hash.startsWith('#gpa/')) { location.hash = '#gpa'; return; }
    render();
    const gradeForm = appRoot.querySelector('#grade');
    gradeForm.classList.add('view-enter');
    gradeForm.querySelector('input').focus();
  }
  if (action.dataset.remove && confirm('Delete this checklist item?')) {
    updateOrWarn(latest => { latest.checklist = latest.checklist.filter(item => item.id !== action.dataset.remove); });
    rerender();
  }
  if (action.dataset.delete && confirm('Remove this subject from your grades?')) {
    updateOrWarn(latest => { latest.grades = latest.grades.filter(row => row.id !== action.dataset.delete); });
    rerender();
  }
});

let lastHash = location.hash;
window.addEventListener('hashchange', () => {
  const settingsToggled = [lastHash, location.hash].some(hash => hash.startsWith('#account'));
  lastHash = location.hash;
  if (settingsToggled) {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    if (location.hash.startsWith('#account')) {
      const drawer = appRoot.querySelector('.settings-drawer');
      (drawer.classList.contains('has-section') ? drawer.querySelector('.settings-pane h2') : drawer.querySelector('.settings-menu [aria-current]'))?.focus();
    }
    else document.querySelector('.settings-toggle')?.focus();
    return;
  }
  editingGradeId = '';
  editingTarget = false;
  render();
  if (location.hash.endsWith('/materials')) appRoot.querySelector('#subject-materials')?.scrollIntoView();
  else if (location.hash.startsWith('#gpa/')) appRoot.querySelector('#grade')?.closest('section').scrollIntoView();
  else window.scrollTo(0, 0);
  for (const section of appRoot.children) {
    section.classList.add('view-enter');
  }
});

const themeColor = document.querySelector('meta[name="theme-color"]');
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('#theme').setAttribute('aria-pressed', String(theme === 'dark'));
  themeColor.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
applyTheme(document.documentElement.dataset.theme ?? 'light');
document.querySelector('#theme').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
  // The choice still applies to this visit when storage is blocked.
  try { localStorage.setItem('sm-theme', theme); } catch {}
});

// Fires only when another tab changes the stored data.
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== storageKeyFor(studyAccountId)) return;
  if (hasUnsavedData) return;
  studyData = loadStudyData(studyAccountId);
  applyAccountImages();
  if (currentPage !== 'quiz' && currentPage !== 'account' && !isEditingLibrary()) rerender();
});
applyAccountImages();
render();

// An open folder or subject form would lose its selected options if it were redrawn.
function isEditingLibrary() {
  return Boolean(appRoot.querySelector('#folder-form, #subject-form'));
}

function switchStudyAccount(accountId) {
  if (studyAccountId === accountId) return false;
  const pendingData = studyAccountId === 'pending' && hasStudyData(studyData) ? studyData : null;
  studyAccountId = accountId;
  studyData = loadStudyData(accountId);
  hasUnsavedData = false;
  // Keep anything entered while the account was still loading.
  if (pendingData) {
    updateOrWarn(latest => mergeStudyData(latest, pendingData));
    localStorage.removeItem(storageKeyFor('pending'));
    localStorage.removeItem(storageKeyFor('pending', LEGACY_STORAGE_KEY));
  }
  return true;
}

void smAccount.start(imagesOnly => {
  const switched = switchStudyAccount(smAccount.user?.id ?? (smAccount.phase === 'loading' ? 'pending' : null));
  applyAccountImages();
  if (smAccount.user && !imagesOnly) {
    void smAccount.refreshPlanner();
    void syncStudyData();
  }
  // Redrawing an open quiz would reload it and discard the answers.
  if (imagesOnly || currentPage === 'quiz' || (!switched && isEditingLibrary())) return;
  if (currentPage === 'account') render();
  else rerender();
});

window.addEventListener('sm-planner', () => {
  void uploadLocalPlanner();
  if (currentPage === 'quiz' || currentPage === 'account' || isEditingLibrary() ||
      appRoot.querySelector('.planner-form[open]')) return;
  rerender();
});
window.addEventListener('focus', () => {
  void smAccount.refreshPlanner();
  void syncStudyData();
});

appRoot.addEventListener('click', event => {
  if (event.target.closest('[data-close-settings]')) closeSettings();
  const themeChoice = event.target.closest('[data-theme-choice]');
  if (themeChoice) {
    applyTheme(themeChoice.dataset.themeChoice);
    try { localStorage.setItem('sm-theme', themeChoice.dataset.themeChoice); } catch {}
    render();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && currentPage === 'account') closeSettings();
});

// Opens and closes the "New …" forms with a short height and fade animation.
document.addEventListener('click', event => {
  const summary = event.target.closest('details.planner-form > summary');
  if (!summary || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const details = summary.parentElement;
  if (details.dataset.animating) { event.preventDefault(); return; }
  event.preventDefault();
  const opening = !details.open;
  const from = details.offsetHeight;
  details.open = true;
  const openHeight = details.offsetHeight;
  if (!opening) details.open = false;
  const closedHeight = details.offsetHeight;
  details.open = true;
  const to = opening ? openHeight : closedHeight;
  details.dataset.animating = '1';
  details.style.overflow = 'hidden';
  const easing = 'cubic-bezier(.3, .7, .2, 1)';
  const content = [...details.children].filter(child => child !== summary);
  const size = details.animate({height: [from + 'px', to + 'px']}, {duration: opening ? 280 : 220, easing});
  content.forEach(child => child.animate(
    opening ? {opacity: [0, 1], transform: ['translateY(-6px)', 'none']} : {opacity: [1, 0]},
    {duration: opening ? 260 : 140, delay: opening ? 60 : 0, easing, fill: 'backwards'}));
  size.onfinish = size.oncancel = () => {
    details.open = opening;
    details.style.overflow = '';
    delete details.dataset.animating;
    if (opening && matchMedia('(hover: hover)').matches) details.querySelector('input:not([type="hidden"]), textarea, select')?.focus({preventScroll: true});
  };
});
