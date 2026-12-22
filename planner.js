'use strict';

const plannerEntries = () => smAccount.user ? smAccount.planner : studyData.planner;
const byDeadline = (a, b) => (a.dueAt || a.plannedAt || '').localeCompare(b.dueAt || b.plannedAt || '');
const plannerClock = value => value ? plannerTimeFormat.format(new Date(value)) : '';
const plannerEntryDay = value => value ? plannerDay(new Date(value)) : '';
let calendarMonth = plannerDay().slice(0, 7);
let selectedCalendarDay = plannerDay();
let editingPlannerId = '';

function taskCard(entry, showSubject = false) {
  const subject = allSubjects().find(item => item.id === entry.subjectId);
  const status = entry.done ? 'Done' : new Date(entry.dueAt) < new Date() ? 'Overdue' :
    plannerEntryDay(entry.dueAt) === plannerDay() ? 'Today' : '';
  return `<article class="task-card ${entry.done ? 'task-done' : ''}">
    <label class="task-check"><input type="checkbox" data-finish-task="${escapeHtml(entry.id)}" ${entry.done ? 'checked' : ''}
      aria-label="Mark complete: ${escapeHtml(entry.title)}"></label>
    <div class="task-copy"><strong>${escapeHtml(entry.title)}</strong>
    ${showSubject && subject ? `<a class="task-subject" href="#subject/${escapeHtml(subject.id)}">${escapeHtml(subject.name)}</a>` : ''}
    ${entry.plannedAt ? `<small>Work · ${plannerClock(entry.plannedAt)}</small>` : ''}
    <small>${status ? `<span class="status-pill ${status.toLowerCase()}">${status}</span>` : 'Due · '}${plannerClock(entry.dueAt)}</small>
    ${entry.note ? `<p class="note-copy">${escapeHtml(entry.note)}</p>` : ''}
    </div>${entry.done ? iconButton('delete', 'Delete ' + entry.title, 'data-remove-entry', entry.id)
      : iconButton('edit', 'Edit ' + entry.title, 'data-edit-task', entry.id)}</article>`;
}

function taskList(entries, empty = 'No tasks yet.', showSubject = true) {
  const cards = rows => rows.sort(byDeadline).map(entry => taskCard(entry, showSubject)).join('');
  const open = entries.filter(entry => !entry.done);
  const done = entries.filter(entry => entry.done);
  return (open.length ? cards(open) : `<p class="muted">${escapeHtml(empty)}</p>`) +
    (done.length ? `<details class="completed-tasks" data-panel="completed"><summary>Completed (${done.length})</summary>
      ${cards(done)}</details>` : '');
}

// A date and a time side by side in one box, read back together by readDateTime().
function dateTimeField(label, name, value, required) {
  const [date = '', time = ''] = (value || '').split('T');
  const need = required ? ' required' : '';
  return `<div class="datetime" role="group" aria-label="${label}"><span class="datetime-label" aria-hidden="true">${label}</span>
    <span class="datetime-field"><input type="date" name="${name}-date" value="${date}" aria-label="${label} date"${need}>
    <span class="datetime-divider" aria-hidden="true"></span>
    <input type="time" name="${name}-time" value="${time}" aria-label="${label} time"${need}></span></div>`;
}

function readDateTime(data, name) {
  const date = data.get(name + '-date');
  return date ? date + 'T' + (data.get(name + '-time') || '00:00') : '';
}

function taskForm(subjectId) {
  const entry = plannerEntries().find(item => item.id === editingPlannerId && item.subjectId === subjectId && item.kind === 'task');
  return `<details class="planner-form" data-panel="task" ${entry ? 'open' : ''}>${entry ? panelSummary('Edit task', 'edit') : panelSummary('New task')}
    <form id="planner-task" class="stack" data-subject="${escapeHtml(subjectId)}" data-entry="${escapeHtml(entry?.id || '')}">
      <label>Task name<input name="title" maxlength="160" required value="${escapeHtml(entry?.title || '')}"></label>
      <div class="fields">${dateTimeField('Planned time', 'planned', plannerIsoToInput(entry?.plannedAt), false)}
      ${dateTimeField('Deadline', 'due', plannerIsoToInput(entry?.dueAt), true)}</div>
      <small class="muted field-hint">Times are in Vietnam time (GMT+7)</small>
      <label>Notes<textarea name="detail" rows="3" maxlength="4000">${escapeHtml(entry?.note || '')}</textarea></label>
      <div class="actions"><button>${entry ? 'Save changes' : 'Create task'}</button>
      ${entry ? '<button type="button" class="secondary" data-planner-action="cancel-task">Cancel</button>' +
        '<button type="button" class="danger" data-remove-entry="' + escapeHtml(entry.id) + '">Delete task</button>' : ''}</div>
    </form></details>`;
}

function roadmapPanel(subject, roadmap) {
  return `<section class="panel stack section"><h2>Roadmap</h2>
    ${roadmap.length ? `<ol class="roadmap-list">${roadmap.map(entry => `<li>
        <div>${entry.week ? `<small class="tag">Week ${entry.week}</small>` : ''}<strong>${escapeHtml(entry.title)}</strong>
        ${entry.note ? `<p class="note-copy muted">${escapeHtml(entry.note)}</p>` : ''}</div>
        ${iconButton('delete', 'Delete ' + entry.title, 'data-remove-entry', entry.id)}
      </li>`).join('')}</ol>` : '<p class="muted">No roadmap yet for this subject.</p>'}
    <details class="planner-form" data-panel="roadmap">${panelSummary('Import JSON or CSV', 'upload')}
    <form id="roadmap-import" class="stack" data-subject="${escapeHtml(subject.id)}">
      <label>Roadmap file<input name="roadmap" type="file" accept=".json,.csv" required></label>
      <p class="muted">Fields: title, week, note. Only title is required.</p>
      <div class="actions"><button>Import roadmap</button><button type="button" class="secondary" data-planner-action="roadmap-template">Download sample</button></div>
    </form></details></section>`;
}

function resourcesPanel(subject, resources) {
  return `<section class="panel stack" id="subject-materials"><h2>Resources</h2>
    ${resources.length ? `<div>${resources.map(entry => `<div class="line row">
      <a class="text-link" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.title)}${uiIcon('external')}</a>
      ${iconButton('delete', 'Delete ' + entry.title, 'data-remove-entry', entry.id)}</div>`).join('')}</div>` :
      '<p class="muted">No slide or video links yet.</p>'}
    <details class="planner-form" data-panel="resource">${panelSummary('Add link')}
      <form id="planner-resource" data-subject="${escapeHtml(subject.id)}" class="stack">
        <label>Resource title<input name="title" maxlength="160" required></label>
        <label>URL<input name="url" type="url" maxlength="2048" required></label><button>Add resource</button></form>
    </details></section>`;
}

function quizzesPanel(subject) {
  const groups = Object.entries(quizGroups).map(([id, label]) =>
    ({label, list: quizzesForSubject(subject).filter(quiz => quiz.group === id)})).filter(group => group.list.length);
  return `<section class="panel stack"><h2>Quizzes</h2>
    ${groups.map(group => `<div><h3>${group.label}</h3>${group.list.map(quiz =>
      `<div class="line row"><span>${escapeHtml(quiz.title)}</span>${quizLink(quiz)}</div>`).join('')}</div>`).join('')}
    <div id="local-quiz-list"></div>
    <label>Add an HTML quiz<input name="local-quiz" type="file" accept=".html,.htm,text/html"></label>
    <p class="muted">Quizzes you add are stored in this browser.</p></section>`;
}

// The roadmap spans the page; below it, two independent columns so a short card never leaves a gap.
function subjectPlanner(subject, {notes, checklist}) {
  const entries = plannerEntries().filter(entry => entry.subjectId === subject.id);
  const roadmap = entries.filter(row => row.kind === 'roadmap').sort((a, b) => (a.week ?? 100) - (b.week ?? 100));
  return `${roadmapPanel(subject, roadmap)}
    <div class="split section"><div class="stack">
      <section class="panel stack" id="subject-tasks"><h2>Tasks</h2>
      ${taskForm(subject.id)}${taskList(entries.filter(row => row.kind === 'task'), 'No open tasks.', false)}</section>
      ${notes}</div>
    <div class="stack">${resourcesPanel(subject, entries.filter(row => row.kind === 'resource'))}
      ${quizzesPanel(subject)}${checklist}</div></div>`;
}

function plannerNotices() {
  return smAccount.user && smAccount.plannerPhase === 'error'
    ? '<p class="panel" role="status">Could not load the schedule. Refresh after reconnecting or updating the Supabase schema.</p>' : '';
}

const unfiledMaterialGroup = '_unfiled';
let selectedMaterialFolder;

function materialSubjectFields(folderId) {
  const unfiled = folderId === unfiledMaterialGroup;
  const subjects = subjectsInFolder(unfiled ? null : folderId);
  const options = subjects.map(subject => `<option value="${escapeHtml(subject.id)}" ${lastSubjectId === subject.id ? 'selected' : ''}>
    ${escapeHtml(subject.name)}</option>`).join('');
  return `<label>Subject<select name="subject" required ${options ? '' : 'disabled'}>
      ${options || '<option value="">No subjects yet</option>'}</select></label>
    <div class="actions material-actions">
      ${options ? '<button>Open resources</button>' : ''}
      ${unfiled ? '' : `<a class="button secondary" href="#new-subject/${escapeHtml(folderId)}">${uiIcon('plus')}New subject</a>`}
    </div>`;
}

function materialOverview() {
  const phase = libraryPhase();
  const folders = allFolders().map(folder => ({id: folder.id, name: folder.name}));
  if (subjectsInFolder(null).length) folders.push({id: unfiledMaterialGroup, name: 'Unfiled'});
  const folder = folders.find(item => item.id === selectedMaterialFolder) || folders[0];
  const options = folders.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === folder?.id ? 'selected' : ''}>
    ${escapeHtml(item.name)}</option>`).join('');
  return `<section class="panel stack section material-overview"><div class="section-heading">
    <h2>Resources by semester</h2>${phase === 'ready' ? '<a href="#new-folder">' + uiIcon('plus') + 'New folder</a>' : ''}</div>
    ${phase === 'loading' ? '<p role="status">Loading folders…</p>' :
      phase === 'error' ? '<p role="status">Could not load folders.</p>' :
      folder ? `<form id="material-open" class="material-form">
        <label>Semester folder<select name="folder">${options}</select></label>
        <div class="material-subject-fields">${materialSubjectFields(folder.id)}</div></form>` :
      '<p class="muted">Create a semester folder to add subjects.</p>'}</section>`;
}

const dailyDateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: plannerZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
});

function dailyChecklist(day) {
  const items = plannerEntries().filter(entry => entry.kind === 'daily' && plannerEntryDay(entry.plannedAt) === day);
  const date = dailyDateFormat.format(new Date(day + 'T12:00:00+07:00'));
  return `<section class="panel stack daily-panel">
    <div class="section-heading"><h2>Today’s tasks</h2><time datetime="${day}">${date}</time></div>
    <form id="planner-daily" class="daily-form">
      <input name="title" aria-label="Tasks" placeholder="Add a task…" maxlength="160" required>
      <button>Add</button>
    </form>
    ${items.length ? `<ul class="daily-list">${items.map(entry => `<li>
      <label><input type="checkbox" data-daily-check="${escapeHtml(entry.id)}" ${entry.done ? 'checked' : ''}>
        <span>${escapeHtml(entry.title)}</span></label>
      ${iconButton('delete', 'Delete ' + entry.title, 'data-remove-entry', entry.id)}
    </li>`).join('')}</ul>` : '<p class="muted">No tasks for today.</p>'}
  </section>`;
}

function deadlineOverview() {
  const now = new Date().toISOString();
  const today = plannerDay();
  const lastDay = plannerShiftDay(today, 7);
  const groups = {Overdue: [], Today: [], 'Next 7 days': []};
  for (const entry of plannerEntries()) {
    if (entry.kind !== 'task' || entry.done) continue;
    if (entry.dueAt < now) groups.Overdue.push(entry);
    else if (plannerEntryDay(entry.dueAt) === today || plannerEntryDay(entry.plannedAt) === today) groups.Today.push(entry);
    else if (plannerEntryDay(entry.dueAt) <= lastDay) groups['Next 7 days'].push(entry);
  }
  const filled = Object.entries(groups).filter(([, entries]) => entries.length);
  const loading = smAccount.phase === 'loading' || (smAccount.user && smAccount.plannerPhase === 'idle');
  const failed = smAccount.phase === 'error' || (smAccount.user && smAccount.plannerPhase === 'error');
  return `<section class="panel stack section"><div class="section-heading"><h2>Deadlines</h2><a href="#organizing">Open calendar${uiIcon('chevron')}</a></div>
    ${filled.length ? `<div class="deadline-groups">${filled.map(([name, entries]) =>
      `<div><h3 class="${name === 'Overdue' ? 'task-overdue' : ''}">${name} (${entries.length})</h3>${taskList(entries)}</div>`).join('')}</div>` :
      `<p class="muted">${loading ? 'Loading deadlines…' : failed ? 'Deadlines could not be loaded.' : 'No deadlines in the next 7 days.'}</p>`}
  </section>`;
}

function overviewDashboard() {
  const heading = studyData.coverHeading ?? DEFAULT_COVER_HEADING;
  return `<section class="hero editorial-hero">
    ${heading ? '<div class="hero-bottom"><h1>' + escapeHtml(heading) + '</h1></div>' : ''}
  </section>${plannerNotices()}${deadlineOverview()}
  <div class="dashboard-grid section">
    ${dailyChecklist(plannerDay())}
    ${timerPanel()}
  </div>${materialOverview()}`;
}

function plannerEventsByDay(entries) {
  const byDay = new Map();
  for (const entry of entries) {
    const moments = entry.kind === 'task' ? [[entry.plannedAt, 'Work'], [entry.dueAt, 'Due']] :
      entry.kind === 'event' ? [[entry.plannedAt, 'Event']] : [];
    for (const [iso, label] of moments) {
      if (!iso) continue;
      const day = plannerEntryDay(iso);
      const items = byDay.get(day) || [];
      items.push({entry, label, iso});
      byDay.set(day, items);
    }
  }
  for (const items of byDay.values()) items.sort((a, b) => a.iso.localeCompare(b.iso));
  return byDay;
}

function organizingPage() {
  const entries = plannerEntries();
  const byDay = plannerEventsByDay(entries);
  const today = plannerDay();
  const weekStart = plannerWeekStart(today);
  const weekEnd = plannerShiftDay(weekStart, 6);
  const monthStart = calendarMonth + '-01';
  const first = plannerWeekStart(monthStart);
  const monthTitle = new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'})
    .format(new Date(monthStart + 'T12:00:00Z'));
  const now = new Date().toISOString();
  const weekly = entries.filter(entry => entry.kind === 'task' && ((!entry.done && entry.dueAt < now) ||
    [entry.plannedAt, entry.dueAt]
      .some(value => value && plannerEntryDay(value) >= weekStart && plannerEntryDay(value) <= weekEnd)));
  const rows = Array.from({length: 42}, (_, i) => {
    const day = plannerShiftDay(first, i);
    const items = byDay.get(day) || [];
    const style = [day.startsWith(calendarMonth) ? '' : 'outside', day >= weekStart && day <= weekEnd ? 'this-week' : '',
      day === today ? 'today' : ''].join(' ');
    return `<button type="button" class="calendar-day ${style}" data-calendar-day="${day}"
      aria-label="${day}, ${items.length} items" aria-pressed="${day === selectedCalendarDay}"><span>${Number(day.slice(-2))}</span>
      ${items.slice(0, 2).map(item => `<small class="calendar-item ${item.entry.done ? 'done' : item.label === 'Due' && item.iso < now ? 'overdue' : ''}">${escapeHtml(item.label + ' · ' + item.entry.title)}</small>`).join('')}
      ${items.length > 2 ? `<small>${items.length - 2} more</small>` : ''}</button>`;
  }).join('');
  const selected = byDay.get(selectedCalendarDay) || [];
  return intro('Calendar', 'Track planned work, deadlines and events.') + plannerNotices() + `
    <section class="panel stack calendar-panel"><div class="section-heading"><h2>${escapeHtml(monthTitle)}</h2>
    <div class="actions"><button type="button" class="plain-button" data-month="-1" aria-label="Previous month">${uiIcon('back')}</button>
      <button type="button" class="secondary" data-month="0">Today</button>
      <button type="button" class="plain-button" data-month="1" aria-label="Next month">${uiIcon('chevron')}</button></div></div>
      <div class="calendar-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => `<strong class="calendar-weekday">${day}</strong>`).join('')}${rows}</div>
    </section>
    <div class="split section"><section class="panel stack"><h2>This week’s tasks</h2>${taskList(weekly, 'No tasks scheduled this week.')}</section>
    <section class="panel stack day-panel"><h2>${dailyDateFormat.format(new Date(selectedCalendarDay + 'T12:00:00+07:00'))}</h2>
    ${selected.length ? selected.map(item => `<div class="line row"><span><strong>${escapeHtml(item.entry.title)}</strong>
    <small class="block muted">${item.entry.done ? 'Completed · ' : ''}${item.label} · ${plannerClock(item.iso)}</small>${item.entry.kind === 'event' && item.entry.note ? '<small class="block note-copy">' + escapeHtml(item.entry.note) + '</small>' : ''}</span>
    ${item.entry.kind === 'event'
      ? iconButton('delete', 'Delete ' + item.entry.title, 'data-remove-entry', item.entry.id)
      : `<a class="text-link" href="#subject/${escapeHtml(item.entry.subjectId)}">Open subject${uiIcon('chevron')}</a>`}</div>`).join('') : '<p class="muted">Nothing scheduled.</p>'}
    <details class="planner-form" data-panel="event">${panelSummary('New Event')}<form id="planner-event" class="stack">
    <label>Event name<input name="title" maxlength="160" required></label>
    ${dateTimeField('Time', 'planned', selectedCalendarDay + 'T09:00', true)}
    <small class="muted field-hint">Times are in Vietnam time (GMT+7)</small><label>Notes<textarea name="detail" rows="2" maxlength="4000"></textarea></label><button>Create event</button>
    </form></details><div><a class="text-link" href="#subjects">Create a task in a subject${uiIcon('chevron')}</a></div></section></div>`;
}

function ambitionGoals() {
  const goals = plannerEntries().filter(entry => entry.kind === 'goal');
  return `<section class="panel stack section"><h2>Long-term goals</h2>
    ${goals.map(entry => `<article class="line row"><div><strong>${escapeHtml(entry.title)}</strong>
    ${entry.note ? `<p class="note-copy">${escapeHtml(entry.note)}</p>` : ''}</div>
    ${iconButton('delete', 'Delete ' + entry.title, 'data-remove-entry', entry.id)}</article>`).join('')}
    <details class="planner-form" data-panel="goal">${panelSummary('Add goal')}
    <form id="planner-goal" class="stack"><label>Goal name<input name="title" maxlength="160" required></label>
    <label>Notes<textarea rows="3" name="detail" maxlength="4000"></textarea></label><button>Save goal</button></form></details>
    </section>`;
}

async function savePlannerEntries(entries, {importing = false} = {}) {
  if (smAccount.user) return smAccount.writePlanner(entries, importing);
  if (!updateStudyData(data => {
    const ids = new Set(entries.map(entry => entry.id));
    data.planner = [...data.planner.filter(entry => !ids.has(entry.id)), ...entries];
  })) throw new Error('Your browser could not save the changes. They are available only in this session.');
}

async function removePlannerEntry(id) {
  if (smAccount.user) return smAccount.deletePlanner(id);
  if (!updateStudyData(data => { data.planner = data.planner.filter(entry => entry.id !== id); })) {
    throw new Error('Your browser could not save the changes.');
  }
}

// Clears a finished form so that rerender() does not bring its text back.
function closePlannerForm(form) {
  form.reset();
  const panel = form.closest('details');
  if (panel) panel.open = false;
}

function handlePlannerForm(form, data, button) {
  const kinds = {'planner-task': 'task', 'planner-event': 'event', 'planner-resource': 'resource', 'planner-goal': 'goal', 'planner-daily': 'daily'};
  if (form.id === 'material-open') {
    const folder = data.get('folder');
    const subjects = subjectsInFolder(folder === unfiledMaterialGroup ? null : folder);
    const subject = subjects.find(item => item.id === data.get('subject'));
    if (subject) location.hash = '#subject/' + subject.id + '/materials';
    return true;
  }
  if (!kinds[form.id] && form.id !== 'roadmap-import') return false;
  void performAction(button, async () => {
    const subjectId = form.dataset.subject;
    let entries;
    if (form.id === 'roadmap-import') {
      const file = data.get('roadmap');
      if (!file?.size || file.size > 1_000_000) throw new Error('Choose a JSON or CSV file under 1 MB.');
      const parsed = parseRoadmapFile(await file.text(), file.name, subjectId);
      const signature = item => JSON.stringify([item.title, item.week, item.note]);
      const existing = new Set(plannerEntries().filter(item => item.kind === 'roadmap' && item.subjectId === subjectId).map(signature));
      entries = parsed.filter(item => {
        const key = signature(item);
        if (existing.has(key)) return false;
        existing.add(key);
        return true;
      });
    } else {
      const editingId = form.dataset.entry;
      if (editingId && !plannerEntries().some(item => item.id === editingId)) throw new Error('This task has already been deleted.');
      const entry = parsePlannerEntry({id: editingId || crypto.randomUUID(), done: plannerEntries().find(item => item.id === editingId)?.done, kind: kinds[form.id], subjectId,
        title: data.get('title'), note: data.get('detail'), url: data.get('url'),
        dueAt: plannerInputToIso(readDateTime(data, 'due')),
        plannedAt: form.id === 'planner-daily' ? plannerInputToIso(plannerDay() + 'T00:00') : plannerInputToIso(readDateTime(data, 'planned'))});
      if (!entry) throw new Error('Check the title, link or planned time. Planned work must be before the deadline.');
      entries = [entry];
    }
    if (entries.length) await savePlannerEntries(entries);
    editingPlannerId = '';
    if (form.isConnected) {
      closePlannerForm(form);
      rerender();
      if (form.id === 'planner-daily') appRoot.querySelector('#planner-daily input')?.focus();
    }
  });
  return true;
}

function handlePlannerClick(button) {
  const {calendarDay, month, editTask, removeEntry, plannerAction} = button.dataset;
  if (calendarDay || month !== undefined) {
    if (calendarDay) selectedCalendarDay = calendarDay;
    else if (month === '0') selectedCalendarDay = plannerDay();
    else {
      const date = new Date(calendarMonth + '-01T12:00:00Z');
      date.setUTCMonth(date.getUTCMonth() + Number(month));
      selectedCalendarDay = date.toISOString().slice(0, 10);
    }
    const previousMonth = calendarMonth;
    calendarMonth = selectedCalendarDay.slice(0, 7);
    rerender();
    animateCalendarChange(previousMonth === calendarMonth ? 0 : calendarMonth > previousMonth ? 1 : -1);
    return true;
  }
  if (editTask || plannerAction === 'cancel-task') {
    editingPlannerId = editTask || '';
    const item = plannerEntries().find(entry => entry.id === editTask);
    if (item && activeSubject?.id !== item.subjectId) location.hash = '#subject/' + item.subjectId;
    else {
      render();
      appRoot.querySelector('#planner-task input')?.focus();
    }
    return true;
  }
  if (removeEntry) {
    if (confirm('Delete this item?')) void performAction(button, async () => {
      await removePlannerEntry(removeEntry);
      if (removeEntry === editingPlannerId) {
        editingPlannerId = '';
        const form = appRoot.querySelector('#planner-task');
        if (form) closePlannerForm(form);
      }
      if (button.isConnected) rerender();
    });
    return true;
  }
  if (plannerAction === 'roadmap-template') {
    const file = new Blob([JSON.stringify([{week: 1, title: 'Review chapter 1', note: 'Read the slides and take the quiz'}], null, 2)],
      {type: 'application/json'});
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(file);
    anchor.download = 'roadmap-sample.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    return true;
  }
  return false;
}

function handlePlannerChange(control) {
  if (control.form?.id === 'material-open' && control.name === 'folder') {
    selectedMaterialFolder = control.value;
    control.form.querySelector('.material-subject-fields').innerHTML = materialSubjectFields(control.value);
    return true;
  }
  const id = control.dataset.dailyCheck || control.dataset.finishTask;
  if (id) {
    const done = control.checked;
    const card = control.closest('.task-card');
    // Lets the tick and fade play before the task moves to Completed.
    if (control.dataset.finishTask && done && card) card.classList.add('completing');
    void performAction(control, async () => {
      try {
        if (smAccount.user) await smAccount.setPlannerDone(id, done);
        else if (!updateStudyData(data => {
          const entry = data.planner.find(item => item.id === id);
          if (entry) entry.done = done;
        })) throw new Error('Your browser could not save the changes.');
      } catch (error) {
        control.checked = !done;
        card?.classList.remove('completing');
        throw error;
      }
      if (!control.dataset.finishTask) return;
      if (done) {
        const title = card?.querySelector('strong')?.textContent ?? 'Task';
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await new Promise(resolve => setTimeout(resolve, 420));
        showToast('Completed: ' + title, 'Undo', () => undoFinishTask(id));
      }
      if (control.isConnected) rerender();
    });
    return true;
  }
  if (control.name === 'local-quiz' && control.files[0]) {
    void performAction(control, () => addLocalQuiz(control));
    return true;
  }
  return false;
}

document.addEventListener('visibilitychange', () => {
  const date = appRoot.querySelector('.daily-panel time');
  if (!document.hidden && date && date.dateTime !== plannerDay()) rerender();
});

async function undoFinishTask(id) {
  try {
    if (smAccount.user) await smAccount.setPlannerDone(id, false);
    else if (!updateStudyData(data => {
      const entry = data.planner.find(item => item.id === id);
      if (entry) entry.done = false;
    })) throw new Error('Your browser could not save the changes.');
    showToast('Task moved back to your list.');
    rerender();
  } catch (error) {
    showToast(error.message || 'Could not undo. Try again.');
  }
}

// Plays only after a click on the calendar, so other redraws stay still.
function animateCalendarChange(direction) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const easing = 'cubic-bezier(.3, .7, .2, 1)';
  const cell = appRoot.querySelector('button.calendar-day[aria-pressed="true"]');
  cell?.classList.add('just-selected');
  if (direction) {
    appRoot.querySelector('.calendar-grid')?.animate(
      {opacity: [0, 1], transform: [`translateX(${direction * 18}px)`, 'none']}, {duration: 260, easing});
  }
  const panel = appRoot.querySelector('.day-panel');
  if (panel) [...panel.children].forEach((child, index) => child.animate(
    {opacity: [0, 1], transform: ['translateY(6px)', 'none']},
    {duration: 240, delay: Math.min(index, 4) * 35, easing, fill: 'backwards'}));
}
