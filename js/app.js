/* ==========================================================================
   Flow — application controller
   Owns routing, rendering, dialogs and input handling. All persistence and
   task logic lives in Flow.Store; this file only reads and renders it.
   ========================================================================== */
(function () {
  "use strict";

  var U = Flow.Utils;
  var S = Flow.Store;
  var C = Flow.Charts;
  var h = U.h;
  var icon = U.icon;
  var $ = U.$;

  var THEME_KEY = "flow.theme";
  var SORT_KEY = "flow.ui.sort";

  var VIEWS = {
    dashboard: { title: "Dashboard", sub: "Your productivity at a glance" },
    today: { title: "My Day", sub: "Due today and anything overdue" },
    upcoming: { title: "Upcoming", sub: "Everything scheduled ahead" },
    all: { title: "All tasks", sub: "Everything in one place" },
    important: { title: "Important", sub: "High priority and starred tasks" },
    completed: { title: "Completed", sub: "Finished work" },
    overdue: { title: "Overdue", sub: "Past their due date" }
  };

  var el = {};
  var ui = {
    view: "dashboard",
    status: "any",
    priority: "all",
    due: "any",
    category: "",
    tag: "",
    sort: "smart",
    search: ""
  };
  var selected = new Set();
  var editor = { mode: "create", id: null, subtasks: [] };
  var lastAdd = { title: "", at: 0 };
  var lastRenderList = [];
  var navCountEls = {};
  var modalStack = [];
  var confirmResolver = null;
  var promptSubmit = null;
  var categoriesKey = "";
  var tagsKey = "";

  /* ------------------------------------------------------------------ setup */
  function cacheElements() {
    [
      "sidebar", "scrim", "menu-btn", "nav-close", "view-title", "view-subtitle",
      "search", "search-clear", "btn-new", "btn-help", "nav-categories", "nav-tags",
      "tag-section", "nav-progress-label", "nav-progress-bar", "nav-progress-copy",
      "theme-toggle", "theme-icon", "btn-data", "btn-shortcuts", "btn-add-category",
      "storage-banner", "banner-text", "banner-export", "banner-close",
      "view-dashboard", "view-tasks",
      "dash-greeting", "dash-title", "dash-subtitle", "dash-open-today", "dash-open-all",
      "dash-donut", "dash-pct", "kpi-done", "kpi-done-sub", "kpi-pending",
      "kpi-pending-sub", "kpi-overdue", "kpi-overdue-sub", "kpi-streak",
      "kpi-streak-sub", "trend-chart", "priority-breakdown", "priority-open-total",
      "dash-today", "dash-upcoming", "dash-categories", "dash-recent",
      "composer", "new-task", "new-priority", "composer-prio-dot", "new-due",
      "new-category", "new-repeat", "composer-add",
      "status-wrap", "filter-status", "filter-priority", "filter-due",
      "filter-category", "filter-tag", "sort-select", "clear-filters",
      "list-meta", "list-sub", "list-progress", "task-list", "btn-select-all",
      "empty-state", "empty-title", "empty-text", "empty-action",
      "bulkbar", "bulk-count", "bulk-complete", "bulk-reopen", "bulk-delete", "bulk-cancel",
      "editor-modal", "editor-form", "editor-title", "editor-sub", "edit-title",
      "edit-title-error", "edit-notes", "edit-category", "edit-due", "edit-reminder",
      "edit-repeat", "edit-tags", "edit-important", "edit-priority-label",
      "subtask-list", "subtask-progress", "subtask-input", "subtask-add",
      "edit-delete", "edit-duplicate", "edit-save",
      "category-options", "tag-options",
      "confirm-modal", "confirm-title", "confirm-message", "confirm-icon",
      "confirm-cancel", "confirm-ok",
      "prompt-modal", "prompt-title", "prompt-message", "prompt-input", "prompt-error",
      "prompt-cancel", "prompt-ok",
      "data-modal", "data-summary", "notify-status", "btn-notifications",
      "btn-export", "import-file", "btn-clear-all",
      "shortcuts-modal", "toast-stack"
    ].forEach(function (id) {
      el[camel(id)] = $(id);
    });

    el.navLinks = Array.prototype.slice.call(document.querySelectorAll(".nav__link[data-view]"));
    el.priorityRadios = Array.prototype.slice.call(
      document.querySelectorAll('input[name="edit-priority"]')
    );
    Array.prototype.slice.call(document.querySelectorAll("[data-count]")).forEach(function (node) {
      navCountEls[node.dataset.count] = node;
    });
  }

  function camel(id) {
    return id.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
  }

  /* ------------------------------------------------------------------ theme */
  function themePref() {
    var stored = U.lsGet(THEME_KEY);
    return stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
  }

  function systemDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }

  function applyTheme() {
    var pref = themePref();
    var mode = pref === "system" ? (systemDark() ? "dark" : "light") : pref;
    document.documentElement.setAttribute("data-theme", mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "dark" ? "#0c0f14" : "#f6f7fb");
    var use = el.themeIcon;
    if (use) use.setAttribute("href", "#i-" + (pref === "light" ? "sun" : pref === "dark" ? "moon" : "monitor"));
    if (el.themeToggle) {
      el.themeToggle.title = "Theme: " + pref + " (T)";
      el.themeToggle.setAttribute("aria-label", "Theme: " + pref + ". Switch theme");
    }
  }

  function cycleTheme() {
    var pref = themePref();
    var next = pref === "light" ? "dark" : pref === "dark" ? "system" : "light";
    U.lsSet(THEME_KEY, next);
    applyTheme();
    toast("Theme set to " + next + ".");
  }

  /* ---------------------------------------------------------------- helpers */
  function fill(node, text) {
    if (node) node.textContent = text;
  }

  function parseHash() {
    var match = /^#\/([a-z-]+)/.exec(window.location.hash || "");
    return match && VIEWS[match[1]] ? match[1] : "dashboard";
  }

  function resetFilters() {
    ui.status = "any";
    ui.priority = "all";
    ui.due = "any";
    ui.category = "";
    ui.tag = "";
  }

  function navigate(view) {
    closeNav();
    if (!VIEWS[view]) view = "dashboard";
    if (parseHash() !== view || !window.location.hash) {
      window.location.hash = "#/" + view;
    } else if (ui.view !== view) {
      ui.view = view;
      resetFilters();
      render();
    } else {
      render();
    }
  }

  function openCategory(name) {
    ui.view = "all";
    resetFilters();
    ui.category = name;
    closeNav();
    if (window.location.hash !== "#/all") window.location.hash = "#/all";
    else {
      render();
      focusViewTitle();
    }
  }

  function openTag(name) {
    ui.view = "all";
    resetFilters();
    ui.tag = name;
    closeNav();
    if (window.location.hash !== "#/all") window.location.hash = "#/all";
    else {
      render();
      focusViewTitle();
    }
  }

  function focusViewTitle() {
    window.requestAnimationFrame(function () {
      if (el.viewTitle) el.viewTitle.focus({ preventScroll: true });
    });
  }

  function activeFilterCount() {
    var n = 0;
    if (ui.status !== "any") n += 1;
    if (ui.priority !== "all") n += 1;
    if (ui.due !== "any") n += 1;
    if (ui.category) n += 1;
    if (ui.tag) n += 1;
    if (ui.search) n += 1;
    return n;
  }

  function countLabel(n, singular, plural) {
    return n + " " + (n === 1 ? singular : plural || singular + "s");
  }

  /* ------------------------------------------------------------------- nav */
  function updateNav() {
    var counts = S.counts();
    var values = {
      today: counts.today,
      upcoming: counts.upcoming,
      all: counts.total,
      important: counts.important,
      completed: counts.done,
      overdue: counts.overdue
    };

    Object.keys(navCountEls).forEach(function (key) {
      var node = navCountEls[key];
      var value = values[key] || 0;
      node.textContent = value ? String(value) : "";
      node.hidden = value === 0;
    });

    el.navLinks.forEach(function (link) {
      var active = link.dataset.view === ui.view;
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    fill(el.navProgressLabel, counts.pct + "%");
    if (el.navProgressBar) el.navProgressBar.style.width = counts.pct + "%";
    fill(
      el.navProgressCopy,
      counts.total
        ? counts.done + " of " + counts.total + " tasks complete"
        : "No tasks yet"
    );

    renderNavCategories(counts);
    renderNavTags();
  }

  function renderNavCategories() {
    var cats = S.categoryList();
    var key = cats.map(function (c) {
      return c.name + ":" + c.total + ":" + c.done;
    }).join("|") + "|" + ui.category + "|" + ui.view;
    if (key === categoriesKey) return;
    categoriesKey = key;

    el.navCategories.textContent = "";
    if (!cats.length) {
      el.navCategories.appendChild(
        h("p", { class: "nav__empty", text: "No categories yet" })
      );
      return;
    }

    cats.forEach(function (cat) {
      var active = ui.view === "all" && ui.category.toLowerCase() === cat.name.toLowerCase();
      var button = h(
        "button",
        {
          type: "button",
          class: "nav__cat" + (active ? " is-active" : ""),
          title: cat.name,
          "aria-pressed": active ? "true" : "false"
        },
        h("span", { class: "icon" }),
        h("span", { text: cat.name }),
        h("b", { text: String(cat.total) })
      );
      button.querySelector(".icon").replaceWith(icon("folder"));
      button.addEventListener("click", function () { openCategory(cat.name); });
      el.navCategories.appendChild(button);
    });
  }

  function renderNavTags() {
    var tags = S.tagList();
    var key = tags.map(function (t) { return t.name + ":" + t.count; }).join("|") +
      "|" + ui.tag;
    if (key === tagsKey) return;
    tagsKey = key;

    el.navTags.textContent = "";
    el.tagSection.hidden = tags.length === 0;
    if (!tags.length) return;

    tags.forEach(function (tag) {
      var active = ui.tag.toLowerCase() === tag.name.toLowerCase();
      var chip = h(
        "button",
        {
          type: "button",
          class: "tag-chip" + (active ? " is-active" : ""),
          title: tag.count + " task" + (tag.count === 1 ? "" : "s"),
          "aria-pressed": active ? "true" : "false"
        },
        "#" + tag.name
      );
      chip.addEventListener("click", function () { openTag(tag.name); });
      el.navTags.appendChild(chip);
    });
  }

  function updateHeader() {
    var view = ui.view;
    var counts = S.counts();
    fill(el.viewTitle, VIEWS[view].title);

    var sub;
    switch (view) {
      case "today":
        sub = counts.today
          ? countLabel(counts.today, "task") + " in today's view"
          : "Nothing due today";
        break;
      case "upcoming":
        sub = counts.upcoming
          ? countLabel(counts.upcoming, "task") + " scheduled ahead"
          : "Nothing scheduled ahead";
        break;
      case "important":
        sub = counts.important
          ? countLabel(counts.important, "task") + " high priority or starred"
          : "No important tasks";
        break;
      case "completed":
        sub = counts.done
          ? countLabel(counts.done, "task") + " completed · " + counts.doneToday + " today"
          : "Nothing completed yet";
        break;
      case "overdue":
        sub = counts.overdue
          ? countLabel(counts.overdue, "task") + " past due"
          : "Nothing overdue — nicely done";
        break;
      case "all":
        sub = counts.total
          ? countLabel(counts.total, "task") + " · " + counts.pending + " open"
          : "No tasks yet";
        break;
      default:
        sub = U.longDate(new Date());
    }
    fill(el.viewSubtitle, sub);
    document.title = "Flow — " + VIEWS[view].title;

    if (el.search && el.search.value !== ui.search) el.search.value = ui.search;
    if (el.searchClear) el.searchClear.hidden = !ui.search;
  }

  function closeNav() {
    document.body.classList.remove("nav-open");
    if (el.scrim) el.scrim.hidden = true;
    if (el.menuBtn) el.menuBtn.setAttribute("aria-expanded", "false");
    var active = document.activeElement;
    syncNavInert();
    if (isMobileNav() && el.sidebar && active && el.sidebar.contains(active) && el.menuBtn) {
      el.menuBtn.focus();
    }
  }

  function openNav() {
    document.body.classList.add("nav-open");
    if (el.scrim) el.scrim.hidden = false;
    if (el.menuBtn) el.menuBtn.setAttribute("aria-expanded", "true");
    syncNavInert();
    if (el.navClose) el.navClose.focus();
  }

  function isMobileNav() {
    return window.innerWidth <= 1023;
  }

  /** Keep the off-canvas sidebar out of the tab order while it is closed. */
  function syncNavInert() {
    if (!el.sidebar) return;
    try {
      el.sidebar.inert = isMobileNav() && !document.body.classList.contains("nav-open");
    } catch (err) {
      if (isMobileNav()) el.sidebar.setAttribute("aria-hidden", "true");
      else el.sidebar.removeAttribute("aria-hidden");
    }
  }

  /* -------------------------------------------------------------- dashboard */
  function render() {
    updateBanner();
    updateNav();
    updateHeader();

    var dashboard = ui.view === "dashboard";
    el.viewDashboard.hidden = !dashboard;
    el.viewTasks.hidden = dashboard;

    if (dashboard) renderDashboard();
    else renderTaskView();

    renderBulk();
  }

  function miniTask(task, options) {
    options = options || {};
    var due = U.dueInfo(task);
    var meta = [];

    if (task.category) meta.push(h("span", { text: task.category }));
    if (due.text && !task.done) {
      meta.push(h("span", {
        class: due.tone === "overdue" ? "is-overdue" : due.tone === "today" ? "is-today" : "",
        text: due.text
      }));
    }
    if (options.completed && task.completedAt) {
      meta.push(h("span", { text: "Completed " + U.relativeTime(task.completedAt) }));
    }

    var check = h(
      "button",
      {
        type: "button",
        class: "mini-task__check" + (task.done ? " is-done" : ""),
        "aria-label": (task.done ? "Reopen " : "Complete ") + task.title,
        title: task.done ? "Reopen task" : "Complete task"
      },
      icon("check")
    );
    check.addEventListener("click", function () {
      S.toggleDone(task.id);
    });

    var title = h("button", {
      type: "button",
      class: "mini-task__title",
      text: task.title,
      title: "Open task"
    });
    title.addEventListener("click", function () { openEditor(task.id); });

    return h(
      "li",
      { class: "mini-task" + (task.done ? " is-done" : "") },
      check,
      h(
        "div",
        { class: "mini-task__body" },
        title,
        meta.length ? h("div", { class: "mini-task__meta" }, meta) : null
      )
    );
  }

  function renderDashboard() {
    var counts = S.counts();

    fill(el.dashGreeting, U.greeting() + " · " + U.longDate(new Date()));

    var title;
    var subtitle;
    if (!counts.total) {
      title = "A clean slate.";
      subtitle = "Add your first task and start building momentum.";
    } else if (counts.overdue) {
      title = countLabel(counts.overdue, "task") + (counts.overdue === 1 ? " needs" : " need") + " your attention.";
      subtitle = counts.pending + " open in total · " + counts.done + " already done.";
    } else if (counts.today) {
      title = countLabel(counts.today, "task") + " on the list for today.";
      subtitle = counts.doneToday
        ? "You've completed " + countLabel(counts.doneToday, "task") + " today. Keep the streak going."
        : "Pick one, make a start, and let momentum do the rest.";
    } else if (counts.pending) {
      title = "You're all caught up for today.";
      subtitle = counts.upcoming
        ? counts.upcoming + " upcoming task" + (counts.upcoming === 1 ? " is" : "s are") + " waiting in the schedule."
        : "Nothing overdue and nothing due today. Nice work.";
    } else {
      title = "Everything is complete.";
      subtitle = "A perfect moment to plan what comes next.";
    }

    fill(el.dashTitle, title);
    fill(el.dashSubtitle, subtitle);
    C.donut(el.dashDonut, counts.pct, el.dashPct);

    fill(el.kpiDone, String(counts.done));
    fill(el.kpiDoneSub, counts.doneToday
      ? counts.doneToday + " completed today"
      : counts.total ? counts.pct + "% of all tasks" : "No tasks yet");
    fill(el.kpiPending, String(counts.pending));
    fill(el.kpiPendingSub, counts.dueToday
      ? counts.dueToday + " due today"
      : counts.pending ? "Nothing due today" : "Nothing open");
    fill(el.kpiOverdue, String(counts.overdue));
    fill(el.kpiOverdueSub, counts.overdue ? "Past their due date" : "Nothing late");
    fill(el.kpiStreak, String(counts.streak));
    fill(el.kpiStreakSub, counts.streak
      ? "Best streak: " + counts.best + " day" + (counts.best === 1 ? "" : "s")
      : "Complete a task today");

    /* Weekly trend */
    C.trend(el.trendChart, S.weekly());

    /* Priority balance */
    var priority = S.priorityCounts();
    var totalOpen = priority.high + priority.medium + priority.low;
    fill(el.priorityOpenTotal, totalOpen + " open");
    el.priorityBreakdown.textContent = "";

    if (!totalOpen) {
      el.priorityBreakdown.appendChild(
        h("p", { class: "mini-empty", text: "No open tasks to balance." })
      );
    } else {
      [
        { key: "high", label: "High" },
        { key: "medium", label: "Medium" },
        { key: "low", label: "Low" }
      ].forEach(function (item) {
        var value = priority[item.key];
        var pct = totalOpen ? Math.round((value / totalOpen) * 100) : 0;
        var fillBar = h("span", { class: "pbar__fill" });
        fillBar.dataset.prio = item.key;
        fillBar.style.width = pct + "%";
        el.priorityBreakdown.appendChild(
          h(
            "div",
            { class: "pbar" },
            h(
              "span",
              { class: "pbar__label" },
              h("span", { class: "dot dot--" + item.key, "aria-hidden": "true" }),
              item.label
            ),
            h("span", { class: "pbar__track", "aria-hidden": "true" }, fillBar),
            h("span", { class: "pbar__n", text: String(value) })
          )
        );
      });
      el.priorityBreakdown.appendChild(
        h("p", {
          class: "priority-note",
          text: priority.high
            ? priority.high + " high-priority task" + (priority.high === 1 ? "" : "s") + " still open."
            : "No high-priority tasks open — good balance."
        })
      );
    }

    /* Today */
    el.dashToday.textContent = "";
    var todayTasks = S.query("today", { sort: "smart", status: "active" }).slice(0, 5);
    if (!todayTasks.length) {
      el.dashToday.appendChild(
        h("li", { class: "mini-empty", text: "Nothing due today. Enjoy the space." })
      );
    } else {
      todayTasks.forEach(function (task) {
        el.dashToday.appendChild(miniTask(task));
      });
    }

    /* Upcoming */
    el.dashUpcoming.textContent = "";
    var upcoming = S.query("upcoming", { sort: "due" }).slice(0, 4);
    if (!upcoming.length) {
      el.dashUpcoming.appendChild(
        h("li", { class: "mini-empty", text: "Nothing scheduled yet." })
      );
    } else {
      upcoming.forEach(function (task) {
        el.dashUpcoming.appendChild(miniTask(task));
      });
    }

    /* Categories */
    el.dashCategories.textContent = "";
    var categories = S.categoryStats()
      .sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); })
      .slice(0, 6);
    if (!categories.length) {
      el.dashCategories.appendChild(
        h("p", { class: "mini-empty", text: "No categories yet. Add one from the sidebar." })
      );
    } else {
      categories.forEach(function (cat) {
        var pct = cat.total ? Math.round((cat.done / cat.total) * 100) : 0;
        var bar = h("span");
        bar.style.width = pct + "%";
        var name = h(
          "span",
          { class: "cat-progress__name" },
          icon("folder"),
          h("span", { text: cat.name })
        );
        el.dashCategories.appendChild(
          h(
            "div",
            { class: "cat-progress" },
            h(
              "div",
              { class: "cat-progress__head" },
              name,
              h("span", { class: "cat-progress__count", text: cat.done + " / " + cat.total })
            ),
            h("div", { class: "meter", "aria-hidden": "true" }, bar)
          )
        );
      });
    }

    /* Recently completed */
    el.dashRecent.textContent = "";
    var recent = S.recentCompleted(5);
    if (!recent.length) {
      el.dashRecent.appendChild(
        h("li", { class: "mini-empty", text: "Completed tasks will appear here." })
      );
    } else {
      recent.forEach(function (task) {
        el.dashRecent.appendChild(miniTask(task, { completed: true }));
      });
    }
  }

  /* -------------------------------------------------------------- task view */
  function syncFilterOptions() {
    var categories = S.categoryList().map(function (c) { return c.name; });
    var tags = S.tagList().map(function (t) { return t.name; });

    var catSig = categories.join("\u0001");
    var tagSig = tags.join("\u0001");

    if (el.filterCategory.dataset.sig !== catSig) {
      var previous = el.filterCategory.value;
      el.filterCategory.textContent = "";
      el.filterCategory.appendChild(h("option", { value: "", text: "All categories" }));
      categories.forEach(function (name) {
        el.filterCategory.appendChild(h("option", { value: name, text: name }));
      });
      el.filterCategory.dataset.sig = catSig;
      el.filterCategory.value = previous;
    }

    if (el.filterTag.dataset.sig !== tagSig) {
      var prevTag = el.filterTag.value;
      el.filterTag.textContent = "";
      el.filterTag.appendChild(h("option", { value: "", text: "All tags" }));
      tags.forEach(function (name) {
        el.filterTag.appendChild(h("option", { value: name, text: "#" + name }));
      });
      el.filterTag.dataset.sig = tagSig;
      el.filterTag.value = prevTag;
    }

    var previousComposer = el.newCategory.value;
    if (el.newCategory.dataset.sig !== catSig) {
      el.newCategory.textContent = "";
      el.newCategory.appendChild(h("option", { value: "", text: "No category" }));
      categories.forEach(function (name) {
        el.newCategory.appendChild(h("option", { value: name, text: name }));
      });
      el.newCategory.dataset.sig = catSig;
      el.newCategory.value = previousComposer;
    }

    if (el.categoryOptions.dataset.sig !== catSig) {
      el.categoryOptions.textContent = "";
      categories.forEach(function (name) {
        el.categoryOptions.appendChild(h("option", { value: name }));
      });
      el.categoryOptions.dataset.sig = catSig;
    }

    if (el.tagOptions.dataset.sig !== tagSig) {
      el.tagOptions.textContent = "";
      tags.forEach(function (name) {
        el.tagOptions.appendChild(h("option", { value: name }));
      });
      el.tagOptions.dataset.sig = tagSig;
    }

    el.filterCategory.value = ui.category;
    el.filterTag.value = ui.tag;
    el.filterPriority.value = ui.priority;
    el.filterDue.value = ui.due;
    el.filterStatus.value = ui.status;
    el.sortSelect.value = ui.sort;
  }

  function contextLine(filtersActive, query) {
    if (query) return "Search results for \u201c" + U.truncate(query, 42) + "\u201d";
    if (filtersActive) return "Filtered results";
    switch (ui.view) {
      case "today": return "Due today and anything overdue";
      case "upcoming": return "Sorted by the nearest deadline";
      case "important": return "Starred or high priority";
      case "completed": return "Most recently completed first";
      case "overdue": return "Oldest deadlines first";
      case "all": return "Drag to reorder when using manual order";
      default: return "";
    }
  }

  function renderTaskView() {
    syncFilterOptions();

    el.statusWrap.hidden = ui.view !== "all";
    var filtersActive = activeFilterCount() > 0;

    var tasks = S.query(ui.view, ui);
    lastRenderList = tasks.slice();

    var allowed = Object.create(null);
    tasks.forEach(function (t) { allowed[t.id] = true; });
    Array.from(selected).forEach(function (id) {
      if (!allowed[id]) selected.delete(id);
    });

    renderTaskItems(tasks);

    var done = tasks.filter(function (t) { return t.done; }).length;
    var pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

    fill(el.listMeta, tasks.length ? countLabel(tasks.length, "task") : "No tasks");
    fill(el.listSub, tasks.length
      ? done + " of " + tasks.length + " complete · " + contextLine(filtersActive, ui.search)
      : contextLine(filtersActive, ui.search));
    if (el.listProgress) el.listProgress.style.width = pct + "%";

    el.clearFilters.hidden = !filtersActive;

    var allSelected = tasks.length > 0 && tasks.every(function (t) { return selected.has(t.id); });
    el.btnSelectAll.textContent = allSelected ? "Clear selection" : "Select all";
    el.btnSelectAll.disabled = tasks.length === 0;

    el.taskList.classList.toggle("is-manual", ui.sort === "manual");
    renderEmptyState(tasks, filtersActive);
  }

  function renderTaskItems(tasks) {
    var fragment = document.createDocumentFragment();
    tasks.forEach(function (task) {
      fragment.appendChild(buildTask(task));
    });
    el.taskList.textContent = "";
    el.taskList.appendChild(fragment);
  }

  function buildTask(task) {
    var due = U.dueInfo(task);
    var li = h(
      "li",
      {
        class: "task" +
          (task.done ? " is-done" : "") +
          (selected.has(task.id) ? " is-selected" : "") +
          (task.important ? " is-important" : ""),
        dataset: { id: task.id }
      }
    );

    /* Drag handle (manual order only) */
    if (ui.sort === "manual") {
      var grip = h(
        "button",
        {
          type: "button",
          class: "task__grip",
          "aria-label": "Reorder " + task.title + " — drag, or press Shift with the arrow keys",
          title: "Drag to reorder"
        },
        icon("grip")
      );
      attachDrag(li, grip, task);
      li.appendChild(grip);
    }

    /* Completion */
    var check = h(
      "button",
      {
        type: "button",
        class: "task__check",
        role: "checkbox",
        "aria-checked": task.done ? "true" : "false",
        "aria-label": (task.done ? "Mark active: " : "Complete: ") + task.title,
        dataset: { action: "toggle" }
      },
      icon("check")
    );
    li.appendChild(check);

    /* Body */
    var body = h("div", { class: "task__body" });
    var title = h("button", {
      type: "button",
      class: "task__title",
      text: task.title,
      title: "Edit task",
      dataset: { action: "edit" }
    });
    body.appendChild(title);

    if (task.notes) {
      body.appendChild(h("p", { class: "task__notes", text: task.notes }));
    }

    var meta = h("div", { class: "task__meta" });

    if (task.category) {
      var catBadge = h(
        "button",
        {
          type: "button",
          class: "badge badge--cat",
          title: "Filter by " + task.category,
          dataset: { action: "category", category: task.category }
        },
        icon("folder"),
        task.category
      );
      meta.appendChild(catBadge);
    }

    var priorityLabel = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
    meta.appendChild(
      h(
        "span",
        { class: "badge badge--prio-" + task.priority, title: priorityLabel + " priority" },
        h("span", { class: "dot dot--" + task.priority, "aria-hidden": "true" }),
        priorityLabel
      )
    );

    if (task.important) {
      meta.appendChild(
        h(
          "span",
          { class: "badge badge--star", title: "Marked important" },
          icon("star"),
          "Important"
        )
      );
    }

    if (due.text) {
      meta.appendChild(
        h(
          "span",
          {
            class: "badge badge--due" +
              (due.tone === "overdue" ? " is-overdue" : due.tone === "today" ? " is-today" : due.tone === "soon" ? " is-soon" : ""),
            title: "Due " + U.shortDate(task.due)
          },
          icon("calendar"),
          due.text
        )
      );
    }

    if (task.reminder) {
      meta.appendChild(
        h(
          "span",
          { class: "badge badge--reminder", title: "Reminder " + reminderLabel(task.reminder) },
          icon("bell"),
          reminderLabel(task.reminder)
        )
      );
    }

    if (task.subtasks.length) {
      var subDone = task.subtasks.filter(function (s) { return s.done; }).length;
      meta.appendChild(
        h(
          "span",
          {
            class: "badge badge--steps",
            title: subDone + " of " + task.subtasks.length + " subtasks complete"
          },
          icon("completed"),
          subDone + "/" + task.subtasks.length
        )
      );
    }

    if (task.repeat !== "none") {
      meta.appendChild(
        h("span", { class: "badge badge--repeat", title: "Repeats " + task.repeat }, icon("repeat"), task.repeat)
      );
    }

    task.tags.slice(0, 3).forEach(function (tag) {
      meta.appendChild(
        h(
          "button",
          {
            type: "button",
            class: "badge badge--tag",
            title: "Filter by #" + tag,
            dataset: { action: "tag", tag: tag }
          },
          "#" + tag
        )
      );
    });
    if (task.tags.length > 3) {
      meta.appendChild(h("span", { class: "badge", text: "+" + (task.tags.length - 3) }));
    }

    if (meta.children.length) body.appendChild(meta);
    li.appendChild(body);

    /* Row actions */
    var actions = h("div", { class: "task__actions" });

    var star = h(
      "button",
      {
        type: "button",
        class: "act act--star" + (task.important ? " is-on" : ""),
        "aria-pressed": task.important ? "true" : "false",
        "aria-label": (task.important ? "Unstar: " : "Star: ") + task.title,
        title: task.important ? "Remove from Important" : "Mark important",
        dataset: { action: "star" }
      },
      icon("star")
    );

    var select = h(
      "button",
      {
        type: "button",
        class: "act act--select" + (selected.has(task.id) ? " is-on" : ""),
        "aria-pressed": selected.has(task.id) ? "true" : "false",
        "aria-label": (selected.has(task.id) ? "Deselect: " : "Select: ") + task.title,
        title: "Select for bulk actions",
        dataset: { action: "select" }
      },
      icon("completed")
    );

    var edit = h(
      "button",
      {
        type: "button",
        class: "act act--edit",
        "aria-label": "Edit " + task.title,
        title: "Edit task",
        dataset: { action: "edit" }
      },
      icon("edit")
    );

    var del = h(
      "button",
      {
        type: "button",
        class: "act act--danger",
        "aria-label": "Delete " + task.title,
        title: "Delete task",
        dataset: { action: "delete" }
      },
      icon("trash")
    );

    [star, select, edit, del].forEach(function (button) {
      actions.appendChild(button);
    });
    li.appendChild(actions);

    return li;
  }

  function reminderLabel(value) {
    var date = new Date(U.fromDateTimeInput(value));
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) +
        " " + date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    } catch (err) {
      return U.shortDate(U.dateToKey(date));
    }
  }

  function renderEmptyState(tasks, filtersActive) {
    var isEmpty = tasks.length === 0;
    el.emptyState.hidden = !isEmpty;
    el.taskList.hidden = isEmpty;
    if (!isEmpty) return;

    var title = "Nothing here yet";
    var text = "Add your first task above — or press N from anywhere.";
    var action = false;

    if (ui.search) {
      title = "No matches";
      text = "Nothing matches \u201c" + U.truncate(ui.search, 40) + "\u201d. Try another word or clear the search.";
    } else if (filtersActive) {
      title = "No tasks match";
      text = "Your filters are hiding everything here. Clear them to see the full list.";
      action = true;
    } else {
      switch (ui.view) {
        case "today":
          title = "Your day is clear";
          text = "Nothing is due today and nothing is overdue. Add a task or enjoy the breathing room.";
          action = true;
          break;
        case "upcoming":
          title = "Nothing scheduled";
          text = "Tasks with future due dates will appear here.";
          action = true;
          break;
        case "important":
          title = "Nothing marked important";
          text = "Star a task or set it to high priority and it will show up here.";
          break;
        case "completed":
          title = "Nothing completed yet";
          text = "Complete a task and it will land here — along with a little momentum.";
          break;
        case "overdue":
          title = "No overdue tasks";
          text = "Every deadline is still ahead. Nicely handled.";
          break;
        default:
          title = "Nothing here yet";
          text = "Add your first task above — or press N from anywhere.";
          action = true;
      }
    }

    fill(el.emptyTitle, title);
    fill(el.emptyText, text);
    el.emptyAction.hidden = !action;
    el.emptyAction.textContent = ui.search || filtersActive ? "Clear filters" : "Add a task";
  }

  function focusTask(id, selector) {
    var row = el.taskList.querySelector('.task[data-id="' + U.cssEscape(id) + '"]');
    if (!row) return false;
    var target = row.querySelector(selector || ".task__title");
    if (target) {
      target.focus();
      return true;
    }
    return false;
  }

  function toggleSelect(id) {
    if (!S.byId(id)) return;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    render();
    focusTask(id, ".act--select");
  }

  function selectedIds() {
    return Array.from(selected).filter(function (id) { return !!S.byId(id); });
  }

  /* ------------------------------------------------------------------ drag */
  var draggingId = null;

  function attachDrag(li, grip, task) {
    grip.draggable = true;
    grip.addEventListener("dragstart", function (event) {
      draggingId = task.id;
      li.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        try { event.dataTransfer.setData("text/plain", task.id); } catch (err) { /* ignore */ }
      }
    });

    grip.addEventListener("dragend", function () {
      draggingId = null;
      li.classList.remove("is-dragging");
      clearDropMarks();
      render();
    });

    li.addEventListener("dragover", function (event) {
      if (!draggingId || draggingId === task.id) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      var rect = li.getBoundingClientRect();
      var after = event.clientY - rect.top > rect.height / 2;
      clearDropMarks();
      li.classList.add(after ? "drop-after" : "drop-before");
    });

    li.addEventListener("dragleave", function () {
      li.classList.remove("drop-before", "drop-after");
    });

    li.addEventListener("drop", function (event) {
      if (!draggingId || draggingId === task.id) return;
      event.preventDefault();
      var rect = li.getBoundingClientRect();
      var after = event.clientY - rect.top > rect.height / 2;
      var from = draggingId;
      clearDropMarks();
      moveRelative(from, task.id, after);
    });
  }

  function clearDropMarks() {
    Array.prototype.slice
      .call(el.taskList.querySelectorAll(".drop-before, .drop-after"))
      .forEach(function (node) {
        node.classList.remove("drop-before", "drop-after");
      });
  }

  function moveRelative(dragId, targetId, after) {
    var ids = lastRenderList.map(function (t) { return t.id; });
    if (ids.indexOf(dragId) === -1 || ids.indexOf(targetId) === -1) return;
    ids = ids.filter(function (id) { return id !== dragId; });
    var at = ids.indexOf(targetId);
    ids.splice(after ? at + 1 : at, 0, dragId);
    S.reorder(ids);
  }

  /* ---------------------------------------------------------------- editor */
  function defaultsForView() {
    var base = { due: "", category: "", tags: "", priority: "medium" };
    if (ui.view === "today") base.due = U.todayKey();
    else if (ui.view === "upcoming") base.due = U.addDays(U.todayKey(), 1);
    else if (ui.view === "overdue") base.due = U.addDays(U.todayKey(), -1);
    if (ui.category) base.category = ui.category;
    if (ui.tag) base.tags = ui.tag;
    return base;
  }

  function openEditor(id, overrides) {
    var task = id ? S.byId(id) : null;
    if (id && !task) return;
    var defaults = defaultsForView();
    var data = task || defaults;
    if (overrides) data = Object.assign({}, data, overrides);

    editor.mode = task ? "edit" : "create";
    editor.id = task ? task.id : null;
    editor.subtasks = task
      ? task.subtasks.map(function (s) { return { id: s.id, title: s.title, done: s.done }; })
      : [];

    el.editorTitle.textContent = task ? "Edit task" : "New task";
    el.editorSub.textContent = task
      ? "Update the details and save."
      : "Capture it now — refine the details whenever you like.";
    el.editSave.textContent = task ? "Save task" : "Create task";
    el.editDelete.hidden = !task;
    el.editDuplicate.hidden = !task;

    el.editTitle.value = task ? task.title : "";
    el.editNotes.value = task ? task.notes : "";
    el.editCategory.value = task ? task.category : data.category || "";
    el.editDue.value = task ? task.due : data.due || "";
    el.editReminder.value = task ? task.reminder : "";
    el.editRepeat.value = task ? task.repeat : "none";
    el.editTags.value = task ? task.tags.join(", ") : data.tags || "";
    el.editImportant.checked = task ? task.important : false;
    el.editTitle.removeAttribute("aria-invalid");
    el.editTitleError.hidden = true;

    var priority = task ? task.priority : data.priority || "medium";
    el.priorityRadios.forEach(function (radio) {
      radio.checked = radio.value === priority;
    });

    el.subtaskInput.value = "";
    renderSubtasks();
    syncFilterOptions();
    openModal("editor-modal");
    window.requestAnimationFrame(function () {
      if (el.editTitle) {
        el.editTitle.focus();
        el.editTitle.select();
      }
    });
  }

  function renderSubtasks() {
    el.subtaskList.textContent = "";
    editor.subtasks.forEach(function (subtask, index) {
      var checkbox = h("input", {
        type: "checkbox",
        "aria-label": "Mark subtask complete: " + subtask.title
      });
      checkbox.checked = subtask.done;
      checkbox.addEventListener("change", function () {
        subtask.done = checkbox.checked;
        renderSubtasks();
      });

      var remove = h(
        "button",
        {
          type: "button",
          class: "subtask__del",
          "aria-label": "Remove subtask: " + subtask.title,
          title: "Remove subtask"
        },
        icon("x")
      );
      remove.addEventListener("click", function () {
        editor.subtasks.splice(index, 1);
        renderSubtasks();
      });

      el.subtaskList.appendChild(
        h(
          "li",
          { class: "subtask" + (subtask.done ? " is-done" : "") },
          checkbox,
          h("span", { class: "subtask__text", text: subtask.title }),
          remove
        )
      );
    });

    var done = editor.subtasks.filter(function (s) { return s.done; }).length;
    el.subtaskProgress.textContent = editor.subtasks.length
      ? done + " of " + editor.subtasks.length + " done"
      : "";
  }

  function addSubtask() {
    var value = U.cleanText(el.subtaskInput.value, 160);
    if (!value) return;
    editor.subtasks.push({ id: U.uid(), title: value, done: false });
    el.subtaskInput.value = "";
    renderSubtasks();
    el.subtaskInput.focus();
  }

  function parseTags(value) {
    var seen = Object.create(null);
    var tags = [];
    String(value || "").split(",").forEach(function (part) {
      var tag = U.cleanText(part, 24);
      var key = tag.toLowerCase();
      if (!tag || seen[key] || tags.length >= 8) return;
      seen[key] = true;
      tags.push(tag);
    });
    return tags;
  }

  function saveEditor(event) {
    if (event) event.preventDefault();
    var title = U.cleanText(el.editTitle.value, 200);
    if (!title) {
      el.editTitle.setAttribute("aria-invalid", "true");
      el.editTitleError.hidden = false;
      el.editTitle.focus();
      return;
    }
    el.editTitle.removeAttribute("aria-invalid");
    el.editTitleError.hidden = true;

    var due = el.editDue.value;
    if (due && !U.isValidDateKey(due)) {
      toast("That due date doesn't look right.", { type: "danger" });
      el.editDue.focus();
      return;
    }

    var reminder = el.editReminder.value;
    if (reminder && !U.isValidDateTime(reminder)) {
      toast("That reminder time doesn't look right.", { type: "danger" });
      el.editReminder.focus();
      return;
    }

    var priorityRadio = el.priorityRadios.filter(function (r) { return r.checked; })[0];
    var payload = {
      title: title,
      notes: U.cleanMultiline(el.editNotes.value, 2000),
      priority: priorityRadio ? priorityRadio.value : "medium",
      due: due,
      reminder: reminder,
      repeat: el.editRepeat.value,
      category: U.cleanText(el.editCategory.value, 32),
      tags: parseTags(el.editTags.value),
      important: el.editImportant.checked,
      subtasks: editor.subtasks.map(function (s) {
        return { id: s.id, title: s.title, done: s.done };
      })
    };

    if (editor.mode === "create") {
      var created = S.addTask(payload);
      if (!created) {
        toast("That task couldn't be added.", { type: "danger" });
        return;
      }
      closeModal("editor-modal");
      toast("Task created.", { type: "success" });
      window.requestAnimationFrame(function () {
        if (!el.viewTasks.hidden) el.newTask.focus();
        else el.btnNew.focus();
      });
    } else {
      var editedId = editor.id;
      var updated = S.updateTask(editor.id, payload);
      if (!updated) {
        toast("That task couldn't be updated.", { type: "danger" });
        return;
      }
      closeModal("editor-modal");
      toast("Task updated.", { type: "success" });
      window.requestAnimationFrame(function () {
        if (focusTask(editedId, ".task__title")) return;
        if (!el.viewTasks.hidden) el.newTask.focus();
        else el.btnNew.focus();
      });
    }
  }

  /* ------------------------------------------------------------------ modal */
  function openModal(id) {
    var modal = $(id);
    if (!modal || !modal.hidden) return;
    if (document.body.classList.contains("nav-open")) closeNav();

    modalStack.forEach(function (open) {
      var panel = open.querySelector(".modal__panel");
      if (panel) panel.setAttribute("inert", "");
    });

    modal.__returnFocus = document.activeElement;
    modal.hidden = false;
    modalStack.push(modal);
    document.body.classList.add("modal-open");

    window.requestAnimationFrame(function () {
      var target = modal.querySelector("[data-autofocus]") ||
        modal.querySelector(".modal__panel input:not([type='file']), .modal__panel select, .modal__panel textarea, .modal__panel button");
      if (target) target.focus();
    });
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal || modal.hidden) return;

    modal.hidden = true;
    var index = modalStack.indexOf(modal);
    if (index > -1) modalStack.splice(index, 1);

    var top = modalStack[modalStack.length - 1];
    if (top) {
      var panel = top.querySelector(".modal__panel");
      if (panel) panel.removeAttribute("inert");
    } else {
      document.body.classList.remove("modal-open");
    }

    if (id === "confirm-modal" && confirmResolver) {
      var resolver = confirmResolver;
      confirmResolver = null;
      resolver(false);
    }
    if (id === "prompt-modal") promptSubmit = null;

    if (modal.__returnFocus && typeof modal.__returnFocus.focus === "function") {
      try { modal.__returnFocus.focus(); } catch (err) { /* ignore */ }
    }
    modal.__returnFocus = null;
  }

  function trapFocus(event, modal) {
    var panel = modal.querySelector(".modal__panel");
    if (!panel) return;
    var focusables = Array.prototype.slice.call(
      panel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter(function (node) {
      return node.offsetParent !== null || node === document.activeElement;
    });
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function openConfirm(options, callback) {
    confirmResolver = callback;
    fill(el.confirmTitle, options.title || "Are you sure?");
    fill(el.confirmMessage, options.message || "This action can be undone straight after.");
    fill(el.confirmOk, options.confirmLabel || "Confirm");
    el.confirmOk.className = "btn " + (options.danger === false ? "btn--primary" : "btn--danger");
    openModal("confirm-modal");
  }

  function finishConfirm(value) {
    var callback = confirmResolver;
    confirmResolver = null;
    closeModal("confirm-modal");
    if (callback) callback(value);
  }

  function openPrompt(options, callback) {
    promptSubmit = callback;
    fill(el.promptTitle, options.title || "New category");
    fill(el.promptMessage, options.message || "");
    el.promptInput.value = options.value || "";
    el.promptInput.placeholder = options.placeholder || "";
    el.promptError.hidden = true;
    el.promptInput.removeAttribute("aria-invalid");
    openModal("prompt-modal");
    window.requestAnimationFrame(function () {
      el.promptInput.focus();
      el.promptInput.select();
    });
  }

  function submitPrompt() {
    var value = U.cleanText(el.promptInput.value, 32);
    if (!value) {
      el.promptInput.setAttribute("aria-invalid", "true");
      el.promptError.hidden = false;
      el.promptInput.focus();
      return;
    }
    var callback = promptSubmit;
    promptSubmit = null;
    closeModal("prompt-modal");
    if (callback) callback(value);
  }

  /* ----------------------------------------------------------------- toasts */
  function toast(message, options) {
    options = options || {};
    var node = h("div", { class: "toast toast--" + (options.type || "info"), role: "status" });
    node.appendChild(h("span", { class: "toast__dot", "aria-hidden": "true" }));
    node.appendChild(h("span", { class: "toast__msg", text: message }));

    var timer = 0;
    function dismiss() {
      window.clearTimeout(timer);
      node.classList.add("is-out");
      window.setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 180);
    }

    if (options.actionLabel) {
      var action = h("button", {
        type: "button",
        class: "toast__action",
        text: options.actionLabel
      });
      action.addEventListener("click", function () {
        dismiss();
        if (options.onAction) options.onAction();
      });
      node.appendChild(action);
    }

    el.toastStack.appendChild(node);
    while (el.toastStack.children.length > 3) {
      el.toastStack.removeChild(el.toastStack.firstChild);
    }
    timer = window.setTimeout(dismiss, options.actionLabel ? 6500 : 3200);
  }

  function updateBanner() {
    var problem = S.saveError();
    if (el.storageBanner) el.storageBanner.hidden = !problem;
    if (problem) fill(el.bannerText, problem);
  }

  /* --------------------------------------------------------------- deletes */
  function nextFocusAfter(ids) {
    var remove = Object.create(null);
    ids.forEach(function (id) { remove[id] = true; });
    var index = lastRenderList.findIndex(function (t) { return remove[t.id]; });
    if (index === -1) return null;
    var i;
    for (i = index + 1; i < lastRenderList.length; i += 1) {
      if (!remove[lastRenderList[i].id]) return lastRenderList[i].id;
    }
    for (i = index - 1; i >= 0; i -= 1) {
      if (!remove[lastRenderList[i].id]) return lastRenderList[i].id;
    }
    return null;
  }

  function removeTasks(ids) {
    if (!ids.length) return;
    var snapshot = S.snapshot();
    var nextId = nextFocusAfter(ids);
    var count = S.deleteMany(ids);
    if (!count) return;
    selected.clear();
    render();
    if (nextId) focusTask(nextId, ".task__title");
    else if (!el.viewTasks.hidden) el.newTask.focus();
    toast(countLabel(count, "task") + " deleted.", {
      type: "danger",
      actionLabel: "Undo",
      onAction: function () { S.restore(snapshot); }
    });
  }

  function confirmDelete(ids) {
    var tasks = ids.map(function (id) { return S.byId(id); }).filter(Boolean);
    if (!tasks.length) return;
    var message;
    if (tasks.length === 1) {
      message = "\u201c" + U.truncate(tasks[0].title, 90) + "\u201d will be removed. You can undo straight after.";
    } else {
      message = countLabel(tasks.length, "task") + " will be removed. You can undo straight after.";
    }
    openConfirm(
      {
        title: tasks.length === 1 ? "Delete this task?" : "Delete " + tasks.length + " tasks?",
        message: message,
        confirmLabel: "Delete",
        danger: true
      },
      function (ok) {
        if (ok) removeTasks(tasks.map(function (t) { return t.id; }));
      }
    );
  }

  /* ---------------------------------------------------------------- quick add */
  function quickAdd(event) {
    if (event) event.preventDefault();
    var title = U.cleanText(el.newTask.value, 200);
    if (!title) {
      el.newTask.setAttribute("aria-invalid", "true");
      el.newTask.focus();
      window.setTimeout(function () {
        el.newTask.removeAttribute("aria-invalid");
      }, 900);
      return;
    }

    var now = Date.now();
    if (lastAdd.title === title.toLowerCase() && now - lastAdd.at < 1500) {
      return;
    }
    lastAdd = { title: title.toLowerCase(), at: now };

    var created = S.addTask({
      title: title,
      priority: el.newPriority.value,
      due: el.newDue.value,
      category: el.newCategory.value,
      repeat: el.newRepeat.value
    });

    if (!created) return;
    el.newTask.value = "";
    el.newTask.focus();

    var visible = S.query(ui.view, ui).some(function (t) { return t.id === created.id; });
    if (!visible) {
      toast("Task added — open All tasks to see it.", {
        type: "info",
        actionLabel: "View",
        onAction: function () { navigate("all"); }
      });
    }
  }

  /* ------------------------------------------------------------ bulk actions */
  function renderBulk() {
    var ids = selectedIds();
    if (!ids.length) {
      el.bulkbar.hidden = true;
      return;
    }
    el.bulkbar.hidden = false;
    fill(el.bulkCount, String(ids.length));
  }

  function bulkSetDone(done) {
    var ids = selectedIds();
    if (!ids.length) return;
    var snapshot = S.snapshot();
    var changed = S.setDoneMany(ids, done);
    selected.clear();
    render();
    if (changed) {
      toast(countLabel(changed, "task") + (done ? " completed." : " reopened."), {
        type: "success",
        actionLabel: "Undo",
        onAction: function () { S.restore(snapshot); }
      });
    }
    window.requestAnimationFrame(function () {
      var first = el.taskList.querySelector(".task__title");
      if (first) first.focus();
      else if (!el.viewTasks.hidden) el.newTask.focus();
      else el.btnNew.focus();
    });
  }

  function selectAllVisible() {
    var ids = lastRenderList.map(function (t) { return t.id; });
    if (!ids.length) return;
    var allSelected = ids.every(function (id) { return selected.has(id); });
    if (allSelected) ids.forEach(function (id) { selected.delete(id); });
    else ids.forEach(function (id) { selected.add(id); });
    render();
  }

  /* --------------------------------------------------------------- category */
  function createCategory() {
    openPrompt(
      {
        title: "New category",
        message: "Group related tasks together. You can also type a new category while editing a task.",
        placeholder: "e.g. Personal"
      },
      function (name) {
        var exists = S.categoryList().some(function (cat) {
          return cat.name.toLowerCase() === name.toLowerCase();
        });
        var canonical = S.addCategory(name);
        if (!canonical) return;
        toast(exists ? "That category already exists." : "Category \u201c" + canonical + "\u201d created.", {
          type: exists ? "info" : "success"
        });
      }
    );
  }

  /* ------------------------------------------------------------- data modal */
  function dataSummaryText() {
    var counts = S.counts();
    return counts.total + " task" + (counts.total === 1 ? "" : "s") + " · " +
      S.categoryList().length + " categor" + (S.categoryList().length === 1 ? "y" : "ies") +
      " · stored in this browser";
  }

  function updateNotificationUi() {
    var settings = S.settings();
    var supported = "Notification" in window;
    var permission = supported ? window.Notification.permission : "denied";

    if (!supported) {
      fill(el.notifyStatus, "This browser doesn't support notifications.");
      el.btnNotifications.disabled = true;
      el.btnNotifications.textContent = "Not supported";
    } else if (permission === "denied") {
      fill(el.notifyStatus, "Blocked in this browser's site settings.");
      el.btnNotifications.disabled = true;
      el.btnNotifications.textContent = "Blocked";
    } else if (settings.notifications && permission === "granted") {
      fill(el.notifyStatus, "On — while Flow is open.");
      el.btnNotifications.disabled = false;
      el.btnNotifications.textContent = "Turn off";
    } else {
      fill(el.notifyStatus, "Notifications are off.");
      el.btnNotifications.disabled = false;
      el.btnNotifications.textContent = "Enable notifications";
    }
  }

  function openDataModal() {
    fill(el.dataSummary, dataSummaryText());
    updateNotificationUi();
    openModal("data-modal");
    window.requestAnimationFrame(function () {
      var first = el.dataModal.querySelector(".modal__panel .btn");
      if (first) first.focus();
    });
  }

  function toggleNotifications() {
    var settings = S.settings();
    if (!("Notification" in window)) {
      toast("Notifications aren't supported in this browser.", { type: "danger" });
      return;
    }
    if (settings.notifications) {
      S.setNotifications(false);
      updateNotificationUi();
      toast("Browser notifications turned off.");
      return;
    }
    if (window.Notification.permission === "denied") {
      toast("Notifications are blocked in your browser settings.", { type: "danger" });
      return;
    }
    window.Notification.requestPermission().then(function (permission) {
      if (permission === "granted") {
        S.setNotifications(true);
        updateNotificationUi();
        try {
          new window.Notification("Reminders are on", {
            body: "Flow will alert you while this page is open."
          });
        } catch (err) { /* notification display can fail silently */ }
        toast("Browser notifications enabled.", { type: "success" });
      } else {
        S.setNotifications(false);
        updateNotificationUi();
        toast("Notifications weren't enabled.", { type: "info" });
      }
    }).catch(function () {
      toast("Couldn't request notification permission.", { type: "danger" });
    });
  }

  function exportData() {
    var payload = S.exportPayload();
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "flow-backup-" + U.todayKey() + ".json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast("Backup downloaded — " + countLabel(payload.tasks.length, "task") + ".", {
      type: "success"
    });
  }

  function importData(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("That file is too large to import (maximum 5 MB).", { type: "danger" });
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch (err) {
        toast("That file isn't valid JSON.", { type: "danger" });
        return;
      }

      var tasks = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.tasks) ? parsed.tasks : null;

      if (!tasks) {
        toast("That doesn't look like a Flow backup.", { type: "danger" });
        return;
      }

      var meta = !Array.isArray(parsed) ? parsed : null;
      var result = S.mergeImport(tasks, meta);
      closeModal("data-modal");
      render();
      if (result.added) {
        toast("Imported " + countLabel(result.added, "task") +
          (result.skipped ? " · " + result.skipped + " skipped" : "") + ".", {
          type: "success",
          actionLabel: "View all",
          onAction: function () { navigate("all"); }
        });
      } else {
        toast(result.skipped ? "Nothing new to import — those tasks are already here." : "No tasks found in that backup.", {
          type: "info"
        });
      }
    };
    reader.onerror = function () {
      toast("That file couldn't be read.", { type: "danger" });
    };
    reader.readAsText(file);
  }

  function clearEverything() {
    var counts = S.counts();
    if (!counts.total) {
      toast("There's nothing to delete.", { type: "info" });
      return;
    }
    openConfirm(
      {
        title: "Delete all tasks?",
        message: "All " + counts.total + " tasks and every category will be removed from this browser. You can undo straight after.",
        confirmLabel: "Delete everything",
        danger: true
      },
      function (ok) {
        if (!ok) return;
        var snapshot = S.snapshot();
        S.clearAll();
        selected.clear();
        closeModal("data-modal");
        render();
        toast("All tasks deleted.", {
          type: "danger",
          actionLabel: "Undo",
          onAction: function () { S.restore(snapshot); }
        });
      }
    );
  }

  /* --------------------------------------------------------------- reminders */
  function checkReminders() {
    var due = S.dueReminders(Date.now()).slice(0, 3);
    if (!due.length) return;
    due.forEach(function (task) {
      S.markReminded(task.id);
      toast("Reminder: " + U.truncate(task.title, 64), {
        type: "info",
        actionLabel: "Open",
        onAction: function () { openEditor(task.id); }
      });
      if (S.settings().notifications && "Notification" in window &&
        window.Notification.permission === "granted") {
        try {
          new window.Notification("Task reminder", {
            body: task.title,
            tag: task.id
          });
        } catch (err) { /* ignore */ }
      }
    });
  }

  /* ------------------------------------------------------------ keyboard nav */
  function moveByKeyboard(id, delta) {
    if (ui.sort !== "manual") {
      ui.sort = "manual";
      U.lsSet(SORT_KEY, ui.sort);
      toast("Manual order enabled — drop tasks where you want them.");
    }
    var ids = lastRenderList.map(function (t) { return t.id; });
    var from = ids.indexOf(id);
    var to = from + delta;
    if (from === -1 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    S.reorder(ids);
    window.requestAnimationFrame(function () { focusTask(id, ".task__grip"); });
  }

  function toggleFromList(id) {
    var nextId = nextFocusAfter([id]);
    var result = S.toggleDone(id);
    if (result && result.next) {
      toast("Next occurrence scheduled for " + U.shortDate(result.next.due) + ".", {
        type: "success"
      });
    }
    window.requestAnimationFrame(function () {
      if (focusTask(id, ".task__check")) return;
      if (nextId && focusTask(nextId, ".task__title")) return;
      if (!el.viewTasks.hidden) el.newTask.focus();
    });
  }

  function isTypingTarget(target) {
    if (!target) return false;
    var tag = (target.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
  }

  function starTask(id) {
    var nextId = nextFocusAfter([id]);
    S.setImportant(id);
    window.requestAnimationFrame(function () {
      if (focusTask(id, ".act--star")) return;
      if (nextId && focusTask(nextId, ".task__title")) return;
      if (!el.viewTasks.hidden) el.newTask.focus();
    });
  }

  /* ----------------------------------------------------------------- events */
  function bindEvents() {
    el.menuBtn.addEventListener("click", openNav);
    el.navClose.addEventListener("click", closeNav);
    el.scrim.addEventListener("click", closeNav);

    el.navLinks.forEach(function (link) {
      link.addEventListener("click", function (event) {
        event.preventDefault();
        navigate(link.dataset.view);
      });
    });

    var brand = document.querySelector(".brand");
    if (brand) {
      brand.addEventListener("click", function (event) {
        event.preventDefault();
        navigate("dashboard");
      });
    }

    el.themeToggle.addEventListener("click", cycleTheme);
    el.btnData.addEventListener("click", openDataModal);
    el.btnShortcuts.addEventListener("click", function () { openModal("shortcuts-modal"); });
    el.btnHelp.addEventListener("click", function () { openModal("shortcuts-modal"); });
    el.btnAddCategory.addEventListener("click", createCategory);
    el.btnNew.addEventListener("click", function () { openEditor(null); });

    var runSearch = U.debounce(function () {
      ui.search = el.search.value;
      if (ui.view === "dashboard" && ui.search) {
        ui.view = "all";
        resetFilters();
        if (window.location.hash !== "#/all") {
          try { window.history.replaceState(null, "", "#/all"); }
          catch (err) { window.location.hash = "#/all"; }
        }
      }
      render();
    }, 110);

    el.search.addEventListener("input", function () {
      el.searchClear.hidden = !el.search.value;
      runSearch();
    });

    el.search.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (el.search.value) {
          el.search.value = "";
          ui.search = "";
          el.searchClear.hidden = true;
          render();
        } else {
          el.search.blur();
        }
      }
    });

    el.searchClear.addEventListener("click", function () {
      el.search.value = "";
      ui.search = "";
      el.searchClear.hidden = true;
      render();
      el.search.focus();
    });

    [el.filterStatus, el.filterPriority, el.filterDue, el.filterCategory, el.filterTag].forEach(function (select) {
      select.addEventListener("change", function () {
        ui.status = el.filterStatus.value;
        ui.priority = el.filterPriority.value;
        ui.due = el.filterDue.value;
        ui.category = el.filterCategory.value;
        ui.tag = el.filterTag.value;
        render();
      });
    });

    el.sortSelect.addEventListener("change", function () {
      ui.sort = el.sortSelect.value;
      U.lsSet(SORT_KEY, ui.sort);
      render();
      if (ui.sort === "manual") {
        toast("Manual order — drag tasks or use Shift + \u2191/\u2193.", { type: "info" });
      }
    });

    el.clearFilters.addEventListener("click", function () {
      resetFilters();
      ui.search = "";
      el.search.value = "";
      el.searchClear.hidden = true;
      render();
    });

    el.btnSelectAll.addEventListener("click", selectAllVisible);

    el.composer.addEventListener("submit", quickAdd);
    el.newPriority.addEventListener("change", function () {
      el.composerPrioDot.className = "dot dot--" + el.newPriority.value;
    });

    el.emptyAction.addEventListener("click", function () {
      if (activeFilterCount() > 0) {
        resetFilters();
        ui.search = "";
        el.search.value = "";
        el.searchClear.hidden = true;
        render();
      } else {
        el.newTask.focus();
      }
    });

    el.taskList.addEventListener("click", function (event) {
      var actionEl = event.target.closest("[data-action]");
      if (!actionEl || !el.taskList.contains(actionEl)) return;
      var row = actionEl.closest(".task");
      if (!row) return;
      var id = row.dataset.id;
      var task = S.byId(id);
      if (!task) return;

      switch (actionEl.dataset.action) {
        case "toggle":
          toggleFromList(id);
          break;
        case "edit":
          openEditor(id);
          break;
        case "star":
          starTask(id);
          break;
        case "select":
          toggleSelect(id);
          break;
        case "delete":
          confirmDelete([id]);
          break;
        case "tag":
          openTag(actionEl.dataset.tag || "");
          break;
        case "category":
          openCategory(actionEl.dataset.category || "");
          break;
        default:
          break;
      }
    });

    el.bulkComplete.addEventListener("click", function () { bulkSetDone(true); });
    el.bulkReopen.addEventListener("click", function () { bulkSetDone(false); });
    el.bulkCancel.addEventListener("click", function () {
      selected.clear();
      render();
    });
    el.bulkDelete.addEventListener("click", function () { confirmDelete(selectedIds()); });

    el.editorForm.addEventListener("submit", saveEditor);
    el.editDelete.addEventListener("click", function () {
      if (editor.mode !== "edit") return;
      var id = editor.id;
      var task = S.byId(id);
      if (!task) {
        closeModal("editor-modal");
        return;
      }
      openConfirm(
        {
          title: "Delete this task?",
          message: "\u201c" + U.truncate(task.title, 90) + "\u201d will be removed. You can undo straight after.",
          confirmLabel: "Delete",
          danger: true
        },
        function (ok) {
          if (!ok) return;
          closeModal("editor-modal");
          removeTasks([id]);
        }
      );
    });

    el.editDuplicate.addEventListener("click", function () {
      if (editor.mode !== "edit" || !editor.id) return;
      var copy = S.duplicateTask(editor.id);
      closeModal("editor-modal");
      if (copy) {
        toast("Task duplicated.", {
          type: "success",
          actionLabel: "Edit copy",
          onAction: function () { openEditor(copy.id); }
        });
      }
    });

    el.editTitle.addEventListener("input", function () {
      if (el.editTitle.value.trim()) {
        el.editTitle.removeAttribute("aria-invalid");
        el.editTitleError.hidden = true;
      }
    });

    el.subtaskAdd.addEventListener("click", addSubtask);
    el.subtaskInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        addSubtask();
      }
    });

    document.addEventListener("click", function (event) {
      var closer = event.target.closest("[data-close]");
      if (!closer) return;
      event.preventDefault();
      closeModal(closer.dataset.close);
    });

    el.confirmCancel.addEventListener("click", function () { finishConfirm(false); });
    el.confirmOk.addEventListener("click", function () { finishConfirm(true); });

    el.promptCancel.addEventListener("click", function () { closeModal("prompt-modal"); });
    el.promptOk.addEventListener("click", submitPrompt);
    el.promptInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        submitPrompt();
      }
    });
    el.promptInput.addEventListener("input", function () {
      el.promptInput.removeAttribute("aria-invalid");
      el.promptError.hidden = true;
    });

    el.btnNotifications.addEventListener("click", toggleNotifications);
    el.btnExport.addEventListener("click", exportData);
    el.importFile.addEventListener("change", function () {
      var file = el.importFile.files && el.importFile.files[0];
      el.importFile.value = "";
      if (file) importData(file);
    });
    el.btnClearAll.addEventListener("click", clearEverything);
    el.bannerExport.addEventListener("click", exportData);
    el.bannerClose.addEventListener("click", function () {
      el.storageBanner.hidden = true;
    });

    el.viewDashboard.addEventListener("click", function (event) {
      var nav = event.target.closest("[data-nav]");
      if (nav) navigate(nav.dataset.nav);
    });

    el.dashOpenToday.addEventListener("click", function () { navigate("today"); });
    el.dashOpenAll.addEventListener("click", function () { navigate("all"); });

    window.addEventListener("hashchange", function () {
      var view = parseHash();
      if (view !== ui.view) {
        ui.view = view;
        resetFilters();
      }
      closeNav();
      render();
      window.scrollTo({ top: 0, behavior: U.prefersReducedMotion() ? "auto" : "smooth" });
      focusViewTitle();
    });

    window.addEventListener("scroll", function () {
      var topbar = document.querySelector(".topbar");
      if (topbar) topbar.classList.toggle("is-stuck", window.scrollY > 4);
    }, { passive: true });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 1023) closeNav();
      else syncNavInert();
    }, { passive: true });

    window.addEventListener("storage", function (event) {
      if (event.key === "flow.data.v3" || event.key === null) S.reload();
      if (event.key === THEME_KEY) applyTheme();
    });

    document.addEventListener("keydown", function (event) {
      if (modalStack.length) {
        var top = modalStack[modalStack.length - 1];
        if (event.key === "Tab") {
          trapFocus(event, top);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          closeModal(top.id);
          return;
        }
        return;
      }

      if (event.key === "Escape") {
        if (document.body.classList.contains("nav-open")) {
          event.preventDefault();
          closeNav();
          return;
        }
        if (selected.size) {
          selected.clear();
          render();
          return;
        }
        if (el.search.value) {
          el.search.value = "";
          ui.search = "";
          render();
          return;
        }
        return;
      }

      if (isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "/") {
        event.preventDefault();
        el.search.focus();
        el.search.select();
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        openModal("shortcuts-modal");
        return;
      }

      var key = event.key.toLowerCase();

      if (key === "n") {
        event.preventDefault();
        openEditor(null);
        return;
      }
      if (key === "t") {
        event.preventDefault();
        cycleTheme();
        return;
      }

      var viewKeys = ["1", "2", "3", "4", "5", "6", "7"];
      if (viewKeys.indexOf(event.key) > -1) {
        event.preventDefault();
        navigate(["dashboard", "today", "upcoming", "all", "important", "completed", "overdue"][Number(event.key) - 1]);
        return;
      }

      var active = document.activeElement;
      var row = active && active.closest ? active.closest(".task") : null;
      var rows = Array.prototype.slice.call(el.taskList.querySelectorAll(".task"));

      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && row) {
        event.preventDefault();
        var delta = event.key === "ArrowDown" ? 1 : -1;
        if (event.shiftKey && ui.sort === "manual") {
          moveByKeyboard(row.dataset.id, delta);
          return;
        }
        var index = rows.indexOf(row);
        var next = rows[index + delta];
        if (next) {
          var nextTitle = next.querySelector(".task__title");
          if (nextTitle) nextTitle.focus();
        }
        return;
      }

      if (!row) return;
      var id = row.dataset.id;

      if (key === "e") {
        event.preventDefault();
        openEditor(id);
        return;
      }
      if (key === "s") {
        event.preventDefault();
        starTask(id);
        return;
      }
      if (key === "x") {
        event.preventDefault();
        toggleSelect(id);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        confirmDelete([id]);
        return;
      }
      if (event.key === " " && active.classList && active.classList.contains("task__title")) {
        event.preventDefault();
        toggleFromList(id);
      }
    });

    if (window.matchMedia) {
      var query = window.matchMedia("(prefers-color-scheme: dark)");
      var onChange = function () {
        if (themePref() === "system") applyTheme();
      };
      if (typeof query.addEventListener === "function") query.addEventListener("change", onChange);
      else if (typeof query.addListener === "function") query.addListener(onChange);
    }
  }

  /* ------------------------------------------------------------------- init */
  function init() {
    cacheElements();
    S.init();

    ui.view = parseHash();
    var savedSort = U.lsGet(SORT_KEY);
    if (["smart", "due", "priority", "created", "alpha", "manual"].indexOf(savedSort) > -1) {
      ui.sort = savedSort;
    }

    if (!window.location.hash) {
      try { window.history.replaceState(null, "", "#/dashboard"); }
      catch (err) { window.location.hash = "#/dashboard"; }
    }

    applyTheme();
    syncNavInert();
    bindEvents();
    S.subscribe(function () { render(); });
    render();
    checkReminders();
    window.setInterval(checkReminders, 30000);
  }

  init();
})();
