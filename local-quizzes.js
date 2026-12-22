'use strict';

let quizDatabasePromise;
function quizDatabase() {
  if (quizDatabasePromise) return quizDatabasePromise;
  quizDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('sm-local-quizzes', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('quizzes', {keyPath: 'id'}).createIndex('scope', 'scope');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { quizDatabasePromise = null; throw error; });
  return quizDatabasePromise;
}

async function quizStorage(mode, operation) {
  const database = await quizDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('quizzes', mode);
    const request = operation(transaction.objectStore('quizzes'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error || request.error);
  });
}

function quizScope(subjectId) {
  return JSON.stringify([studyAccountId || 'guest', subjectId]);
}

async function renderLocalQuizList(subjectId) {
  const list = appRoot.querySelector('#local-quiz-list');
  if (!list) return;
  try {
    const rows = await quizStorage('readonly', store => store.index('scope').getAll(quizScope(subjectId)));
    if (!list.isConnected) return;
    list.innerHTML = rows.map(item => `<div class="line row"><strong>${escapeHtml(item.name)}</strong>
      <div class="actions"><button type="button" class="secondary" data-open-local="${escapeHtml(item.id)}">Open quiz</button>
      ${iconButton('delete', 'Delete ' + item.name, 'data-remove-local', item.id)}</div></div>`).join('');
  } catch {
    if (list.isConnected) list.textContent = 'Your browser could not access the local quiz library.';
  }
}

function showLocalQuiz(name, html, back) {
  appRoot.replaceChildren();
  const link = document.createElement('a');
  link.className = 'button secondary';
  link.href = back;
  link.innerHTML = uiIcon('back') + 'Back to subject';
  link.addEventListener('click', event => { event.preventDefault(); render(); });
  const heading = document.createElement('h1');
  heading.textContent = name.replace(/\.html?$/i, '');
  const frame = document.createElement('iframe');
  frame.title = heading.textContent;
  frame.className = 'quiz-frame';
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
  const isolation = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' data: blob:; style-src \'unsafe-inline\' data:; img-src data: blob:; font-src data:; media-src data: blob:; form-action \'none\'">';
  frame.srcdoc = '<!doctype html>' + isolation + html.replace(/^\s*<!doctype html\s*>/i, '');
  appRoot.append(link, heading, frame);
  currentPage = 'quiz';
  updatePomodoroDisplay();
  window.scrollTo(0, 0);
}

async function addLocalQuiz(control) {
  const file = control.files[0];
  const subjectId = activeSubject?.id;
  const scope = quizScope(subjectId);
  if (!subjectId || !file || !/\.html?$/i.test(file.name) || !file.size || file.size > 12_000_000) {
    throw new Error('Choose an HTML file under 12 MB.');
  }
  const html = await file.text();
  const existing = await quizStorage('readonly', store => store.index('scope').getAll(scope));
  const previous = existing.find(item => item.name === file.name);
  if (previous && !confirm('Replace the saved quiz with the same name?')) { control.value = ''; return; }
  if (!control.isConnected) return;
  const id = previous?.id || crypto.randomUUID();
  await quizStorage('readwrite', store => store.put({id, scope, name: file.name, html}));
  if (control.isConnected) showLocalQuiz(file.name, html, location.hash);
}

function handleLocalQuizClick(button) {
  const id = button.dataset.openLocal || button.dataset.removeLocal;
  if (!id) return false;
  const scope = quizScope(activeSubject?.id);
  void performAction(button, async () => {
    const item = await quizStorage('readonly', store => store.get(id));
    if (!item || item.scope !== scope || !button.isConnected) return;
    if (button.dataset.openLocal) showLocalQuiz(item.name, item.html, location.hash);
    else if (confirm('Delete the quiz stored in this browser?')) {
      await quizStorage('readwrite', store => store.delete(id));
      if (button.isConnected) void renderLocalQuizList(activeSubject.id);
    }
  });
  return true;
}

let activeCoverUrl;
function applyCoverPalette(url) {
  if (activeCoverUrl === url) return;
  activeCoverUrl = url;
  const root = document.documentElement;
  root.style.removeProperty('--cover-hue');
  root.style.removeProperty('--cover-saturation');
  if (!url) return;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => {
    if (activeCoverUrl !== url) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 12;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, 12, 12);
      const colors = context.getImageData(0, 0, 12, 12).data;
      const total = [0, 0, 0];
      let count = 0;
      for (let i = 0; i < colors.length; i += 4) {
        const rgb = colors.slice(i, i + 3);
        const brightness = (rgb[0] + rgb[1] + rgb[2]) / 3;
        if (colors[i + 3] < 70 || brightness < 18 || brightness > 244) continue;
        const weight = Math.max(12, Math.max(...rgb) - Math.min(...rgb));
        rgb.forEach((value, index) => { total[index] += value * weight; });
        count += weight;
      }
      if (!count) return;
      const [r, g, b] = total.map(value => value / count / 255);
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const delta = max - min;
      const base = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
      const hue = delta ? (60 * base + 360) % 360 : 190;
      root.style.setProperty('--cover-hue', hue.toFixed(1));
      root.style.setProperty('--cover-saturation', Math.round(Math.min(36, Math.max(7, delta * 120))) + '%');
    } catch {} // A remote image without canvas access can still be used as the cover.
  };
  image.src = url;
}


async function exportLocalQuizzes(subjects) {
  const groups = await Promise.all(subjects.map(async subject => {
    const items = await quizStorage('readonly', store => store.index('scope').getAll(quizScope(subject.id)));
    return items.map(({id, name, html}) => ({id, name, html, subjectId: subject.id}));
  }));
  return groups.flat();
}

async function importLocalQuizzes(items, subjects) {
  const subjectIds = new Set(subjects.map(subject => subject.id));
  for (const {id, name, html, subjectId} of items) {
    if (!subjectIds.has(subjectId)) continue;
    const scope = quizScope(subjectId);
    // Use a new ID on a cross-account import to keep private local scopes separate.
    const rows = await quizStorage('readonly', store => store.index('scope').getAll(scope));
    if (rows.some(row => row.name === name || row.id === id)) continue;
    await quizStorage('readwrite', store => store.add({id: crypto.randomUUID(), name, html, scope}));
  }
}

async function exportAccountImages(subjects) {
  if (!smAccount.user) return [];
  const images = [{subjectId: null, path: smAccount.profile?.background_path},
    ...subjects.map(subject => ({subjectId: subject.id, path: subject.cover_path}))].filter(item => item.path);
  return Promise.all(images.map(async ({subjectId, path}) => {
    const url = smAccount.images.get(path);
    if (!url) throw new Error('Could not load the images. Refresh the page before backing up.');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not download an image for the backup.');
    const blob = await response.blob();
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read the image.'));
      reader.readAsDataURL(blob);
    });
    return {subjectId, data};
  }));
}

async function importAccountImages(images, accountId) {
  for (const image of images) {
    if (studyAccountId !== accountId) return;
    const subject = allSubjects().find(row => row.id === image.subjectId);
    if (image.subjectId === null ? Boolean(smAccount.profile?.background_path) : !subject || subject.cover_path) continue;
    const form = new FormData();
    form.append('image', await (await fetch(image.data)).blob(), 'cover');
    if (studyAccountId !== accountId) return;
    if (subject) {
      const {name, code, folder_id, quiz_set} = subject;
      await smAccount.saveSubject(subject.id, {name, code, folder_id, quiz_set}, form);
    } else await smAccount.saveBackground(form);
  }
}
