'use strict';

const {subjects, quizzes} = window.SM_CATALOG;
const appRoot = document.querySelector('#app');
let studyAccountId = smAccount.phase === 'loading' ? 'pending' : null;
let studyData = loadStudyData(studyAccountId);
let hasUnsavedData = false;
let currentPage = 'overview';
let editingGradeId = '';
const allSubjects = () => [...subjects, ...smAccount.subjects];

const quizGroups = {'theo-chuong': 'Theo chương', 'giua-ky': 'Giữa kỳ', 'cuoi-ky': 'Cuối kỳ'};
const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const normalizeSearchText = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const intro = (title, subtitle) => '<h1>' + title + '</h1><p class="intro">' + subtitle + '</p>';
const link = (href, label) => '<a class="button" href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
const quizzesForSubject = id => quizzes.filter(quiz => quiz.subject === id);
const checklistForSubject = id => studyData.checklist.filter(item => item.subject === id);
const countCompletedItems = items => items.filter(item => item.done).length;

// Applies a change on top of the latest stored data, so another open tab is not overwritten.
function updateStudyData(change) {
  if (!hasUnsavedData) studyData = loadStudyData(studyAccountId);
  change(studyData);
  hasUnsavedData = !saveStudyData(studyData, studyAccountId);
  return !hasUnsavedData;
}

function updateOrWarn(change) {
  if (!updateStudyData(change)) {
    alert('Trình duyệt không lưu được dữ liệu. Thay đổi hiện chỉ có trong phiên này.');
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

function coverImage(path, className) {
  const url = smAccount.images.get(path);
  return url ? '<img class="' + className + '" data-image-path="' + escapeHtml(path) + '" src="' + escapeHtml(url) +
    '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '';
}

function applyAccountImages() {
  const background = smAccount.images.get(smAccount.profile?.background_path);
  document.body.style.setProperty('--account-background', background ? 'url(' + JSON.stringify(background) + ')' : 'none');
  for (const image of appRoot.querySelectorAll('[data-image-path]')) {
    const url = smAccount.images.get(image.dataset.imagePath);
    if (url && image.src !== url) image.src = url;
  }
}

function card(subject) {
  const items = checklistForSubject(subject.id);
  const quizCount = quizzesForSubject(subject.id).length;
  const completed = countCompletedItems(items);
  const href = escapeHtml('#subject/' + subject.id);
  return `<article class="card">
    ${coverImage(subject.cover_path, 'subject-cover')}
    <div class="card-meta"><span class="badge">${escapeHtml(subject.code)}</span><span>${quizCount} quiz</span></div>
    <h3>${escapeHtml(subject.name)}</h3>
    <p class="muted">${items.length ? completed + '/' + items.length + ' mục đã học' : 'Chưa có mục ôn tập'}</p>
    <a class="card-link" href="${href}" aria-label="Mở môn ${escapeHtml(subject.name)}">Mở môn <span aria-hidden="true">↗</span></a>
  </article>`;
}

function quizLink(quiz) {
  return link('#quiz/' + encodeURIComponent(quiz.url), 'Mở quiz');
}

async function renderQuiz(quiz) {
  const subject = subjects.find(entry => entry.id === quiz.subject);
  const backHref = subject ? '#subject/' + subject.id : '#subjects';
  appRoot.innerHTML = '<div class="stack">' + link(backHref, '← Quay lại môn học') +
    '<h1>' + escapeHtml(quiz.title) + '</h1><p role="status">Đang tải quiz…</p></div>';
  const status = appRoot.querySelector('[role="status"]');
  try {
    const source = new URL(quiz.url, location.href);
    const quizDirectory = new URL('quizzes/', location.href);
    if (source.origin !== quizDirectory.origin || !source.pathname.startsWith(quizDirectory.pathname)) {
      throw new Error('Đường dẫn quiz không hợp lệ.');
    }
    const response = await fetch(source.href + '.quiz.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const {html} = await response.json();
    if (typeof html !== 'string') throw new Error('Nội dung quiz không hợp lệ.');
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
    console.warn('Không mở được quiz.', error);
    status.textContent = 'Không mở được quiz. Hãy tạo lại bản web rồi thử lại.';
  }
}

function overview() {
  const last = quizzes.find(quiz => quiz.url === studyData.last);
  const items = allSubjects().flatMap(subject => checklistForSubject(subject.id));
  const completed = countCompletedItems(items);
  const total = items.length;
  return `<section class="hero" aria-labelledby="overview-title">
    <div class="hero-content">
      <p class="hero-kicker">Không gian học tập cá nhân</p>
      <h1 id="overview-title">Học theo <em>nhịp của bạn.</em></h1>
      <p class="hero-summary">${last
        ? 'Quiz mở gần nhất · ' + escapeHtml(last.title)
        : 'Tìm đề ôn, ghi lại bài học và theo dõi tiến độ theo từng môn.'}</p>
      <div class="hero-actions">${last ? quizLink(last) : link('#subjects', 'Khám phá môn học')}
      <a class="hero-link" href="${last ? '#subjects' : '#progress'}">${last ? 'Tất cả môn học' : 'Xem tiến độ'} <span aria-hidden="true">↗</span></a></div>
    </div>
  </section>
  <div class="dashboard-metrics">
    <section class="panel stat-panel">
      <div><h2>Tiến độ ôn tập</h2><p class="metric">${completed}<span> / ${total} mục</span></p></div>
      <a href="#progress">Xem tiến độ <span aria-hidden="true">↗</span></a>
      <progress aria-label="Tiến độ ôn tập" value="${completed}" max="${Math.max(1, total)}"></progress>
    </section>
    <section class="panel stat-panel">
      <div><h2>GPA tích lũy</h2><p class="metric">${formatGpa(studyData.grades)}<span> / 4,00</span></p></div>
      <a href="#gpa">Xem bảng điểm <span aria-hidden="true">↗</span></a>
      <p class="muted">${studyData.grades.length ? studyData.grades.length + ' môn đã nhập điểm' : 'Chưa có điểm đã lưu'}</p>
    </section>
  </div>
  <section class="section stack">
    <div class="section-heading"><h2>Môn học của bạn</h2><a href="#subjects">Xem tất cả <span aria-hidden="true">↗</span></a></div>
    <div class="grid">${allSubjects().map(card).join('')}</div>
  </section>`;
}

function library() {
  return intro('Thư viện môn học', 'Tìm theo tên môn, mã môn hoặc tên quiz.') +
    `<div class="library-search"><label for="search">Tìm trong thư viện</label>
      <input id="search" name="search" type="search" placeholder="Ví dụ: DSA, Pipeline"></div>
    <p id="result-count" class="list-meta" role="status">${allSubjects().length} môn học</p>
    <div id="results" class="grid">${allSubjects().map(card).join('')}</div>`;
}

function studyDataPanel() {
  const canImportGuest = smAccount.user && hasStudyData(loadStudyData(null));
  return `<section class="panel stack section"><h2>Dữ liệu học tập</h2>
    <p class="muted">Checklist, ghi chú và GPA chỉ lưu trong trình duyệt này. Hãy tải bản sao lưu trước khi đổi máy hoặc xóa dữ liệu trình duyệt.</p>
    <div class="actions"><button data-study-action="export">Tải bản sao lưu</button>
    <button class="secondary" data-study-action="import">Nhập bản sao lưu</button>
    ${canImportGuest ? '<button class="secondary" data-study-action="import-guest">Gộp dữ liệu từ chế độ khách</button>' : ''}</div>
    <input id="backup-file" type="file" accept="application/json,.json" hidden>
    <p id="study-data-status" class="status" role="status"></p></section>`;
}

function accountPage(editId) {
  return accountSection(editId) + (smAccount.phase === 'loading' ? '' : studyDataPanel());
}

function accountSection(editId) {
  const heading = intro('Tài khoản', 'Quản lý môn học và giao diện cá nhân.');
  if (smAccount.phase === 'unconfigured') {
    return heading + '<p class="panel">Đăng nhập sẽ khả dụng khi trang được kết nối với Supabase.</p>';
  }
  if (smAccount.phase === 'loading') return heading + '<p role="status">Đang tải tài khoản…</p>';
  if (smAccount.phase === 'error') {
    return heading + '<div class="panel stack"><p role="status">Không tải được tài khoản. Hãy tải lại trang để thử lại.</p>' +
      (smAccount.user ? '<button data-account-action="sign-out">Đăng xuất</button>' : '') +
      '<p id="account-status" role="status"></p></div>';
  }
  if (!smAccount.user) {
    return heading + `<section class="panel stack"><h2>Không gian học tập của bạn</h2>
      <p>Đăng nhập bằng Google để tạo thẻ môn và đồng bộ ảnh cá nhân.</p>
      <button data-account-action="sign-in">Tiếp tục với Google</button>
      <p id="account-status" role="status"></p></section>`;
  }
  const editing = smAccount.subjects.find(subject => subject.id === editId);
  const subjectId = editing?.id ?? '';
  const imageInput = '<label>Ảnh JPEG, PNG hoặc WebP (tối đa 4 MB)<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>';
  const removeImage = text => '<label class="check"><input type="checkbox" name="remove-image">' + text + '</label>';
  return heading + `<section class="panel line">
    <p class="account-identity">${escapeHtml(smAccount.user.email ?? 'Đã đăng nhập')}</p>
    <button class="secondary" data-account-action="sign-out">Đăng xuất</button>
    </section><p id="account-status" class="status" role="status"></p>
    <div class="split section">
      <form id="personal-subject" class="panel stack" data-subject-id="${escapeHtml(subjectId)}">
        <h2>${editing ? 'Sửa thẻ môn' : 'Tạo thẻ môn'}</h2>
        <label>Tên môn<input name="name" maxlength="100" value="${escapeHtml(editing?.name ?? '')}" required></label>
        <label>Mã môn<input name="code" maxlength="24" value="${escapeHtml(editing?.code ?? '')}" required></label>
        <h3>Ảnh bìa</h3>${imageInput}
        ${editing?.cover_path ? removeImage('Bỏ ảnh bìa hiện tại') : ''}
        <div class="line"><button>${editing ? 'Lưu thẻ môn' : 'Tạo thẻ môn'}</button>
        ${editing ? '<a href="#account" class="back">Hủy sửa</a>' : ''}</div>
        ${editing ? '<button type="button" class="secondary" data-remove-subject="' + escapeHtml(subjectId) + '">Xóa thẻ môn</button>' : ''}
      </form>
      <form id="personal-background" class="panel stack">
        <h2>Ảnh nền</h2>${imageInput}
        ${smAccount.profile?.background_path ? removeImage('Dùng lại nền mặc định') : ''}
        <button>Lưu ảnh nền</button>
      </form>
    </div>
    <section class="section stack"><h2>Môn học của tôi</h2>
      <div class="grid">${smAccount.subjects.map(card).join('') || '<p class="muted">Bạn chưa tạo thẻ môn nào.</p>'}</div>
    </section>`;
}

async function performAccountAction(control, action) {
  const status = appRoot.querySelector('#account-status');
  control.disabled = true;
  if (status) status.textContent = 'Đang xử lý…';
  try {
    await action();
  } catch (error) {
    if (status?.isConnected) {
      status.textContent = error.message || 'Không thực hiện được thao tác. Hãy thử lại.';
    }
  } finally {
    if (control.isConnected) control.disabled = false;
  }
}

function subjectPage(subject) {
  const items = checklistForSubject(subject.id);
  const personal = smAccount.subjects.some(entry => entry.id === subject.id);
  const sections = Object.entries(quizGroups).map(([id, label]) => {
    const list = quizzesForSubject(subject.id).filter(quiz => quiz.group === id);
    return '<section class="panel stack"><h2>' + label + '</h2>' + (list.length ? list.map(quiz =>
      '<div class="line row"><span>' + escapeHtml(quiz.title) + '</span>' + quizLink(quiz) + '</div>').join('') :
      '<p class="muted">Chưa có quiz.</p>') + '</section>';
  }).join('');
  return '<a class="back" href="#subjects">← Môn học</a>' + intro(escapeHtml(subject.name), 'Quiz ôn tập và ghi chú của môn.') +
    (personal ? link('#account/' + subject.id, 'Sửa thẻ môn') : '') +
    coverImage(subject.cover_path, 'subject-detail-cover') +
    '<div class="split section"><div class="stack">' + (personal ? '' : sections) +
    '<section id="notes" class="panel stack"><h2>Ghi chú bài giảng</h2><label>Ghi chú<textarea name="note" rows="5">' +
    escapeHtml(studyData.notes[subject.id] || '') + '</textarea></label><p class="status" role="status">Ghi chú tự lưu khi bạn gõ.</p></section></div>' +
    '<section class="panel stack"><h2>Checklist ôn tập</h2><p>' + countCompletedItems(items) + '/' + items.length + ' mục đã học</p>' +
    items.map(item => '<div class="line row"><label class="check"><input type="checkbox" data-mark="' + escapeHtml(item.id) +
    '"' + (item.done ? ' checked' : '') + '><span>' + escapeHtml(item.title) + '</span></label><button type="button" class="secondary" data-remove="' +
    escapeHtml(item.id) + '" aria-label="Xóa mục ' + escapeHtml(item.title) + '">Xóa</button></div>').join('') +
    '<form id="checklist" class="stack"><label>Mục cần học<input name="title" required maxlength="160"></label><button>Thêm mục</button></form></section></div>';
}

function progressPage() {
  return intro('Tiến độ học tập', 'Tiến độ được tính từ những mục bạn đã đánh dấu.') +
    '<div class="panel stack">' + allSubjects().map(subject => {
      const items = checklistForSubject(subject.id);
      return '<div class="stack row"><div class="line"><a href="#subject/' + escapeHtml(subject.id) + '">' + escapeHtml(subject.name) +
        '</a><span>' + countCompletedItems(items) + '/' + items.length + ' mục đã học</span></div><progress aria-label="Tiến độ ' +
        escapeHtml(subject.name) + '" value="' + countCompletedItems(items) + '" max="' + Math.max(1, items.length) + '"></progress></div>';
    }).join('') + '</div>';
}

function gpaPage(editId) {
  const editing = studyData.grades.find(row => row.id === editId) || {};
  const terms = [...new Set(studyData.grades.map(row => row.term))];
  return intro('Kết quả học tập', 'GPA hệ 4 được tính theo số tín chỉ của từng môn.') +
    '<div class="split"><section class="panel stack"><h2>GPA tích lũy</h2><p class="metric">' + formatGpa(studyData.grades) +
    (studyData.grades.length ? ' / 4,00' : '') + '</p>' +
    terms.map(term => '<p class="line"><span>' + escapeHtml(term) + '</span><strong>' +
      formatGpa(studyData.grades.filter(row => row.term === term)) + '</strong></p>').join('') + '</section>' +
    '<form class="panel stack" id="target"><h2>Mục tiêu GPA</h2><p>' + describeGpaTarget(studyData.grades, studyData.target) + '</p><label>Mục tiêu hệ 4<input type="number" name="target" min="0" max="4" step="0.01" value="' +
    escapeHtml(studyData.target) + '" required></label><button>Lưu mục tiêu</button></form></div>' +
    '<form class="panel stack section" id="grade" data-id="' + escapeHtml(editing.id || '') + '"><h2>' + (editing.id ? 'Sửa môn đã học' : 'Thêm môn đã học') +
    '</h2><div class="fields"><label>Tên môn<input name="name" required maxlength="100" value="' + escapeHtml(editing.name || '') +
    '"></label><label>Học kỳ<input name="term" placeholder="Ví dụ: HK261" required maxlength="40" value="' + escapeHtml(editing.term || '') +
    '"></label><label>Tín chỉ<input name="credits" type="number" min="1" step="1" required value="' + (editing.credits ?? '') +
    '"></label><label>Điểm hệ 4<input name="score" type="number" min="0" max="4" step="0.01" required value="' + (editing.score ?? '') +
    '"></label></div><div class="line"><button>' + (editing.id ? 'Lưu thay đổi' : 'Thêm môn') +
    '</button>' + (editing.id ? '<button type="button" class="secondary" data-cancel>Hủy sửa</button>' : '') + '</div></form>' +
    '<section class="panel section stack"><h2>Bảng điểm đã nhập</h2>' + (studyData.grades.length ?
    '<div class="scroll"><table><thead><tr><th>Môn</th><th>Học kỳ</th><th>Tín chỉ</th><th>Điểm</th><th>Thao tác</th></tr></thead><tbody>' +
    studyData.grades.map(row => '<tr><td>' + escapeHtml(row.name) + '</td><td>' + escapeHtml(row.term) + '</td><td>' + row.credits +
      '</td><td>' + gpaFormatter.format(row.score) + '</td><td><button class="secondary" data-edit="' + escapeHtml(row.id) + '">Sửa</button> ' +
      '<button class="secondary" data-delete="' + escapeHtml(row.id) + '">Xóa</button></td></tr>').join('') + '</tbody></table></div>' :
    '<p class="muted">Chưa có điểm.</p>') + '</section>';
}

let activeSubject;
function render() {
  const [page, id] = location.hash.slice(1).split('/');
  activeSubject = page === 'subject' && allSubjects().find(subject => subject.id === id);
  const activeQuiz = page === 'quiz' && quizzes.find(quiz => encodeURIComponent(quiz.url) === id);
  currentPage = activeQuiz ? 'quiz' : page;
  const activeNav = activeSubject || activeQuiz ? 'subjects' : ['subjects', 'progress', 'gpa', 'account'].includes(page) ? page : 'overview';
  document.querySelectorAll('nav a').forEach(anchor => {
    if (anchor.hash === '#' + activeNav) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  });
  if (activeQuiz) {
    void renderQuiz(activeQuiz);
    return;
  }
  appRoot.innerHTML = activeSubject ? subjectPage(activeSubject) :
    ({subjects: library, progress: progressPage, gpa: () => gpaPage(editingGradeId), account: () => accountPage(id)}[activeNav] || overview)();
}

function fieldSelector(field) {
  return (field.form ? '#' + field.form.id + ' ' : '') + '[name="' + field.name + '"]';
}

// Redraws the page without losing text that is typed but not submitted, or the caret position.
function rerender() {
  // Notes are saved on every keystroke, so the stored value is already the latest one.
  const drafts = [...appRoot.querySelectorAll('input[name]:not([type="file"], [type="checkbox"])')]
    .filter(field => field.value !== field.defaultValue)
    .map(field => ({selector: fieldSelector(field), value: field.value}));
  const focused = appRoot.contains(document.activeElement) && document.activeElement.name ? document.activeElement : null;
  const focus = focused && {selector: fieldSelector(focused), start: focused.selectionStart, end: focused.selectionEnd};
  render();
  for (const {selector, value} of drafts) {
    const field = appRoot.querySelector(selector);
    if (!field) continue;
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
      ? 'Đã lưu ghi chú trong trình duyệt.'
      : 'Không lưu được ghi chú. Nội dung hiện chỉ có trong phiên này.';
    return;
  }
  if (event.target.id !== 'search') return;
  const query = normalizeSearchText(event.target.value.trim());
  const matches = allSubjects().filter(subject => normalizeSearchText([subject.name, subject.code,
    ...quizzesForSubject(subject.id).map(quiz => quiz.title)].join(' ')).includes(query));
  document.querySelector('#result-count').textContent = matches.length + ' môn học';
  document.querySelector('#results').innerHTML = matches.length
    ? matches.map(card).join('')
    : '<p class="panel empty-results">Không tìm thấy môn hoặc quiz phù hợp.</p>';
});

appRoot.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  if (form.id === 'personal-subject' || form.id === 'personal-background') {
    const button = form.querySelector('button');
    void performAccountAction(button, async () => {
      if (form.id === 'personal-background') {
        await smAccount.saveBackground(data);
      } else {
        await smAccount.saveSubject(form.dataset.subjectId, data);
        if (location.hash === '#account/' + form.dataset.subjectId) location.hash = '#account';
      }
    });
    return;
  }
  if (form.id === 'checklist') {
    const title = data.get('title').trim();
    if (!title) return;
    const item = {id: crypto.randomUUID(), subject: activeSubject.id, title, done: false};
    updateOrWarn(latest => latest.checklist.push(item));
  }
  if (form.id === 'target') updateOrWarn(latest => { latest.target = data.get('target'); });
  if (form.id === 'grade') {
    const name = data.get('name').trim();
    const term = data.get('term').trim();
    if (!name || !term) return;
    const gradeEntry = {id: form.dataset.id || crypto.randomUUID(), name, term,
      credits: Number(data.get('credits')), score: Number(data.get('score'))};
    if (!Number.isSafeInteger(gradeEntry.credits) || gradeEntry.credits < 1 || !isScore(gradeEntry.score)) return;
    updateOrWarn(latest => {
      const existingGrade = latest.grades.find(entry => entry.id === gradeEntry.id);
      if (existingGrade) Object.assign(existingGrade, gradeEntry);
      else latest.grades.push(gradeEntry);
    });
    editingGradeId = '';
  }
  form.reset();
  rerender();
  if (form.id === 'checklist') document.querySelector('#checklist input').focus();
});

appRoot.addEventListener('change', event => {
  if (event.target.id === 'backup-file') {
    void importBackup(event.target);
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
  appRoot.querySelector('#study-data-status').textContent = message;
}

function downloadBackup() {
  const url = URL.createObjectURL(new Blob([exportStudyData(loadStudyData(studyAccountId))], {type: 'application/json'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'sm-sao-luu-' + new Date().toISOString().slice(0, 10) + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importBackup(input) {
  const accountId = studyAccountId;
  const status = appRoot.querySelector('#study-data-status');
  try {
    const backup = importStudyData(await input.files[0].text());
    if (accountId !== studyAccountId || !status.isConnected) return;
    updateOrWarn(latest => mergeStudyData(latest, backup));
    showStudyDataStatus('Đã gộp bản sao lưu vào dữ liệu hiện tại.');
  } catch (error) {
    status.textContent = error.message;
    input.value = '';
  }
}

appRoot.addEventListener('click', event => {
  const action = event.target.closest('button');
  if (!action) return;
  if (action.dataset.accountAction) {
    void performAccountAction(action, action.dataset.accountAction === 'sign-in' ? smAccount.signIn : smAccount.signOut);
    return;
  }
  if (action.dataset.studyAction === 'export') downloadBackup();
  if (action.dataset.studyAction === 'import') appRoot.querySelector('#backup-file').click();
  if (action.dataset.studyAction === 'import-guest') {
    updateOrWarn(latest => mergeStudyData(latest, loadStudyData(null)));
    showStudyDataStatus('Đã gộp dữ liệu chế độ khách vào tài khoản này.');
  }
  if (action.dataset.removeSubject && confirm('Xóa thẻ môn này cùng checklist và ghi chú của môn?')) {
    const id = action.dataset.removeSubject;
    void performAccountAction(action, async () => {
      await smAccount.removeSubject(id);
      updateOrWarn(latest => {
        latest.checklist = latest.checklist.filter(item => item.subject !== id);
        delete latest.notes[id];
      });
      if (location.hash === '#account/' + id) location.hash = '#account';
    });
    return;
  }
  if (action.dataset.edit || action.hasAttribute('data-cancel')) {
    editingGradeId = action.dataset.edit ?? '';
    render();
    const gradeForm = appRoot.querySelector('#grade');
    gradeForm.classList.add('view-enter');
    gradeForm.querySelector('input').focus();
  }
  if (action.dataset.remove && confirm('Xóa mục checklist này?')) {
    updateOrWarn(latest => { latest.checklist = latest.checklist.filter(item => item.id !== action.dataset.remove); });
    rerender();
  }
  if (action.dataset.delete && confirm('Xóa môn này khỏi bảng điểm?')) {
    updateOrWarn(latest => { latest.grades = latest.grades.filter(row => row.id !== action.dataset.delete); });
    rerender();
  }
});

window.addEventListener('hashchange', () => {
  editingGradeId = '';
  render();
  window.scrollTo(0, 0);
  for (const section of appRoot.children) {
    section.classList.add('view-enter');
  }
});

// Fires only when another tab changes the stored data.
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== storageKeyFor(studyAccountId)) return;
  if (hasUnsavedData) return;
  studyData = loadStudyData(studyAccountId);
  if (currentPage !== 'quiz' && currentPage !== 'account') rerender();
});
render();

function switchStudyAccount(accountId) {
  if (studyAccountId === accountId) return;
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
}

void smAccount.start(imagesOnly => {
  switchStudyAccount(smAccount.user?.id ?? (smAccount.phase === 'loading' ? 'pending' : null));
  applyAccountImages();
  // Redrawing an open quiz would reload it and discard the answers.
  if (imagesOnly || currentPage === 'quiz') return;
  if (currentPage === 'account') render();
  else rerender();
});
