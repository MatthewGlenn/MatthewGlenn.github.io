/* Field Guide data - one shared map-page script.
 *
 * The pins are already in the page: the builder writes one <circle class="pin"> per row whose coords name a
 * frame and fall inside it, so with no script the map is a static plate with a native tooltip per pin, and
 * the rows with no published position are still listed beneath it as plain HTML.
 *
 * This file adds the interactive half and reads assets/map.json - the page's own data file, written by
 * tools/build_site.py - for the panel's detail. Nothing is fetched from anywhere else, no map image is
 * loaded or drawn, and no pin is created here: the geometry is the page's, from the pack.
 */
(function () {
  "use strict";

  var MAP = null, loading = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function load() {
    if (MAP) return Promise.resolve(MAP);
    if (!loading) {
      loading = fetch("assets/map.json")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { MAP = j || null; loading = null; return MAP; })
        .catch(function () { loading = null; return null; });
    }
    return loading;
  }

  function find(id) {
    if (!MAP) return null;
    var frames = MAP.frames || [];
    for (var i = 0; i < frames.length; i++) {
      var pins = frames[i].pins || [];
      for (var k = 0; k < pins.length; k++) {
        if (pins[k].id === id) return { pin: pins[k], frame: frames[i] };
      }
    }
    return null;
  }

  function describe(circle, hit) {
    var pin = hit && hit.pin, frame = hit && hit.frame;
    var name = (pin && pin.name) || circle.getAttribute("aria-label") || "";
    var bits = [];
    if (pin && pin.area) bits.push(esc(pin.area));
    if (pin && pin.kind) bits.push(esc(pin.kind));
    if (pin && pin.region) bits.push(esc(pin.region));
    var x = pin ? pin.x : circle.getAttribute("cx");
    var y = pin ? pin.y : circle.getAttribute("cy");
    var items = (pin && pin.items) || [];
    var html = "<b>" + esc(name) + "</b>";
    if (bits.length) html += '<div class="mono">' + bits.join(" · ") + "</div>";
    html += '<div class="mono">x ' + esc(x) + ", y " + esc(y)
          + (frame ? " · " + esc(frame.mapId) : "")
          + " · " + esc((pin && pin.id) || circle.getAttribute("data-id")) + "</div>";
    html += "<div>" + (items.length ? esc(items.join(", "))
                                    : '<span class="pill">no gathering list recorded</span>') + "</div>";
    if (frame && frame.basis) html += '<div class="mono" style="margin-top:5px">' + esc(frame.basis) + "</div>";
    return html;
  }

  function setup(wrap) {
    var svg = wrap.querySelector("svg.plate");
    if (!svg) return;
    var stage = wrap.closest(".mapstage") || wrap;
    var panel = stage.querySelector(".mappanel");
    var box = (svg.getAttribute("viewBox") || "0 0 1 1").trim().split(/\s+/).map(Number);
    var base = { x: box[0], y: box[1], w: box[2], h: box[3] };
    var vb = { x: base.x, y: base.y, w: base.w, h: base.h };
    var MAX_ZOOM = 14;

    function apply() {
      svg.setAttribute("viewBox", [vb.x, vb.y, vb.w, vb.h].join(" "));
    }

    function clamp() {
      if (vb.w > base.w) { vb.w = base.w; vb.h = base.h; }
      var minW = base.w / MAX_ZOOM;
      if (vb.w < minW) { var k = minW / vb.w; vb.w *= k; vb.h *= k; }
      if (vb.x < base.x) vb.x = base.x;
      if (vb.y < base.y) vb.y = base.y;
      if (vb.x + vb.w > base.x + base.w) vb.x = base.x + base.w - vb.w;
      if (vb.y + vb.h > base.y + base.h) vb.y = base.y + base.h - vb.h;
    }

    function at(ev) {
      var p = svg.createSVGPoint();
      p.x = ev.clientX; p.y = ev.clientY;
      var m = svg.getScreenCTM();
      if (!m) return { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
      var u = p.matrixTransform(m.inverse());
      return { x: u.x, y: u.y };
    }

    function zoomAt(pt, factor) {
      var w2 = vb.w * factor, k = w2 / vb.w;
      vb.x = pt.x - (pt.x - vb.x) * k;
      vb.y = pt.y - (pt.y - vb.y) * k;
      vb.w = w2; vb.h = vb.h * k;
      clamp(); apply();
    }

    function reset() { vb = { x: base.x, y: base.y, w: base.w, h: base.h }; apply(); }

    // pan: drag anywhere on the plate. A drag that ends on a pin still selects that pin, which is what a
    // thumb expects; nothing about the pin's position changes.
    var drag = null;
    svg.addEventListener("pointerdown", function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      drag = { x: ev.clientX, y: ev.clientY, vx: vb.x, vy: vb.y };
      svg.classList.add("dragging");
      try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* not fatal: the drag still tracks */ }
    });
    svg.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      var r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return;
      vb.x = drag.vx - (ev.clientX - drag.x) * (vb.w / r.width);
      vb.y = drag.vy - (ev.clientY - drag.y) * (vb.h / r.height);
      clamp(); apply();
    });
    function stop() { drag = null; svg.classList.remove("dragging"); }
    svg.addEventListener("pointerup", stop);
    svg.addEventListener("pointercancel", stop);
    svg.addEventListener("dblclick", reset);
    svg.addEventListener("wheel", function (ev) {
      if (ev.ctrlKey || ev.metaKey) return;   // pinch/ctrl-wheel is the browser's zoom, not the plate's
      ev.preventDefault();
      zoomAt(at(ev), ev.deltaY < 0 ? 0.84 : 1 / 0.84);
    }, { passive: false });

    wrap.querySelectorAll("[data-zoom]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var how = btn.getAttribute("data-zoom");
        if (how === "reset") return reset();
        zoomAt({ x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 }, how === "in" ? 0.8 : 1.25);
      });
    });

    function select(circle) {
      svg.querySelectorAll("circle.pin.sel").forEach(function (c) { c.classList.remove("sel"); });
      circle.classList.add("sel");
      function paint() { if (panel) panel.innerHTML = describe(circle, find(circle.getAttribute("data-id"))); }
      paint();                       // the page's own attributes first, so hover never waits
      load().then(paint);            // then the frame's statement and the row's items from map.json
    }

    function bind(circle) {
      circle.addEventListener("mouseenter", function () { select(circle); });
      circle.addEventListener("focus", function () { select(circle); });
      circle.addEventListener("click", function (ev) { ev.stopPropagation(); select(circle); });
      circle.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select(circle); }
      });
    }

    svg.querySelectorAll("circle.pin").forEach(bind);

    // A pin's visible circle is a few screen pixels wide on a phone, so each pin also carries a
    // transparent hit circle (written by the builder). A tap on it selects the pin it belongs to; the
    // drawn circle stays the one element the rest of this file, and any test, knows about.
    svg.querySelectorAll("circle.pinhit").forEach(function (hit) {
      var id = hit.getAttribute("data-id");
      var pin = null;
      svg.querySelectorAll("circle.pin").forEach(function (c) {
        if (!pin && c.getAttribute("data-id") === id) pin = c;
      });
      if (!pin) return;
      hit.addEventListener("mouseenter", function () { select(pin); });
      hit.addEventListener("click", function (ev) { ev.stopPropagation(); select(pin); });
    });
    load();
  }

  // ---- the plate's two readings ---------------------------------------------------------------
  // Both layers are already in the page, so this is a switch and never a fetch: `?plate=` wins, then the
  // reader's last choice, then the reading the build shipped. The buttons are a debug affordance and stay
  // hidden until the URL asks for them with ?debug=1, because a shipped page should not invite a reader to
  // toggle something the owner has not chosen yet.
  var PLATE_KEY = "fg-plate";
  function plateParam(name) {
    try { return new URLSearchParams(window.location.search).get(name); } catch (e) { return null; }
  }
  function isMode(m) { return m === "map" || m === "schematic"; }
  function markPlate() {
    document.querySelectorAll("[data-plate-mode]").forEach(function (b) {
      var holder = b.closest ? b.closest(".platewrap") : null;
      var plate = holder ? holder.querySelector("svg.plate") : null;
      b.classList.toggle("on", !!plate && plate.getAttribute("data-plate") === b.getAttribute("data-plate-mode"));
    });
  }
  function setPlate(mode) {
    if (!isMode(mode)) return;
    document.querySelectorAll("svg.plate").forEach(function (s) { s.setAttribute("data-plate", mode); });
    markPlate();
    try { localStorage.setItem(PLATE_KEY, mode); } catch (e) { /* private mode: the switch still works */ }
  }
  var wanted = plateParam("plate");
  if (!isMode(wanted)) {
    try { wanted = localStorage.getItem(PLATE_KEY); } catch (e) { wanted = null; }
  }
  if (isMode(wanted)) setPlate(wanted); else markPlate();
  var plateDebug = plateParam("debug") === "1";
  document.querySelectorAll("[data-plate-mode]").forEach(function (b) {
    if (plateDebug) b.hidden = false;
    b.addEventListener("click", function () { setPlate(b.getAttribute("data-plate-mode")); });
  });

  document.querySelectorAll(".platewrap").forEach(setup);
})();
