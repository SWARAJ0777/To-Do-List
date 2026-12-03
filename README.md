# Flow — Tasks & Focus

A focused, offline-first task manager built with plain HTML, CSS and JavaScript.
No frameworks, no build step, no network calls — open `index.html` and everything
runs locally in the browser.

## Highlights

- **Task management** — create, edit, duplicate, complete, reopen and delete tasks.
- **Rich details** — notes, priorities, due dates, reminders, categories, tags,
  important/starred state and unlimited subtasks with per-task progress.
- **Recurring tasks** — daily, weekly and monthly series. Completing a recurring
  task schedules the next occurrence automatically.
- **Views** — Dashboard, My Day, Upcoming, All tasks, Important, Completed and
  Overdue, with live counts in the sidebar.
- **Find anything** — instant search across titles, notes, categories, tags and
  subtasks, plus filters for status, priority, due window, category and tag.
- **Sorting** — smart order, due date, priority, newest, alphabetical and manual
  drag-and-drop ordering (with keyboard support).
- **Bulk actions** — select all or individual tasks, then complete, reopen or
  delete them together.
- **Dashboard** — computed completion rate, pending/completed/overdue totals,
  streak, seven-day activity chart, priority balance, today's focus, upcoming
  deadlines, project progress and recently completed tasks.
- **Light, dark and system themes** — applied before first paint to avoid flashes.
- **Data tools** — JSON export, non-destructive import/merge, and a full reset
  with confirmation and undo.
- **Resilient storage** — versioned schema, validation, migrations from v1/v2,
  quota-aware error banner, and recovery copies of unreadable data.
- **Accessible by design** — labelled controls, keyboard navigation, focus
  management, focus trapping in dialogs, skip link, 24px+ targets and reduced
  motion support.
- **Responsive** — desktop sidebar layout, tablet two-column dashboard and a
  mobile drawer that leaves the off-screen navigation out of the tab order.

## Run it

```text
Open index.html in a modern browser.
```

The app works directly from `file://`. For the most predictable browser
behaviour (and notifications permission), you can also serve the folder:

```powershell
# From the project folder, with any static server, e.g.:
npx serve .
```

There is no compilation, bundling or dependency installation.

## Project structure

```text
index.html       App shell, icon sprite, dashboard/task views, dialogs
style.css        Design tokens, themes, layout, components, responsive rules
js/utils.js      Dates, formatting, storage helpers, safe DOM/hyperscript helpers
js/store.js      Schema, migrations, persistence, selectors and all mutations
js/charts.js     Dependency-free donut and seven-day trend chart renderers
js/app.js        Routing, rendering, dialogs, forms, keyboard and reminders
```

`js/app.js` only reads and renders state from `Flow.Store`; all task mutations go
through the store so persistence and validation stay in one place.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `N` | New task |
| `/` | Focus search |
| `?` | Keyboard shortcuts |
| `T` | Cycle system → light → dark theme |
| `1`–`7` | Switch views |
| `↑` / `↓` | Move between task titles |
| `Shift` + `↑` / `↓` | Reorder in manual sort |
| `Space` | Complete/reopen the focused task |
| `E` | Edit the focused task |
| `S` | Star/unstar the focused task |
| `X` | Select/deselect the focused task |
| `Delete` | Delete the focused task (with confirmation) |
| `Esc` | Close dialog / clear search / clear selection |

## Data and storage

Everything is stored in `localStorage` on this device:

| Key | Purpose |
| --- | --- |
| `flow.data.v3` | Current task, category, streak and settings data |
| `flow.data.v2` | Previous schema — read once and migrated automatically |
| `tasks.v1` | Original task list — read once and migrated automatically |
| `flow.data.v3.recover` | Last unreadable payload, preserved for manual recovery |
| `flow.theme` | Theme preference (`system`, `light` or `dark`) |
| `flow.ui.sort` | Last selected sort order |

A task record contains:

```js
{
  id, title, notes, done, priority, due, reminder, repeat, category, tags,
  subtasks: [{ id, title, done }], important, seriesId, remindedAt,
  createdAt, updatedAt, completedAt, order
}
```

Imports are validated and merged by task id; importing never deletes existing
tasks. A reset stores an in-memory snapshot so it can be undone until the page is
closed or the toast expires.

## Security and privacy

- No accounts, analytics, third-party scripts, network requests or secrets.
- All user content is rendered with `textContent` / DOM APIs; the app never
  injects task text as HTML.
- Imported data is normalised and size-limited before use.
- Export files are plain JSON — treat them like any other personal backup.

## Verification performed

- `node --check` on every JavaScript file.
- 78 automated end-to-end checks in headless Chrome (Chrome DevTools Protocol),
  covering add/edit/duplicate/delete, undo, subtasks, recurrence, search across
  titles/notes/subtasks, filters, tag filtering, bulk actions, drag reordering,
  keyboard shortcuts, themes, reminders, import/export, reset, persistence
  across reloads, v1/v2 migrations, corrupt data recovery, responsive layouts at
  1440, 768, 390 and 320 px, and a clean console with no uncaught exceptions or
  errors.
- Real <kbd>Tab</kbd>/<kbd>Shift</kbd>+<kbd>Tab</kbd> focus-trap verification in
  dialogs, plus an accessibility audit for names, labels, duplicate ids,
  landmarks, live regions and target sizes.
- Manual screenshot review of the dashboard, task list, editor, data/shortcuts
  dialogs, dark theme and mobile drawer.

## Known limitations

- Data is local to one browser profile; there is no sync, account or encryption
  at rest. Clearing site data removes tasks — export a backup first.
- Reminders are checked while the page is open. There is no service worker or
  background scheduling, so notifications do not fire when Flow is closed.
- Monthly recurrence uses clamped calendar days (31 Jan → 28/29 Feb → 28 Mar),
  so month-end series can drift after February.
- Native drag-and-drop is not available on touchscreens; keyboard reordering in
  manual sort still works.
- Manual sort orders the visible list first and appends hidden tasks, so changing
  filters can reshuffle the global order.
- Category management is limited to creating categories and clearing all data;
  empty categories can remain in the sidebar.
- Undo is session-only (in memory) and only offered for destructive actions.
- Very large libraries (thousands of tasks) render in one pass and may feel slow
  on low-end devices.
