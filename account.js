'use strict';

const nepAccount = (() => {
  const config = window.NEP_ACCOUNT_CONFIG;
  const account = {phase: config ? 'loading' : 'unconfigured', user: null, subjects: [], profile: null, images: new Map()};
  const imageTypes = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
  const signedUrlLifetime = 60 * 60;
  let client;
  let notify;
  let revision = 0;
  let refreshTimer;

  function result({data, error}) {
    if (error) throw error;
    return data;
  }

  function loadSdk() {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.106.2/dist/umd/supabase.js';
      script.integrity = 'sha384-m/8UHFJHeU6nrCKP2hBnAseuvAKUmLF+8e5bWos5CJL023vuxX7kiVL5t8yjsJhV';
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  function bucket() {
    return client.storage.from('nep-images');
  }

  async function refresh(userId, currentRevision = revision) {
    const [subjectsResponse, profileResponse] = await Promise.all([
      client.from('nep_subjects').select('id,name,code,cover_path').eq('user_id', userId).order('created_at'),
      client.from('nep_profiles').select('background_path').eq('user_id', userId).maybeSingle(),
    ]);
    const subjects = result(subjectsResponse);
    const profile = result(profileResponse);
    const paths = [profile?.background_path, ...subjects.map(subject => subject.cover_path)]
      .filter(path => typeof path === 'string' && path.startsWith(userId + '/'));
    const images = new Map();
    if (paths.length) {
      const signed = result(await bucket().createSignedUrls([...new Set(paths)], signedUrlLifetime));
      for (const entry of signed) {
        if (!entry.signedUrl) continue;
        const url = new URL(entry.signedUrl);
        if (url.origin === config.url) images.set(entry.path, url.href);
      }
    }
    if (revision !== currentRevision) return;
    Object.assign(account, {subjects, profile, images, phase: 'ready'});
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (revision === currentRevision) void refresh(userId, currentRevision).catch(console.warn);
    }, (signedUrlLifetime - 300) * 1000);
    notify();
  }

  function applySession(session) {
    const user = session?.user ?? null;
    if (account.user?.id === user?.id && account.phase !== 'loading') return;
    const currentRevision = ++revision;
    clearTimeout(refreshTimer);
    Object.assign(account, {user, phase: user ? 'loading' : 'guest', subjects: [], profile: null, images: new Map()});
    notify();
    if (!user) return;
    // Run queries after Supabase finishes its auth-state callback.
    setTimeout(() => void refresh(user.id, currentRevision).catch(error => {
      if (revision !== currentRevision) return;
      console.warn('Không tải được tài khoản Nếp Học.', error);
      account.phase = 'error';
      notify();
    }), 0);
  }

  async function start(onChange) {
    if (!config) return;
    notify = onChange;
    try {
      await loadSdk();
      client = window.supabase.createClient(config.url, config.key, {
        auth: {flowType: 'pkce', storageKey: 'nep-hoc-auth-v1'},
      });
      client.auth.onAuthStateChange((_, session) => applySession(session));
    } catch (error) {
      console.warn('Không kết nối được Supabase.', error);
      account.phase = 'error';
      notify();
    }
  }

  async function signIn() {
    const redirect = new URL(location.href);
    redirect.hash = '';
    redirect.search = '';
    result(await client.auth.signInWithOAuth({provider: 'google', options: {redirectTo: redirect.href}}));
  }

  async function signOut() {
    result(await client.auth.signOut({scope: 'local'}));
  }

  async function upload(userId, file) {
    if (!file?.size) return null;
    const extension = imageTypes[file.type];
    if (!extension || file.size > 4 * 1024 * 1024) {
      throw new Error('Chọn ảnh JPEG, PNG hoặc WebP, tối đa 4 MB.');
    }
    const path = userId + '/' + crypto.randomUUID() + '.' + extension;
    result(await bucket().upload(path, file, {contentType: file.type}));
    return path;
  }

  async function removeImage(path) {
    if (!path) return;
    try {
      result(await bucket().remove([path]));
    } catch (error) {
      console.warn('Không dọn được ảnh cũ.', error);
    }
  }

  async function saveSubject(id, form) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const existing = account.subjects.find(subject => subject.id === id);
    if (id && !existing) throw new Error('Thẻ này không còn khả dụng.');
    const name = form.get('name').trim();
    const code = form.get('code').trim();
    if (!name || !code || name.length > 100 || code.length > 24) throw new Error('Nhập tên và mã môn hợp lệ.');
    const previous = existing?.cover_path ?? null;
    const uploaded = await upload(userId, form.get('image'));
    const coverPath = uploaded || (form.has('remove-image') ? null : previous);
    try {
      if (currentRevision !== revision) throw new Error('Phiên đăng nhập đã thay đổi.');
      const fields = {name, code, cover_path: coverPath};
      if (existing) {
        const update = client.from('nep_subjects').update(fields).eq('id', id).eq('user_id', userId);
        const guarded = previous ? update.eq('cover_path', previous) : update.is('cover_path', null);
        result(await guarded.select('id').single());
      } else {
        result(await client.from('nep_subjects').insert({...fields, user_id: userId}));
      }
    } catch (error) {
      await removeImage(uploaded);
      if (error.code === '23505') throw new Error('Mã môn này đã được sử dụng.');
      throw error;
    }
    if (previous !== coverPath) await removeImage(previous);
    await refresh(userId, currentRevision);
  }

  async function saveBackground(form) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const previous = account.profile?.background_path ?? null;
    const uploaded = await upload(userId, form.get('image'));
    if (!uploaded && !form.has('remove-image')) throw new Error('Chọn ảnh mới hoặc đánh dấu dùng lại ảnh mặc định.');
    try {
      if (currentRevision !== revision) throw new Error('Phiên đăng nhập đã thay đổi.');
      if (account.profile) {
        const update = client.from('nep_profiles').update({background_path: uploaded}).eq('user_id', userId);
        const guarded = previous ? update.eq('background_path', previous) : update.is('background_path', null);
        result(await guarded.select('user_id').single());
      } else {
        result(await client.from('nep_profiles').insert({user_id: userId, background_path: uploaded}));
      }
    } catch (error) {
      await removeImage(uploaded);
      throw error;
    }
    await removeImage(previous);
    await refresh(userId, currentRevision);
  }

  return Object.assign(account, {start, signIn, signOut, saveSubject, saveBackground});
})();
