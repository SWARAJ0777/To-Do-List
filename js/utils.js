/* ==========================================================================
   Flow — shared utilities
   Dates, formatting, safe DOM helpers and small primitives. No user content
   is ever injected as HTML: every helper writes strings through textContent.
   ========================================================================== */
(function () {
  "use strict";

  var Flow = window.Flow || (window.Flow = {});
  var MS_DAY = 86400000;
  var SVG_NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------ text */
  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function cleanText(value, max) {
    if (typeof value !== "string") return "";
    var out = value.replace(/\s+/g, " ").trim();
    return max ? out.slice(0, max) : out;
  }

  function cleanMultiline(value, max) {
    if (typeof value !== "string") return "";
    var out = value.replace(/\r\n?/g, "\n").trim();
    return max ? out.slice(0, max) : out;
  }

  function truncate(value, max) {
    if (typeof value !== "string") return "";
    return value.length > max ? value.slice(0, max - 1).trimEnd() + "\u2026" : value;
  }

  /* ----------------------------------------------------------------- dates */
  function dateToKey(d) {
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
    );
  }

  function todayKey(d) {
    return dateToKey(d || new Date());
  }

  function keyToDate(key) {
    var parts = key.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDays(key, count) {
    var d = keyToDate(key);
    d.setDate(d.getDate() + count);
    return dateToKey(d);
  }

  /** Whole days from `from` to `to` (both YYYY-MM-DD). */
  function daysBetween(from, to) {
    return Math.round((keyToDate(to) - keyToDate(from)) / MS_DAY);
  }

  function isValidDateKey(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var d = keyToDate(value);
    return dateToKey(d) === value;
  }

  function isValidDateTime(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return false;
    var d = new Date(value);
    return !isNaN(d.getTime());
  }

  /** Milliseconds → local "YYYY-MM-DDTHH:mm" for datetime-local inputs. */
  function toDateTimeInput(ts) {
    var d = new Date(ts);
    return (
      dateToKey(d) +
      "T" + pad(d.getHours()) + ":" + pad(d.getMinutes())
    );
  }

  /** Local datetime-local value → epoch ms (0 when empty/invalid). */
  function fromDateTimeInput(value) {
    if (!value) return 0;
    var d = new Date(value);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }

  function shortDate(key) {
    try {
      return keyToDate(key).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short"
      });
    } catch (err) {
      return key;
    }
  }

  function longDate(d) {
    try {
      return (d || new Date()).toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long"
      });
    } catch (err) {
      return "";
    }
  }

  function weekdayShort(key) {
    try {
      return keyToDate(key).toLocaleDateString(undefined, { weekday: "short" });
    } catch (err) {
      return "";
    }
  }

  /** Friendly date for a due date, plus a tone used for badge styling. */
  function dueInfo(task) {
    if (!task || !task.due) return { text: "", tone: "none" };
    if (task.done) return { text: shortDate(task.due), tone: "none" };
    var diff = daysBetween(todayKey(), task.due);
    if (diff === 0) return { text: "Today", tone: "today" };
    if (diff === 1) return { text: "Tomorrow", tone: "soon" };
    if (diff === -1) return { text: "Yesterday", tone: "overdue" };
    if (diff < 0) return { text: Math.abs(diff) + "d overdue", tone: "overdue" };
    if (diff <= 6) return { text: "In " + diff + " days", tone: "soon" };
    return { text: shortDate(task.due), tone: "none" };
  }

  function relativeTime(ts) {
    if (!ts) return "";
    var diff = Date.now() - ts;
    if (diff < 60000) return "just now";
    if (diff < 3600000) return Math.floor(diff / 60000) + " min ago";
    if (diff < 86400000) return Math.floor(diff / 3600000) + " h ago";
    var days = Math.floor(diff / MS_DAY);
    if (days === 1) return "yesterday";
    if (days < 7) return days + " days ago";
    return shortDate(dateToKey(new Date(ts)));
  }

  function greeting() {
    var hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  }

  /* --------------------------------------------------------------- storage */
  function lsGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }
  function lsSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (err) { return false; }
  }

  /* ------------------------------------------------------------------- DOM */
  function $(id) {
    return document.getElementById(id);
  }

  function icon(name, className) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon" + (className ? " " + className : ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#i-" + name);
    svg.appendChild(use);
    return svg;
  }

  function appendChild(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (c) { appendChild(parent, c); });
      return;
    }
    if (child.nodeType) {
      parent.appendChild(child);
      return;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }

  /**
   * Small hyperscript helper.
   * h("div", { class: "x", dataset: { id: 1 }, on: { click: fn } }, child…)
   */
  function h(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "class") {
          node.className = value;
        } else if (key === "text") {
          node.textContent = value;
        } else if (key === "dataset") {
          Object.keys(value).forEach(function (k) {
            if (value[k] !== null && value[k] !== undefined) node.dataset[k] = value[k];
          });
        } else if (key === "style") {
          Object.keys(value).forEach(function (k) {
            node.style.setProperty(k, value[k]);
          });
        } else if (key === "on") {
          Object.keys(value).forEach(function (evt) {
            node.addEventListener(evt, value[evt]);
          });
        } else if (value === true) {
          node.setAttribute(key, "");
        } else {
          node.setAttribute(key, String(value));
        }
      });
    }
    for (var i = 2; i < arguments.length; i += 1) appendChild(node, arguments[i]);
    return node;
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(String(value));
    }
    return String(value).replace(/["\\\]]/g, "\\$&");
  }

  function debounce(fn, wait) {
    var timer = 0;
    return function () {
      var args = arguments;
      var ctx = this;
      window.clearTimeout(timer);
      timer = window.setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  Flow.Utils = {
    MS_DAY: MS_DAY,
    uid: uid,
    pad: pad,
    cleanText: cleanText,
    cleanMultiline: cleanMultiline,
    truncate: truncate,
    dateToKey: dateToKey,
    todayKey: todayKey,
    keyToDate: keyToDate,
    addDays: addDays,
    daysBetween: daysBetween,
    isValidDateKey: isValidDateKey,
    isValidDateTime: isValidDateTime,
    toDateTimeInput: toDateTimeInput,
    fromDateTimeInput: fromDateTimeInput,
    shortDate: shortDate,
    longDate: longDate,
    weekdayShort: weekdayShort,
    dueInfo: dueInfo,
    relativeTime: relativeTime,
    greeting: greeting,
    lsGet: lsGet,
    lsSet: lsSet,
    $: $,
    icon: icon,
    h: h,
    cssEscape: cssEscape,
    debounce: debounce,
    clamp: clamp,
    prefersReducedMotion: prefersReducedMotion
  };
})();
