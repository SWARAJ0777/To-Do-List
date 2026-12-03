/* ==========================================================================
   Flow — data store
   localStorage persistence, versioned schema + migrations, selectors and
   mutations. The UI subscribes to changes and reads derived data from here.
   ========================================================================== */
(function () {
  "use strict";

  var Flow = window.Flow;
  var U = Flow.Utils;

  var VERSION = 3;
  var KEY = "flow.data.v3";
  var V2_KEY = "flow.data.v2";
  var V1_KEY = "tasks.v1";
  var PRIORITIES = ["high", "medium", "low"];
  var REPEATS = ["none", "daily", "weekly", "monthly"];
  var MAX_TASKS = 10000;

  var state = null;
  var listeners = [];
  var lastSavedAt = 0;
  var saveError = null;

  /* ------------------------------------------------------------ normalizing */
  function normalizeTags(raw) {
    if (!Array.isArray(raw)) return [];
    var seen = Object.create(null);
    var out = [];
    raw.forEach(function (value) {
      var tag = U.cleanText(typeof value === "string" ? value : "", 24);
      var key = tag.toLowerCase();
      if (!tag || seen[key] || out.length >= 8) return;
      seen[key] = true;
      out.push(tag);
    });
    return out;
  }

  function normalizeSubtask(raw) {
    if (!raw || typeof raw !== "object") return null;
    var title = U.cleanText(
      typeof raw.title === "string" ? raw.title : raw.text,
      160
    );
    if (!title) return null;
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 100) : U.uid(),
      title: title,
      done: Boolean(raw.done)
    };
  }

  function normalizeTask(raw, index) {
    if (!raw || typeof raw !== "object") return null;
    var title = U.cleanText(
      typeof raw.title === "string" ? raw.title : raw.text,
      200
    );
    if (!title) return null;

    var done = Boolean(raw.done);
    var createdAt = Number(raw.createdAt);
    if (!isFinite(createdAt) || createdAt <= 0) createdAt = Date.now() + (index || 0);
    var completedAt = done ? Number(raw.completedAt) || 0 : 0;
    var updatedAt = Number(raw.updatedAt);
    if (!isFinite(updatedAt) || updatedAt <= 0) updatedAt = createdAt;

    var due = typeof raw.due === "string" && U.isValidDateKey(raw.due) ? raw.due : "";
    var reminder = "";
    if (typeof raw.reminder === "string" && U.isValidDateTime(raw.reminder)) {
      reminder = raw.reminder.slice(0, 16);
    }

    var category = U.cleanText(
      typeof raw.category === "string" ? raw.category : "",
      32
    );

    return {
      id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 100) : U.uid(),
      title: title,
      notes: U.cleanMultiline(typeof raw.notes === "string" ? raw.notes : "", 2000),
      done: done,
      priority: PRIORITIES.indexOf(raw.priority) > -1 ? raw.priority : "medium",
      due: due,
      reminder: reminder,
      repeat: REPEATS.indexOf(raw.repeat) > -1 ? raw.repeat : "none",
      category: category,
      tags: normalizeTags(raw.tags),
      subtasks: Array.isArray(raw.subtasks)
        ? raw.subtasks.map(normalizeSubtask).filter(Boolean).slice(0, 50)
        : [],
      important: Boolean(raw.important),
      seriesId: typeof raw.seriesId === "string" ? raw.seriesId.slice(0, 100) : "",
      remindedAt: Number(raw.remindedAt) || 0,
      createdAt: createdAt,
      updatedAt: updatedAt,
      completedAt: completedAt,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 1e9 + (index || 0)
    };
  }

  function normalizeStreak(raw) {
    var s = raw && typeof raw === "object" ? raw : {};
    return {
      current: Math.max(0, Number(s.current) || 0),
      best: Math.max(0, Number(s.best) || 0),
      last: U.isValidDateKey(s.last) ? s.last : ""
    };
  }

  function normalizeSettings(raw) {
    var s = raw && typeof raw === "object" ? raw : {};
    return { notifications: Boolean(s.notifications) };
  }

  function normalizeCategories(raw) {
    if (!Array.isArray(raw)) return [];
    var seen = Object.create(null);
    var out = [];
    raw.forEach(function (value) {
      var name = U.cleanText(typeof value === "string" ? value : "", 32);
      var key = name.toLowerCase();
      if (!name || seen[key] || out.length >= 100) return;
      seen[key] = true;
      out.push(name);
    });
    return out;
  }

  function dedupeIds(tasks) {
    var seen = Object.create(null);
    tasks.forEach(function (t) {
      if (seen[t.id]) t.id = U.uid();
      seen[t.id] = true;
    });
    return tasks;
  }

  function baseState() {
    return {
      version: VERSION,
      tasks: [],
      categories: [],
      streak: { current: 0, best: 0, last: "" },
      settings: { notifications: false }
    };
  }

  /* ---------------------------------------------------------------- loading */
  function parseStored(key) {
    var raw = U.lsGet(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (err) {
      // Keep the last recovery copy before anything can overwrite broken data.
      U.lsSet(key + ".recover", raw);
      console.warn("Flow: couldn't parse saved data at", key, err);
      return null;
    }
  }

  function loadState() {
    var out = baseState();
    var parsed = parseStored(KEY);

    if (parsed && Array.isArray(parsed.tasks)) {
      out.tasks = dedupeIds(parsed.tasks.map(normalizeTask).filter(Boolean)).slice(0, MAX_TASKS);
      out.categories = normalizeCategories(parsed.categories);
      out.streak = normalizeStreak(parsed.streak);
      out.settings = normalizeSettings(parsed.settings);
      return { data: out, migrated: false };
    }

    var v2 = parseStored(V2_KEY);
    if (v2 && Array.isArray(v2.tasks)) {
      out.tasks = dedupeIds(v2.tasks.map(normalizeTask).filter(Boolean)).slice(0, MAX_TASKS);
      out.categories = normalizeCategories(v2.categories);
      out.streak = normalizeStreak(v2.streak);
      return { data: out, migrated: true };
    }

    var v1 = parseStored(V1_KEY);
    if (Array.isArray(v1)) {
      out.tasks = dedupeIds(v1.map(normalizeTask).filter(Boolean)).slice(0, MAX_TASKS);
      return { data: out, migrated: true };
    }

    return { data: out, migrated: false };
  }

  /* ----------------------------------------------------------------- saving */
  function persist() {
    try {
      window.localStorage.setItem(
        KEY,
        JSON.stringify({
          version: VERSION,
          tasks: state.tasks,
          categories: state.categories,
          streak: state.streak,
          settings: state.settings
        })
      );
      lastSavedAt = Date.now();
      saveError = null;
      return true;
    } catch (err) {
      saveError = err && err.name === "QuotaExceededError"
        ? "Storage is full. Export a backup and remove completed tasks."
        : "Changes couldn't be saved in this browser.";
      console.warn("Flow: save failed", err);
      return false;
    }
  }

  function emit() {
    listeners.slice().forEach(function (fn) {
      try { fn(); } catch (err) { console.error(err); }
    });
  }

  function commit() {
    persist();
    emit();
  }

  /* -------------------------------------------------------------- utilities */
  function today() {
    return U.todayKey();
  }

  function byId(id) {
    for (var i = 0; i < state.tasks.length; i += 1) {
      if (state.tasks[i].id === id) return state.tasks[i];
    }
    return null;
  }

  function nextOrder() {
    var min = Infinity;
    state.tasks.forEach(function (t) {
      if (t.order < min) min = t.order;
    });
    return min === Infinity ? 0 : min - 1;
  }

  function canonicalCategory(name) {
    var clean = U.cleanText(typeof name === "string" ? name : "", 32);
    if (!clean) return "";
    var lower = clean.toLowerCase();
    for (var i = 0; i < state.categories.length; i += 1) {
      if (state.categories[i].toLowerCase() === lower) return state.categories[i];
    }
    for (var j = 0; j < state.tasks.length; j += 1) {
      if (state.tasks[j].category && state.tasks[j].category.toLowerCase() === lower) {
        return state.tasks[j].category;
      }
    }
    return clean;
  }

  function ensureCategory(name) {
    var canonical = canonicalCategory(name);
    if (!canonical) return "";
    if (state.categories.indexOf(canonical) === -1) state.categories.push(canonical);
    return canonical;
  }

  function refreshStreak() {
    var s = state.streak;
    if (!s.current) return false;
    var yesterday = U.addDays(today(), -1);
    if (s.last !== today() && s.last !== yesterday) {
      s.current = 0;
      return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- selectors */
  function categoryList() {
    var map = Object.create(null);
    state.tasks.forEach(function (t) {
      if (t.category) {
        var key = t.category.toLowerCase();
        if (!map[key]) map[key] = { name: t.category, total: 0, done: 0 };
        map[key].total += 1;
        if (t.done) map[key].done += 1;
      }
    });
    state.categories.forEach(function (name) {
      var key = name.toLowerCase();
      if (!map[key]) map[key] = { name: name, total: 0, done: 0 };
    });
    return Object.keys(map)
      .map(function (k) { return map[k]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function tagList() {
    var map = Object.create(null);
    state.tasks.forEach(function (t) {
      t.tags.forEach(function (tag) {
        var key = tag.toLowerCase();
        if (!map[key]) map[key] = { name: tag, count: 0 };
        map[key].count += 1;
      });
    });
    return Object.keys(map)
      .map(function (k) { return map[k]; })
      .sort(function (a, b) {
        return b.count - a.count || a.name.localeCompare(b.name);
      });
  }

  function matchesView(task, view) {
    var key = today();
    switch (view) {
      case "today":
        return (
          (!task.done && task.due && task.due <= key) ||
          (task.done && task.due === key)
        );
      case "upcoming":
        return !task.done && !!task.due && task.due > key;
      case "important":
        return task.important || task.priority === "high";
      case "completed":
        return task.done;
      case "overdue":
        return !task.done && !!task.due && task.due < key;
      default:
        return true;
    }
  }

  function counts() {
    var key = today();
    var c = {
      total: state.tasks.length,
      done: 0,
      pending: 0,
      overdue: 0,
      today: 0,
      upcoming: 0,
      important: 0,
      dueToday: 0,
      doneToday: 0,
      pct: 0,
      streak: state.streak.current,
      best: state.streak.best
    };

    state.tasks.forEach(function (t) {
      if (t.done) {
        c.done += 1;
        if (t.completedAt && U.dateToKey(new Date(t.completedAt)) === key) c.doneToday += 1;
      } else {
        c.pending += 1;
        if (t.due && t.due < key) c.overdue += 1;
        if (t.due && t.due > key) c.upcoming += 1;
      }
      if (t.due === key) c.dueToday += t.done ? 0 : 1;
      if (matchesView(t, "today")) c.today += 1;
      if (t.important || t.priority === "high") c.important += 1;
    });

    c.pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
    return c;
  }

  function weekly() {
    var key = today();
    var days = [];
    var i;
    for (i = 6; i >= 0; i -= 1) {
      var dayKey = U.addDays(key, -i);
      days.push({ key: dayKey, label: U.weekdayShort(dayKey), count: 0, isToday: i === 0 });
    }
    var index = Object.create(null);
    days.forEach(function (d, idx) { index[d.key] = idx; });
    state.tasks.forEach(function (t) {
      if (!t.done || !t.completedAt) return;
      var k = U.dateToKey(new Date(t.completedAt));
      if (index[k] !== undefined) days[index[k]].count += 1;
    });
    return days;
  }

  function categoryStats() {
    return categoryList().filter(function (c) { return c.total > 0; });
  }

  function recentCompleted(limit) {
    return state.tasks
      .filter(function (t) { return t.done; })
      .sort(function (a, b) { return (b.completedAt || 0) - (a.completedAt || 0); })
      .slice(0, limit || 5);
  }

  function priorityCounts() {
    var out = { high: 0, medium: 0, low: 0 };
    state.tasks.forEach(function (t) {
      if (!t.done) out[t.priority] += 1;
    });
    return out;
  }

  /* ---------------------------------------------------------------- querying */
  function compareDue(a, b) {
    if (!a.due && !b.due) return a.order - b.order;
    if (!a.due) return 1;
    if (!b.due) return -1;
    if (a.due !== b.due) return a.due < b.due ? -1 : 1;
    return a.order - b.order;
  }

  function priorityRank(t) {
    return t.priority === "high" ? 0 : t.priority === "medium" ? 1 : 2;
  }

  function doneLast(cmp) {
    return function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return cmp(a, b);
    };
  }

  function comparator(view, sort) {
    var cmp;
    switch (sort) {
      case "due":
        cmp = function (a, b) { return compareDue(a, b) || priorityRank(a) - priorityRank(b); };
        break;
      case "priority":
        cmp = function (a, b) {
          return priorityRank(a) - priorityRank(b) || compareDue(a, b);
        };
        break;
      case "created":
        cmp = function (a, b) { return b.createdAt - a.createdAt; };
        break;
      case "alpha":
        cmp = function (a, b) { return a.title.localeCompare(b.title); };
        break;
      case "manual":
        return function (a, b) { return a.order - b.order || a.createdAt - b.createdAt; };
      default: // smart
        if (view === "completed") {
          return function (a, b) {
            return (b.completedAt || 0) - (a.completedAt || 0) ||
              b.updatedAt - a.updatedAt || a.order - b.order;
          };
        }
        if (view === "upcoming" || view === "overdue") {
          cmp = doneLast(function (a, b) {
            return compareDue(a, b) || priorityRank(a) - priorityRank(b);
          });
          break;
        }
        if (view === "today") {
          cmp = doneLast(function (a, b) {
            return compareDue(a, b) || priorityRank(a) - priorityRank(b) || a.order - b.order;
          });
          break;
        }
        if (view === "important") {
          cmp = doneLast(function (a, b) {
            return priorityRank(a) - priorityRank(b) || compareDue(a, b);
          });
          break;
        }
        return function (a, b) { return a.order - b.order || a.createdAt - b.createdAt; };
    }
    if (view !== "completed" && sort !== "manual") return doneLast(cmp);
    return cmp;
  }

  function searchMatches(task, query) {
    if (!query) return true;
    var hay = (
      task.title + " " + task.notes + " " + task.category + " " +
      task.tags.join(" ") + " " +
      task.subtasks.map(function (s) { return s.title; }).join(" ")
    ).toLowerCase();
    return hay.indexOf(query) !== -1;
  }

  function query(view, filters) {
    filters = filters || {};
    var key = today();
    var weekEnd = U.addDays(key, 6);
    var q = U.cleanText(filters.search || "", 120).toLowerCase();

    var tasks = state.tasks.filter(function (t) {
      if (!matchesView(t, view)) return false;

      if (filters.status === "active" && t.done) return false;
      if (filters.status === "done" && !t.done) return false;
      if (filters.priority && filters.priority !== "all" && t.priority !== filters.priority) return false;
      if (filters.category && t.category.toLowerCase() !== filters.category.toLowerCase()) return false;
      if (filters.tag) {
        var wanted = filters.tag.toLowerCase();
        if (!t.tags.some(function (tag) { return tag.toLowerCase() === wanted; })) return false;
      }
      if (filters.due && filters.due !== "any") {
        if (filters.due === "overdue" && !(t.due && t.due < key && !t.done)) return false;
        if (filters.due === "today" && t.due !== key) return false;
        if (filters.due === "week" && !(t.due && t.due >= key && t.due <= weekEnd)) return false;
        if (filters.due === "none" && t.due) return false;
      }
      return searchMatches(t, q);
    });

    tasks.sort(comparator(view, filters.sort || "smart"));
    return tasks;
  }

  /* --------------------------------------------------------------- mutations */
  function addTask(input) {
    var now = Date.now();
    var category = canonicalCategory(input.category);
    var task = normalizeTask(
      Object.assign({}, input, {
        id: U.uid(),
        category: category,
        createdAt: now,
        updatedAt: now,
        order: nextOrder()
      }),
      0
    );
    if (!task) return null;
    if (task.category) ensureCategory(task.category);
    state.tasks.unshift(task);
    commit();
    return task;
  }

  function updateTask(id, patch) {
    var task = byId(id);
    if (!task) return null;
    var now = Date.now();
    var nextDone = patch.done === undefined ? task.done : Boolean(patch.done);
    var completedAt = task.completedAt;
    if (nextDone && !task.done) completedAt = now;
    if (!nextDone) completedAt = 0;

    var merged = Object.assign({}, task, patch, {
      id: task.id,
      createdAt: task.createdAt,
      updatedAt: now,
      done: nextDone,
      completedAt: completedAt
    });

    if (patch.reminder !== undefined && patch.reminder !== task.reminder) {
      merged.remindedAt = 0;
    }

    var normalized = normalizeTask(merged, 0);
    if (!normalized) return null;
    if (normalized.category) normalized.category = ensureCategory(normalized.category);
    normalized.seriesId = task.seriesId;
    Object.assign(task, normalized);
    commit();
    return task;
  }

  function bumpStreak() {
    var s = state.streak;
    var key = today();
    if (s.last === key) return;
    s.current = s.last === U.addDays(key, -1) ? (s.current || 0) + 1 : 1;
    s.last = key;
    s.best = Math.max(s.best || 0, s.current);
  }

  function advanceDate(key, repeat) {
    var d = key ? U.keyToDate(key) : new Date();
    if (repeat === "daily") {
      d.setDate(d.getDate() + 1);
    } else if (repeat === "weekly") {
      d.setDate(d.getDate() + 7);
    } else {
      var day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      var lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, lastDay));
    }
    return U.dateToKey(d);
  }

  function spawnNext(task) {
    if (task.repeat === "none") return null;
    var series = task.seriesId || task.id;
    if (!task.seriesId) task.seriesId = series;

    var exists = state.tasks.some(function (t) {
      if (t.id === task.id || t.done || t.seriesId !== series) return false;
      if (!task.due) return true;
      return !!t.due && t.due > task.due;
    });
    if (exists) return null;

    var base = task.due || today();
    var nextDue = advanceDate(base, task.repeat);
    var guard = 0;
    while (nextDue <= today() && guard < 500) {
      nextDue = advanceDate(nextDue, task.repeat);
      guard += 1;
    }

    var reminder = "";
    if (task.reminder) reminder = nextDue + "T" + task.reminder.slice(11, 16);

    var copy = normalizeTask(
      {
        id: U.uid(),
        title: task.title,
        notes: task.notes,
        priority: task.priority,
        due: nextDue,
        reminder: reminder,
        repeat: task.repeat,
        category: task.category,
        tags: task.tags,
        important: task.important,
        seriesId: series,
        subtasks: task.subtasks.map(function (s) {
          return { id: U.uid(), title: s.title, done: false };
        }),
        createdAt: Date.now(),
        order: nextOrder()
      },
      0
    );
    if (!copy) return null;
    state.tasks.unshift(copy);
    return copy;
  }

  function toggleDone(id) {
    var task = byId(id);
    if (!task) return null;
    var now = Date.now();
    if (!task.done) {
      task.done = true;
      task.completedAt = now;
      task.updatedAt = now;
      task.subtasks.forEach(function (s) { s.done = true; });
      bumpStreak();
      var next = spawnNext(task);
      commit();
      return { task: task, next: next };
    }
    task.done = false;
    task.completedAt = 0;
    task.updatedAt = now;
    commit();
    return { task: task, next: null };
  }

  function setDoneMany(ids, done) {
    if (!ids.length) return 0;
    var now = Date.now();
    var changed = 0;
    ids.forEach(function (id) {
      var task = byId(id);
      if (!task || task.done === done) return;
      changed += 1;
      task.updatedAt = now;
      if (done) {
        task.done = true;
        task.completedAt = now;
        task.subtasks.forEach(function (s) { s.done = true; });
        if (task.repeat !== "none") spawnNext(task);
      } else {
        task.done = false;
        task.completedAt = 0;
      }
    });
    if (done && changed) bumpStreak();
    if (changed) commit();
    return changed;
  }

  /** Persist a new manual order for the given (visible) task ids. */
  function reorder(orderedIds) {
    if (!Array.isArray(orderedIds) || !orderedIds.length) return;
    var seen = Object.create(null);
    var position = 0;
    orderedIds.forEach(function (id) {
      var task = byId(id);
      if (!task || seen[id]) return;
      seen[id] = true;
      task.order = position;
      position += 1;
    });
    state.tasks
      .filter(function (t) { return !seen[t.id]; })
      .sort(function (a, b) { return a.order - b.order; })
      .forEach(function (task) {
        task.order = position;
        position += 1;
      });
    commit();
  }

  function setImportant(id, value) {
    var task = byId(id);
    if (!task) return;
    task.important = value === undefined ? !task.important : Boolean(value);
    task.updatedAt = Date.now();
    commit();
  }

  function duplicateTask(id) {
    var task = byId(id);
    if (!task) return null;
    var now = Date.now();
    var copy = normalizeTask(
      {
        id: U.uid(),
        title: U.truncate(task.title, 190) + " (copy)",
        notes: task.notes,
        priority: task.priority,
        due: task.due,
        repeat: task.repeat,
        category: task.category,
        tags: task.tags,
        important: task.important,
        subtasks: task.subtasks.map(function (s) {
          return { id: U.uid(), title: s.title, done: false };
        }),
        createdAt: now,
        updatedAt: now,
        order: nextOrder()
      },
      0
    );
    if (!copy) return null;
    state.tasks.unshift(copy);
    commit();
    return copy;
  }

  function deleteMany(ids) {
    var set = Object.create(null);
    ids.forEach(function (id) { set[id] = true; });
    var before = state.tasks.length;
    state.tasks = state.tasks.filter(function (t) { return !set[t.id]; });
    if (state.tasks.length !== before) {
      commit();
      return before - state.tasks.length;
    }
    return 0;
  }

  function clearCompleted() {
    var removed = state.tasks.filter(function (t) { return t.done; }).length;
    if (!removed) return 0;
    state.tasks = state.tasks.filter(function (t) { return !t.done; });
    commit();
    return removed;
  }

  function clearAll() {
    if (!state.tasks.length && !state.categories.length) return;
    state.tasks = [];
    state.categories = [];
    commit();
  }

  function addCategory(name) {
    var clean = U.cleanText(name, 32);
    if (!clean) return "";
    var canonical = ensureCategory(clean);
    commit();
    return canonical;
  }

  function mergeImport(incoming, meta) {
    if (!Array.isArray(incoming)) return { added: 0, skipped: 0 };
    var existing = Object.create(null);
    state.tasks.forEach(function (t) { existing[t.id] = true; });
    var categoriesBefore = state.categories.length;

    var added = 0;
    var skipped = 0;
    if (meta && meta.streak) {
      var incomingStreak = normalizeStreak(meta.streak);
      if (incomingStreak.best > state.streak.best) state.streak.best = incomingStreak.best;
    }

    incoming.slice(0, MAX_TASKS).forEach(function (raw, index) {
      var task = normalizeTask(raw, index);
      if (!task || existing[task.id]) {
        skipped += 1;
        return;
      }
      existing[task.id] = true;
      task.order = nextOrder();
      task.updatedAt = Date.now();
      if (task.category) {
        task.category = ensureCategory(task.category);
      }
      state.tasks.unshift(task);
      added += 1;
    });

    if (meta && Array.isArray(meta.categories)) {
      meta.categories.forEach(function (name) { ensureCategory(name); });
    }

    if (added || state.categories.length !== categoriesBefore) commit();
    return { added: added, skipped: skipped };
  }

  function snapshot() {
    return JSON.parse(JSON.stringify({
      tasks: state.tasks,
      categories: state.categories,
      streak: state.streak
    }));
  }

  function restore(snap) {
    if (!snap || !Array.isArray(snap.tasks)) return;
    state.tasks = dedupeIds(snap.tasks.map(normalizeTask).filter(Boolean)).slice(0, MAX_TASKS);
    state.categories = normalizeCategories(snap.categories);
    state.streak = normalizeStreak(snap.streak);
    commit();
  }

  function dueReminders(now) {
    var limit = (now || Date.now()) - 7 * U.MS_DAY;
    return state.tasks.filter(function (t) {
      if (t.done || !t.reminder || t.remindedAt) return false;
      var at = U.fromDateTimeInput(t.reminder);
      return at > 0 && at <= (now || Date.now()) && at >= limit;
    });
  }

  function markReminded(id) {
    var task = byId(id);
    if (!task) return;
    task.remindedAt = Date.now();
    commit();
  }

  function setNotifications(value) {
    state.settings.notifications = Boolean(value);
    commit();
  }

  function reload() {
    var loaded = loadState();
    state = loaded.data;
    refreshStreak();
    persist();
    emit();
  }

  /* ------------------------------------------------------------------- init */
  function init() {
    var loaded = loadState();
    state = loaded.data;
    var changed = refreshStreak();
    if (loaded.migrated || changed) persist();
  }

  Flow.Store = {
    init: init,
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      };
    },
    getTasks: function () { return state.tasks; },
    byId: byId,
    categoryList: categoryList,
    tagList: tagList,
    counts: counts,
    weekly: weekly,
    categoryStats: categoryStats,
    recentCompleted: recentCompleted,
    priorityCounts: priorityCounts,
    query: query,
    addTask: addTask,
    updateTask: updateTask,
    toggleDone: toggleDone,
    setDoneMany: setDoneMany,
    reorder: reorder,
    setImportant: setImportant,
    duplicateTask: duplicateTask,
    deleteMany: deleteMany,
    clearCompleted: clearCompleted,
    clearAll: clearAll,
    addCategory: addCategory,
    mergeImport: mergeImport,
    snapshot: snapshot,
    restore: restore,
    dueReminders: dueReminders,
    markReminded: markReminded,
    settings: function () { return Object.assign({}, state.settings); },
    setNotifications: setNotifications,
    streak: function () { return Object.assign({}, state.streak); },
    lastSavedAt: function () { return lastSavedAt; },
    saveError: function () { return saveError; },
    reload: reload,
    exportPayload: function () {
      return {
        app: "Flow",
        version: VERSION,
        exportedAt: new Date().toISOString(),
        tasks: state.tasks,
        categories: state.categories,
        streak: state.streak,
        settings: { notifications: state.settings.notifications }
      };
    }
  };
})();
