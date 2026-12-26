/* Field Guide data - one shared table-page script.
 *
 * Every record kind's page is server-rendered: the rows are in the HTML before this file runs, so the
 * page reads with no script at all and this only adds two things:
 *
 *   1. search  - narrows the rows of `table.kindtable` on text already in the page (nothing is fetched);
 *   2. a deep link - `#character/fef-character-0001` or a bare `#fef-character-0001` opens that one row,
 *      which is what an issue links to. The kind prefix is accepted so a link can be written the same way
 *      the client-side browser writes its own (#recipe/pkp-recipe-0001).
 *
 * No network, no data source of its own: the pack on the page is the only source.
 */
(function () {
  "use strict";

  var table = document.querySelector("table.kindtable");
  if (!table) return;

  var rows = Array.prototype.slice.call(table.querySelectorAll("tbody tr"));
  var q = document.getElementById("q");
  var count = document.getElementById("count");
  var total = rows.length;

  function say(shown) {
    if (!count) return;
    count.textContent = shown === total ? total + " of " + total + " rows"
                                        : shown + " of " + total + " rows";
  }

  function filter() {
    var needle = (q && q.value ? q.value : "").trim().toLowerCase();
    var shown = 0;
    rows.forEach(function (row) {
      var hay = (row.textContent || "").toLowerCase();
      var hit = !needle || hay.indexOf(needle) !== -1;
      if (hit) shown++;
      row.classList.toggle("hidden", !hit);
    });
    say(shown);
  }

  function hashId() {
    var raw = (location.hash || "").replace(/^#/, "");
    try { raw = decodeURIComponent(raw); } catch (e) { /* a hash is not required to be valid encoding */ }
    if (!raw) return "";
    var slash = raw.indexOf("/");
    return slash === -1 ? raw : raw.slice(slash + 1);
  }

  function openRow() {
    rows.forEach(function (row) { row.classList.remove("hit"); });
    var id = hashId();
    if (!id) return;
    var row = document.getElementById(id);
    if (!row || rows.indexOf(row) === -1) return;
    row.classList.remove("hidden");
    row.classList.add("hit");
    if (q) q.value = "";
    filter();
    if (row.scrollIntoView) row.scrollIntoView({ block: "center" });
  }

  if (q) q.addEventListener("input", filter);
  window.addEventListener("hashchange", openRow);
  filter();
  openRow();
})();
