/* ==========================================================================
   Flow — lightweight SVG/CSS charts (no dependencies)
   ========================================================================== */
(function () {
  "use strict";

  var Flow = window.Flow;
  var U = Flow.Utils;
  var h = U.h;

  /** Update a donut chart built in HTML. */
  function donut(svg, percent, labelEl) {
    if (!svg) return;
    var pct = U.clamp(Math.round(percent || 0), 0, 100);
    var circle = svg.querySelector(".donut__fill");
    if (circle) {
      var r = Number(circle.getAttribute("r")) || 54;
      var circumference = 2 * Math.PI * r;
      circle.style.strokeDasharray = circumference.toFixed(2);
      circle.style.strokeDashoffset = (circumference * (1 - pct / 100)).toFixed(2);
    }
    if (labelEl) labelEl.textContent = pct + "%";
    svg.setAttribute("aria-label", pct + "% of all tasks completed");
  }

  /** Column chart of completed tasks for the last seven days. */
  function trend(container, series) {
    if (!container) return;
    container.textContent = "";
    var max = 0;
    series.forEach(function (day) { if (day.count > max) max = day.count; });

    var total = series.reduce(function (sum, day) { return sum + day.count; }, 0);
    container.setAttribute(
      "aria-label",
      "Completed tasks in the last seven days: " +
        series.map(function (d) { return d.label + " " + d.count; }).join(", ") +
        ". Total " + total + "."
    );

    series.forEach(function (day) {
      var pct = max ? Math.max(6, Math.round((day.count / max) * 100)) : 0;
      var fill = h("span", { class: "trend__fill" });
      fill.style.height = (day.count ? pct : 0) + "%";

      var track = h("span", { class: "trend__track" }, fill);
      var value = h("span", {
        class: "trend__value" + (day.count ? "" : " is-zero"),
        text: String(day.count)
      });
      var col = h(
        "div",
        {
          class: "trend__col" + (day.isToday ? " is-today" : ""),
          title: day.label + ": " + day.count + " completed"
        },
        value,
        track,
        h("span", { class: "trend__day", text: day.label })
      );
      container.appendChild(col);
    });

    if (!total) {
      container.appendChild(
        h("p", { class: "chart-note", text: "Complete a task to start the trend." })
      );
    }
  }

  Flow.Charts = { donut: donut, trend: trend };
})();
