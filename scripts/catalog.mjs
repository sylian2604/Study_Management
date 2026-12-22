import {copyFile, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename, dirname, extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const subjects = JSON.parse(await readFile(join(root, 'subjects.json'), 'utf8'));
const groups = ['theo-chuong', 'giua-ky', 'cuoi-ky'];
const dist = join(root, 'dist');
const htmlExtension = /\.html?$/i;
const assetExtension = /\.(?:css|js|mjs|json|txt|png|jpe?g|webp|gif|avif|ico|mp3|ogg|mp4|webm|woff2?)$/i;

if (!Array.isArray(subjects) || subjects.some(subject =>
  !subject || typeof subject.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subject.id) ||
  typeof subject.name !== 'string' || !subject.name.trim() ||
  typeof subject.code !== 'string' || !subject.code.trim()) ||
  new Set(subjects.map(subject => subject.id)).size !== subjects.length) {
  throw new Error('subjects.json phải có ID môn hợp lệ và không trùng.');
}

async function listEntries(path) {
  try {
    return (await readdir(path, {withFileTypes: true}))
      .filter(entry => !entry.name.startsWith('.'))
      .sort((left, right) => left.name.localeCompare(right.name, 'vi'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

const quizzes = [];

async function collectQuizzes(subjectId, group, folders = []) {
  const segments = ['quizzes', subjectId, group, ...folders];
  const directory = join(root, ...segments);
  const entries = await listEntries(directory);
  const index = folders.length && entries.find(entry =>
    entry.isFile() && /^index\.html?$/i.test(entry.name));
  const quizFiles = index ? [index] : entries.filter(entry =>
    entry.isFile() && htmlExtension.test(entry.name));

  for (const entry of quizFiles) {
    const url = [...segments, entry.name].map(encodeURIComponent).join('/');
    const name = entry === index ? folders.at(-1) : basename(entry.name, extname(entry.name));
    const title = url === 'quizzes/kien-truc-may-tinh/theo-chuong/Pipeline%20-%20Quiz%20m%E1%BA%ABu.html'
      ? 'Pipeline - Sample Quiz' : name;
    quizzes.push({subject: subjectId, group, title, url});
    const target = join(dist, ...segments, entry.name + '.quiz.json');
    await mkdir(dirname(target), {recursive: true});
    const html = await readFile(join(directory, entry.name), 'utf8');
    await writeFile(target, JSON.stringify({html}));
  }
  if (index) await copyAssets(segments, entries);
  else {
    await copyAssets(segments, entries.filter(entry => entry.isFile()));
    for (const entry of entries.filter(entry => entry.isDirectory())) {
      await collectQuizzes(subjectId, group, [...folders, entry.name]);
    }
  }
}

async function copyAssets(segments, entries) {
  for (const entry of entries) {
    const source = join(root, ...segments, entry.name);
    if (entry.isDirectory()) {
      await copyAssets([...segments, entry.name], await listEntries(source));
    } else if (entry.isFile() && assetExtension.test(entry.name) && !/\.quiz\.json$/i.test(entry.name)) {
      const target = join(dist, ...segments, entry.name);
      await mkdir(dirname(target), {recursive: true});
      await copyFile(source, target);
    }
  }
}

async function optionalEnv(name) {
  if (globalThis.Deno && (await Deno.permissions.query({name: 'env', variable: name})).state !== 'granted') {
    return undefined;
  }
  return process.env[name];
}

const [url, key, vapidPublicKey] = await Promise.all([
  optionalEnv('SM_SUPABASE_URL'), optionalEnv('SM_SUPABASE_PUBLISHABLE_KEY'),
  optionalEnv('SM_VAPID_PUBLIC_KEY'),
]);
let accountConfig = null;
if (url || key) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url ?? '') ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    throw new Error('Cần URL Supabase chuẩn và khóa sb_publishable_ để bật tài khoản.');
  }
  if (vapidPublicKey && !/^[A-Za-z0-9_-]{87}$/.test(vapidPublicKey)) throw new Error('SM_VAPID_PUBLIC_KEY không hợp lệ.');
  accountConfig = {url, key, vapidPublicKey: vapidPublicKey || null};
}

// Start with a fresh output tree so removed quizzes cannot survive a rebuild.
await rm(dist, {recursive: true, force: true});
await mkdir(dist);
for (const file of ['index.html', 'style.css', 'app.js', 'study-data.js', 'account.js', 'library.js', 'study-desk.webp', 'planner-data.js', 'planner.js', 'planner.css',
  'pomodoro.js', 'grade-chart.js', 'local-quizzes.js', 'reminder-settings.js', 'reminder-worker.js', 'study-sync.js']) {
  await copyFile(join(root, file), join(dist, file));
}
await mkdir(join(dist, 'fonts'));
for (const entry of await listEntries(join(root, 'fonts'))) {
  await copyFile(join(root, 'fonts', entry.name), join(dist, 'fonts', entry.name));
}
await writeFile(join(dist, 'account-config.js'), 'window.SM_ACCOUNT_CONFIG = ' + JSON.stringify(accountConfig) + ';\n');
for (const subject of subjects) {
  for (const group of groups) {
    await collectQuizzes(subject.id, group);
  }
}
const catalog = 'window.SM_CATALOG = ' + JSON.stringify({subjects, quizzes}, null, 2) + ';\n';
await writeFile(join(root, 'catalog.js'), catalog);
await writeFile(join(dist, 'catalog.js'), catalog);
// Adds a content hash to each stylesheet and script, so a browser never mixes a new page with old cached files.
const page = await readFile(join(dist, 'index.html'), 'utf8');
const versioned = [];
for (const match of page.matchAll(/(?:href|src)="([\w./-]+\.(?:css|js))"/g)) {
  const hash = createHash('sha256').update(await readFile(join(dist, match[1]))).digest('hex').slice(0, 10);
  versioned.push([match[0], match[0].replace(match[1], match[1] + '?v=' + hash)]);
}
await writeFile(join(dist, 'index.html'), versioned.reduce((html, [from, to]) => html.replace(from, to), page));
console.log('Đã tạo bản web trong dist/ với ' + quizzes.length + ' quiz.');
