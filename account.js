'use strict';

const smAccount = (() => {
  const config = window.SM_ACCOUNT_CONFIG;
  const account = {phase: config ? 'loading' : 'unconfigured', user: null, folders: [], subjects: [], profile: null, images: new Map(), planner: [], plannerPhase: 'idle'};
  const imageTypes = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
  const signedUrlLifetime = 60 * 60;
  // Supabase cannot rename a bucket in place, so existing images stay in the original one.
  const imageBucket = 'nep-images';
  const authStorageKey = 'sm-auth-v1';
  const legacyAuthStorageKey = 'nep-hoc-auth-v1';
  let client;
  let notify;
  let revision = 0;
  let refreshTimer;
  let plannerRevision = 0;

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
    return client.storage.from(imageBucket);
  }

  // Supabase returns at most 1000 rows per request.
  async function selectAll(query) {
    const rows = [];
    for (;;) {
      const response = await query().range(rows.length, rows.length + 999);
      const page = result(response);
      rows.push(...page);
      if (!page.length || rows.length >= (response.count ?? 0)) return rows;
    }
  }

  async function refresh(userId, currentRevision, imagesOnly = false) {
    // Falls back to folders without covers until schema.sql has been run again.
    const loadFolders = async () => {
      const query = columns => client.from('sm_folders').select(columns).eq('user_id', userId).order('created_at').order('name');
      const response = await query('id,name,cover_path');
      return response.error?.code === '42703' ? query('id,name') : response;
    };
    const [foldersResponse, subjectsResponse, profileResponse] = await Promise.all([
      loadFolders(),
      client.from('sm_subjects').select('id,name,code,cover_path,folder_id,quiz_set').eq('user_id', userId).order('created_at').order('name'),
      client.from('sm_profiles').select('background_path').eq('user_id', userId).maybeSingle(),
    ]);
    const folders = result(foldersResponse);
    const subjects = result(subjectsResponse);
    const profile = result(profileResponse);
    const paths = [profile?.background_path, ...[...folders, ...subjects].map(entry => entry.cover_path)]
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
    Object.assign(account, {folders, subjects, profile, images, phase: 'ready'});
    scheduleImageRefresh(userId, currentRevision, signedUrlLifetime - 300);
    notify(imagesOnly);
  }

  function scheduleImageRefresh(userId, currentRevision, seconds) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (revision !== currentRevision) return;
      void refresh(userId, currentRevision, true).catch(error => {
        console.warn('Could not refresh the images.', error);
        if (revision === currentRevision) scheduleImageRefresh(userId, currentRevision, 60);
      });
    }, seconds * 1000);
  }

  // Keeps people signed in after the storage key was renamed.
  function migrateAuthSession() {
    try {
      const legacy = localStorage.getItem(legacyAuthStorageKey);
      if (legacy === null) return;
      if (localStorage.getItem(authStorageKey) === null) localStorage.setItem(authStorageKey, legacy);
      localStorage.removeItem(legacyAuthStorageKey);
    } catch (error) {
      console.warn('Could not migrate the previous sign-in session.', error);
    }
  }

  function applySession(session) {
    const user = session?.user ?? null;
    if (account.user?.id === user?.id && account.phase !== 'loading') return;
    const currentRevision = ++revision;
    clearTimeout(refreshTimer);
    Object.assign(account, {user, phase: user ? 'loading' : 'guest', folders: [], subjects: [], profile: null, images: new Map(), planner: [], plannerPhase: 'idle'});
    notify();
    if (!user) return;
    // Run queries after Supabase finishes its auth-state callback.
    setTimeout(() => void refresh(user.id, currentRevision).catch(error => {
      if (revision !== currentRevision) return;
      console.warn('Could not load the account.', error);
      account.phase = 'error';
      notify();
    }), 0);
  }

  async function start(onChange) {
    if (!config) return;
    notify = onChange;
    try {
      await loadSdk();
      migrateAuthSession();
      client = window.supabase.createClient(config.url, config.key, {
        auth: {flowType: 'pkce', storageKey: authStorageKey},
      });
      client.auth.onAuthStateChange((_, session) => applySession(session));
    } catch (error) {
      console.warn('Could not connect to Supabase.', error);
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
      throw new Error('Choose a JPEG, PNG or WebP image under 4 MB.');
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
      console.warn('Could not remove the old image.', error);
    }
  }

  function checkSession(currentRevision) {
    if (currentRevision !== revision) throw new Error('Your sign-in session has changed.');
  }

  async function saveFolder(id, name, form) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const existing = account.folders.find(folder => folder.id === id);
    const previous = existing?.cover_path ?? null;
    const uploaded = await upload(userId, form?.get('image'));
    const coverPath = uploaded || (form?.has('remove-image') ? null : previous);
    try {
      checkSession(currentRevision);
      if (existing) {
        const update = client.from('sm_folders').update({name, cover_path: coverPath}).eq('id', id).eq('user_id', userId);
        const guarded = previous ? update.eq('cover_path', previous) : update.is('cover_path', null);
        result(await guarded.select('id').single());
      } else {
        result(await client.from('sm_folders').insert({id, name, cover_path: coverPath, user_id: userId}));
      }
    } catch (error) {
      await removeImage(uploaded);
      throw error;
    }
    if (previous !== coverPath) await removeImage(previous);
    await refresh(userId, currentRevision);
  }

  // The database moves the folder's subjects out instead of deleting them.
  async function removeFolder(id) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const deleted = result(await client.from('sm_folders').delete()
      .eq('id', id).eq('user_id', userId).select('cover_path').maybeSingle());
    await removeImage(deleted?.cover_path);
    await refresh(userId, currentRevision);
  }

  // Copies folders and subjects that the account does not have yet.
  async function importLibrary(folders, subjects) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const options = {onConflict: 'user_id,id', ignoreDuplicates: true};
    const folderIds = new Set([...account.folders, ...folders].map(folder => folder.id));
    if (folders.length) {
      result(await client.from('sm_folders').upsert(folders.map(({id, name}) => ({id, name, user_id: userId})), options));
    }
    if (subjects.length) {
      result(await client.from('sm_subjects').upsert(subjects.map(({id, name, code, folder_id, quiz_set}) =>
        ({id, name, code, quiz_set, folder_id: folderIds.has(folder_id) ? folder_id : null, user_id: userId})), options));
    }
    await refresh(userId, currentRevision);
  }

  async function saveSubject(id, details, form) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const existing = account.subjects.find(subject => subject.id === id);
    const previous = existing?.cover_path ?? null;
    const uploaded = await upload(userId, form?.get('image'));
    const coverPath = uploaded || (form?.has('remove-image') ? null : previous);
    try {
      checkSession(currentRevision);
      const fields = {...details, cover_path: coverPath};
      if (existing) {
        const update = client.from('sm_subjects').update(fields).eq('id', id).eq('user_id', userId);
        const guarded = previous ? update.eq('cover_path', previous) : update.is('cover_path', null);
        result(await guarded.select('id').single());
      } else {
        result(await client.from('sm_subjects').insert({...fields, id, user_id: userId}));
      }
    } catch (error) {
      await removeImage(uploaded);
      if (error.code === '23503') throw new Error('This folder no longer exists. Refresh the page and choose another folder.');
      throw error;
    }
    if (previous !== coverPath) await removeImage(previous);
    await refresh(userId, currentRevision);
  }

  async function removeSubject(id) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const deleted = result(await client.from('sm_subjects').delete()
      .eq('id', id).eq('user_id', userId).select('cover_path').maybeSingle());
    await removeImage(deleted?.cover_path);
    await refresh(userId, currentRevision);
  }

  async function saveBackground(form) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    const previous = account.profile?.background_path ?? null;
    const uploaded = await upload(userId, form.get('image'));
    if (!uploaded && !form.has('remove-image')) throw new Error('Choose a new image or select the default cover.');
    try {
      checkSession(currentRevision);
      if (account.profile) {
        const update = client.from('sm_profiles').update({background_path: uploaded}).eq('user_id', userId);
        const guarded = previous ? update.eq('background_path', previous) : update.is('background_path', null);
        result(await guarded.select('user_id').single());
      } else {
        result(await client.from('sm_profiles').insert({user_id: userId, background_path: uploaded}));
      }
    } catch (error) {
      await removeImage(uploaded);
      throw error;
    }
    await removeImage(previous);
    await refresh(userId, currentRevision);
  }

  function plannerChanged() {
    window.dispatchEvent(new Event('sm-planner'));
  }

  async function refreshPlanner() {
    if (account.phase !== 'ready' || !account.user) return;
    const userId = account.user.id;
    const accountRevision = revision;
    const load = ++plannerRevision;
    try {
      const rows = await selectAll(() => client.from('sm_planner_entries').select(
        'id,subject_id,kind,title,note,planned_at,due_at,url,week,done', {count: 'exact'})
        .eq('user_id', userId).order('created_at').order('id'));
      if (revision !== accountRevision || plannerRevision !== load) return;
      const updated = rows.map(row => parsePlannerEntry({...row, subjectId: row.subject_id,
        plannedAt: row.planned_at, dueAt: row.due_at})).filter(Boolean);
      const changed = account.plannerPhase !== 'ready' || JSON.stringify(updated) !== JSON.stringify(account.planner);
      Object.assign(account, {planner: updated, plannerPhase: 'ready'});
      if (changed) plannerChanged();
    } catch {
      if (revision !== accountRevision || plannerRevision !== load) return;
      account.plannerPhase = 'error';
      plannerChanged();
    }
  }

  async function writePlanner(entries, importing) {
    if (!account.user || account.phase !== 'ready') throw new Error('Your account is still loading.');
    const userId = account.user.id;
    const currentRevision = revision;
    const rows = entries.map(entry => ({id: entry.id, user_id: userId, subject_id: entry.subjectId,
      kind: entry.kind, title: entry.title, note: entry.note, planned_at: entry.plannedAt,
      due_at: entry.dueAt, url: entry.url, week: entry.week, done: entry.done}));
    result(await client.from('sm_planner_entries').upsert(rows,
      {onConflict: 'user_id,id', ignoreDuplicates: importing}));
    if (currentRevision === revision) await refreshPlanner();
  }

  async function setPlannerDone(id, done) {
    if (account.phase !== 'ready' || !account.user) throw new Error('Your account is still loading.');
    const currentRevision = revision;
    result(await client.from('sm_planner_entries').update({done})
      .eq('user_id', account.user.id).eq('id', id).in('kind', ['daily', 'task']).select('id').single());
    if (currentRevision === revision) await refreshPlanner();
  }

  async function deletePlanner(id) {
    if (!account.user || account.phase !== 'ready') throw new Error('Your account is still loading.');
    const currentRevision = revision;
    result(await client.from('sm_planner_entries').delete().eq('id', id).eq('user_id', account.user.id));
    if (currentRevision === revision) await refreshPlanner();
  }

  async function loadStudyItems() {
    const {id: userId} = account.user;
    const rows = await selectAll(() => client.from('sm_study_items').select('kind,id,data', {count: 'exact'})
      .eq('user_id', userId).order('created_at').order('kind').order('id'));
    return new Map(rows.map(row => [row.kind + '/' + row.id, row.data]));
  }

  async function pushStudyItems(changed, removed) {
    const {id: userId} = account.user;
    const currentRevision = revision;
    for (let i = 0; i < changed.length; i += 500) {
      checkSession(currentRevision);
      result(await client.from('sm_study_items').upsert(changed.slice(i, i + 500).map(([key, data]) => {
        const [kind, id] = key.split('/');
        return {user_id: userId, kind, id, data};
      }), {onConflict: 'user_id,kind,id'}));
    }
    for (const kind of ['grade', 'checklist', 'note', 'target']) {
      const ids = removed.filter(key => key.startsWith(kind + '/')).map(key => key.slice(kind.length + 1));
      for (let i = 0; i < ids.length; i += 100) {
        checkSession(currentRevision);
        result(await client.from('sm_study_items').delete()
          .eq('user_id', userId).eq('kind', kind).in('id', ids.slice(i, i + 100)));
      }
    }
  }

  async function savePushSubscription(subscription) {
    if (!account.user || account.phase !== 'ready') throw new Error('Sign in to enable notifications.');
    const {endpoint, keys} = subscription.toJSON();
    result(await client.from('sm_push_subscriptions').upsert({user_id: account.user.id, endpoint,
      p256dh: keys.p256dh, auth: keys.auth}, {onConflict: 'user_id,endpoint'}));
  }

  async function removePushSubscription(endpoint) {
    if (!account.user) throw new Error('Sign in to manage notifications.');
    result(await client.from('sm_push_subscriptions').delete().eq('user_id', account.user.id).eq('endpoint', endpoint));
  }

  return Object.assign(account, {start, signIn, signOut, saveFolder, removeFolder, importLibrary, saveSubject, removeSubject, saveBackground,
    refreshPlanner, writePlanner, setPlannerDone, loadStudyItems, pushStudyItems, deletePlanner, savePushSubscription, removePushSubscription});
})();
