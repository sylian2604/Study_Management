'use strict';

const {subjects, quizzes} = window.NEP_HOC_CATALOG;
const appRoot = document.querySelector('#app');
let studyAccountId = nepAccount.phase === 'loading' ? 'pending' : null;
let studyData = loadStudyData(studyAccountId);
const allSubjects = () => [...subjects, ...nepAccount.subjects];

const quizGroups = {'theo-chuong': 'Theo chương', 'giua-ky': 'Giữa kỳ', 'cuoi-ky': 'Cuối kỳ'};
const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const normalizeSearchText = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const intro = (title, subtitle) => '<h1>' + title + '</h1><p class="intro">' + subtitle + '</p>';
const link = (href, label) => '<a class="button" href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
const quizzesForSubject = id => quizzes.filter(quiz => quiz.subject === id);
const checklistForSubject = id => studyData.checklist.filter(item => item.subject === id);
const countCompletedItems = items => items.filter(item => item.done).length;
function saveOrWarn() {
  if (!saveStudyData(studyData, studyAccountId)) {
    alert('Trình duyệt không lưu được dữ liệu. Thay đổi hiện chỉ có trong phiên này.');
  }
}

function card(subject) {
  const items = checklistForSubject(subject.id);
  const quizCount = quizzesForSubject(subject.id).length;
  const completed = countCompletedItems(items);
  const href = escapeHtml('#subject/' + subject.id);
  const cover = nepAccount.images.get(subject.cover_path);
  return `<article class="card">
    ${cover ? '<img class="subject-cover" src="' + escapeHtml(cover) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : ''}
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
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    const base = '<base href="' + escapeHtml(source.href) + '">';
    frame.srcdoc = '<!doctype html>' + base + html.replace(/^\s*<!doctype html\s*>/i, '');
    status.replaceWith(frame);
    if (studyData.last !== quiz.url) {
      studyData.last = quiz.url;
      saveOrWarn();
    }
  } catch (error) {
    console.warn('Không mở được quiz.', error);
    status.textContent = 'Không mở được quiz. Hãy tạo lại bản web rồi thử lại.';
  }
}

function overview() {
  const last = quizzes.find(quiz => quiz.url === studyData.last);
  const completed = countCompletedItems(studyData.checklist);
  const total = studyData.checklist.length;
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
      <input id="search" type="search" placeholder="Ví dụ: DSA, Pipeline"></div>
    <p id="result-count" class="list-meta" role="status">${allSubjects().length} môn học</p>
    <div id="results" class="grid">${allSubjects().map(card).join('')}</div>`;
}

function accountPage(editId) {
  const heading = intro('Tài khoản', 'Quản lý môn học và giao diện cá nhân.');
  if (nepAccount.phase === 'unconfigured') {
    return heading + '<p class="panel">Đăng nhập sẽ khả dụng khi Nếp Học được kết nối với Supabase.</p>';
  }
  if (nepAccount.phase === 'loading') return heading + '<p role="status">Đang tải tài khoản…</p>';
  if (nepAccount.phase === 'error') {
    return heading + '<div class="panel stack"><p role="status">Không tải được tài khoản. Hãy tải lại trang để thử lại.</p>' +
      (nepAccount.user ? '<button data-account-action="sign-out">Đăng xuất</button>' : '') +
      '<p id="account-status" role="status"></p></div>';
  }
  if (!nepAccount.user) {
    return heading + `<section class="panel stack"><h2>Không gian học tập của bạn</h2>
      <p>Đăng nhập bằng Google để tạo thẻ môn và đồng bộ ảnh cá nhân.</p>
      <button data-account-action="sign-in">Tiếp tục với Google</button>
      <p id="account-status" role="status"></p></section>`;
  }
  const editing = nepAccount.subjects.find(subject => subject.id === editId);
  const subjectId = editing?.id ?? '';
  const imageInput = '<label>Ảnh JPEG, PNG hoặc WebP (tối đa 4 MB)<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>';
  const removeImage = text => '<label class="check"><input type="checkbox" name="remove-image">' + text + '</label>';
  return heading + `<section class="panel line">
    <p class="account-identity">${escapeHtml(nepAccount.user.email ?? 'Đã đăng nhập')}</p>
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
      </form>
      <form id="personal-background" class="panel stack">
        <h2>Ảnh nền</h2>${imageInput}
        ${nepAccount.profile?.background_path ? removeImage('Dùng lại nền mặc định') : ''}
        <button>Lưu ảnh nền</button>
      </form>
    </div>
    <section class="section stack"><h2>Môn học của tôi</h2>
      <div class="grid">${nepAccount.subjects.map(card).join('') || '<p class="muted">Bạn chưa tạo thẻ môn nào.</p>'}</div>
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
  const personal = nepAccount.subjects.some(entry => entry.id === subject.id);
  const cover = nepAccount.images.get(subject.cover_path);
  const sections = Object.entries(quizGroups).map(([id, label]) => {
    const list = quizzesForSubject(subject.id).filter(quiz => quiz.group === id);
    return '<section class="panel stack"><h2>' + label + '</h2>' + (list.length ? list.map(quiz =>
      '<div class="line row"><span>' + escapeHtml(quiz.title) + '</span>' + quizLink(quiz) + '</div>').join('') :
      '<p class="muted">Chưa có quiz.</p>') + '</section>';
  }).join('');
  return '<a class="back" href="#subjects">← Môn học</a>' + intro(escapeHtml(subject.name), 'Quiz ôn tập và ghi chú của môn.') +
    (personal ? link('#account/' + subject.id, 'Sửa thẻ môn') : '') +
    (cover ? '<img class="subject-detail-cover" src="' + escapeHtml(cover) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<div class="split section"><div class="stack">' + (personal ? '' : sections) +
    '<form id="notes" class="panel stack"><h2>Ghi chú bài giảng</h2><label>Ghi chú<textarea name="note" rows="5">' +
    escapeHtml(studyData.notes[subject.id] || '') + '</textarea></label><button>Lưu ghi chú</button><p class="status" role="status"></p></form></div>' +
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
    '<form class="panel stack" id="target"><h2>Mục tiêu GPA</h2><label>Mục tiêu hệ 4<input type="number" name="target" min="0" max="4" step="0.01" value="' +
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
    ({subjects: library, progress: progressPage, gpa: gpaPage, account: () => accountPage(id)}[activeNav] || overview)();
}

appRoot.addEventListener('input', event => {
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
        await nepAccount.saveBackground(data);
      } else {
        await nepAccount.saveSubject(form.dataset.subjectId, data);
        if (location.hash === '#account/' + form.dataset.subjectId) location.hash = '#account';
      }
    });
    return;
  }
  if (form.id === 'notes') {
    studyData.notes[activeSubject.id] = data.get('note');
    const saved = saveStudyData(studyData, studyAccountId);
    form.querySelector('.status').textContent = saved
      ? 'Đã lưu ghi chú trong trình duyệt.'
      : 'Không lưu được ghi chú. Nội dung hiện chỉ có trong phiên này.';
    return;
  }
  if (form.id === 'checklist') {
    const title = data.get('title').trim();
    if (!title) return;
    studyData.checklist.push({id: crypto.randomUUID(), subject: activeSubject.id, title, done: false});
  }
  if (form.id === 'target') studyData.target = data.get('target');
  if (form.id === 'grade') {
    const name = data.get('name').trim();
    const term = data.get('term').trim();
    if (!name || !term) return;
    const gradeEntry = {id: form.dataset.id || crypto.randomUUID(), name, term,
      credits: Number(data.get('credits')), score: Number(data.get('score'))};
    if (!Number.isSafeInteger(gradeEntry.credits) || gradeEntry.credits < 1 || !isScore(gradeEntry.score)) return;
    const existingGrade = studyData.grades.find(entry => entry.id === gradeEntry.id);
    if (existingGrade) Object.assign(existingGrade, gradeEntry);
    else studyData.grades.push(gradeEntry);
  }
  saveOrWarn();
  render();
  if (form.id === 'checklist') document.querySelector('#checklist input').focus();
});

appRoot.addEventListener('change', event => {
  const item = studyData.checklist.find(row => row.id === event.target.dataset.mark);
  if (!item) return;
  item.done = event.target.checked;
  saveOrWarn();
  render();
  document.querySelector('[data-mark="' + CSS.escape(item.id) + '"]').focus();
});

appRoot.addEventListener('click', event => {
  const action = event.target.closest('button');
  if (!action) return;
  if (action.dataset.accountAction) {
    void performAccountAction(action, action.dataset.accountAction === 'sign-in' ? nepAccount.signIn : nepAccount.signOut);
    return;
  }
  if (action.dataset.edit || action.hasAttribute('data-cancel')) {
    appRoot.innerHTML = gpaPage(action.dataset.edit);
    const gradeForm = appRoot.querySelector('#grade');
    gradeForm.classList.add('view-enter');
    gradeForm.querySelector('input').focus();
  }
  if (action.dataset.remove && confirm('Xóa mục checklist này?')) {
    studyData.checklist = studyData.checklist.filter(item => item.id !== action.dataset.remove);
    saveOrWarn();
    render();
  }
  if (action.dataset.delete && confirm('Xóa môn này khỏi bảng điểm?')) {
    studyData.grades = studyData.grades.filter(row => row.id !== action.dataset.delete);
    saveOrWarn();
    render();
  }
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  for (const section of appRoot.children) {
    section.classList.add('view-enter');
  }
});
render();

void nepAccount.start(() => {
  const accountId = nepAccount.user?.id ?? (nepAccount.phase === 'loading' ? 'pending' : null);
  if (studyAccountId !== accountId) {
    studyAccountId = accountId;
    studyData = loadStudyData(accountId);
  }
  const background = nepAccount.images.get(nepAccount.profile?.background_path);
  document.body.style.setProperty('--account-background', background ? 'url(' + JSON.stringify(background) + ')' : 'none');
  render();
});
