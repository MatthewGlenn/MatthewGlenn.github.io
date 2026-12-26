/* Field Guide data - browse. Vanilla, no dependencies, no network beyond the local data.json.
   Deep links: #recipe/<id>, #item/<id>, #event/<id>, #built, #materials. Search covers recipes,
   items, locations and events; every row can be reported with its id and current value pre-filled. */

let D = null, CFG = null, LABELS = null, ALL = {};

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const byId = (arr, id) => (arr || []).find(x => x.id === id);
const sprite = (kind, id) => `assets/${kind}/${id}.png`;
let HAVE = { items: [], recipes: [] };
const hasSprite = (kind, id) => (HAVE[kind] || []).indexOf(id) !== -1;
/* a thing with no sprite in the game renders a labelled plate, never a broken image */
const spriteImg = (kind, id, cls) =>
  hasSprite(kind, id)
    ? `<img src="${sprite(kind, id)}" alt="${esc(id)}" class="${cls || ''}">`
    : `<span class="pill ${cls || ''}" title="the game has no sprite for this">ANY</span>`;
const tba = (v) => (v === "TBA" || v == null || v === "") ? `<span class="pill">TBA</span>` : esc(v);

function reportLink(kind, rec) {
  const c = (CFG.contribute || {});
  const repo = ((CFG.publish || {}).repo || "TBA");
  const file = { recipe: "recipes.json", item: "items.json", event: "events.json" }[kind] || "";
  const body = (c.recordIssueBody || "")
    .replace("{id}", rec.id).replace("{file}", file)
    .replace("{current}", JSON.stringify(kind === "recipe"
        ? { name: rec.name, kind: rec.kind, tool: rec.tool, materials: (rec.materials || []).map(m => `${m.name} x${m.qty}`) }
        : { name: rec.name, areas: rec.areas || [], methods: rec.methods || [] }));
  const title = (c.recordIssueTitle || "[data] {id} - {problem}").replace("{id}", rec.id).replace("{problem}", "");
  if (repo && repo !== "TBA" && /^https?:/.test(repo)) {
    const url = repo.replace(/\/$/, "") + (c.issuePath || "/issues/new") + "?title=" +
      encodeURIComponent(title) + "&body=" + encodeURIComponent(body);
    return `<a class="src" href="${url}" target="_blank" rel="noopener">report this row</a>`;
  }
  return `<a class="src" href="contribute.html#${esc(rec.id)}">report this row</a>`;
}

function srcLine(rec) {
  const s = rec.source || [];
  if (!s.length) return `<span class="pill">no source recorded</span>`;
  return s.map(x => `<a class="src" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a> · ${esc(x.confidence)} · ${esc(x.retrieved)}`).join("<br>");
}

function areasOf(itemId, name) {
  const r = (D.itemLocations || {})[itemId];
  if (r && (r.areas || []).length) return { areas: r.areas, methods: r.methods || [], rec: r };
  const hit = (D.locations || []).filter(l => (l.items || []).includes(name)).map(l => l.name);
  return { areas: hit, methods: [], rec: null };
}

function recipeRow(r) {
  const arts = (r.materials || []).slice(0, 4).map(m => spriteImg("items", m.itemId, "ia")).join("");
  return `<div class="rowrec">
    ${spriteImg("recipes", r.id)}
    <div class="body">
      <a class="t" href="#recipe/${esc(r.id)}">${esc(r.name)}</a>
      <div class="mono" style="font-size:10px;color:var(--fg-dim)">${esc(r.kind || "TBA")} · ${esc(r.tool || "TBA")} · ${esc(r.id)}</div>
      <div style="display:flex;gap:4px;align-items:center;margin-top:3px">${arts}
        <span class="mono" style="font-size:10px">${(r.materials || []).length} materials</span></div>
    </div>
  </div>`;
}

function itemRow(i) {
  const a = areasOf(i.id, i.name);
  return `<div class="rowrec">
    ${spriteImg("items", i.id)}
    <div class="body">
      <a class="t" href="#item/${esc(i.id)}">${esc(i.name)}</a>
      <div class="mono" style="font-size:10px;color:var(--fg-dim)">${esc(i.category || "TBA")} · in ${(i.usedIn || []).length} recipes</div>
      <div style="font-size:12px">${a.areas.length ? esc(a.areas.slice(0, 4).join(", ")) : "no published location"}${a.methods.length ? " · " + esc(a.methods.join(", ")) : ""}</div>
    </div>
  </div>`;
}

function eventRow(e) {
  return `<div class="rowrec">
    <div class="body">
      <a class="t" href="#event/${esc(e.id)}">${esc(e.name)}</a>
      <div class="mono" style="font-size:10px;color:var(--fg-dim)">${esc(e.starts || "TBA")} → ${esc(e.ends || "TBA")} · repeats ${esc(e.repeats || "TBA")}</div>
      <div style="font-size:12px">${(e.rewards || []).length} rewards</div>
    </div>
  </div>`;
}

function renderDetail(hash) {
  const [kind, id] = hash.split("/");
  const box = document.getElementById("detail");
  const res = document.getElementById("results");
  if (!kind || !id) { box.style.display = "none"; res.classList.remove("hidden"); return; }
  let bodyHtml = "";
  if (kind === "recipe") {
    const r = byId(D.recipes, id); if (!r) return;
    const g = (D.gating || {})[id] || {};
    const mats = (r.materials || []).map(m => {
      const a = areasOf(m.itemId, m.name);
      return `<div class="rowrec">
        ${spriteImg("items", m.itemId)}
        <div class="body"><b style="font-size:14px">${esc(m.name)}</b>
        <div class="mono" style="font-size:10px">x${m.qty} · ${esc(m.itemId)}</div>
        <div style="font-size:12px">${a.areas.length ? "found in " + esc(a.areas.join(", ")) : "no published location"}${a.methods.length ? " · " + esc(a.methods.join(" · ")) : ""}</div></div>
      </div>`;
    }).join("");
    bodyHtml = `<div class="rowrec">
      ${spriteImg("recipes", r.id)}
      <div class="body"><h2 style="font-size:20px">${esc(r.name)}</h2>
      <div class="mono" style="font-size:11px">${esc(r.id)} · ${esc(r.kind || "TBA")} · station ${esc(r.tool || "TBA")}</div>
      <div>${reportLink("recipe", r)}</div></div></div>
      <h3 style="margin-top:10px">Gating</h3>
      <table><tbody>
      <tr><th>unlock</th><td>${tba(g.unlock)}</td></tr>
      <tr><th>prerequisite</th><td>${tba(g.prerequisite)}</td></tr>
      <tr><th>level</th><td>${tba(g.level)}</td></tr>
      </tbody></table>
      <h3>Materials</h3>${mats}
      ${r.effect ? `<p><b>Effect</b> ${esc(r.effect)}</p>` : ""}
      <h3>Sources</h3><p style="font-size:12px">${srcLine(r)}</p>`;
  } else if (kind === "item") {
    const i = byId(D.items, id); if (!i) return;
    const a = areasOf(i.id, i.name);
    const used = (i.usedIn || []).map(x => byId(D.recipes, x)).filter(Boolean)
      .map(r => `<a class="src" href="#recipe/${esc(r.id)}">${esc(r.name)}</a>`).join(", ");
    bodyHtml = `<div class="rowrec">
      ${spriteImg("items", i.id)}
      <div class="body"><h2 style="font-size:20px">${esc(i.name)}</h2>
      <div class="mono" style="font-size:11px">${esc(i.id)} · ${esc(i.category || "TBA")}</div>
      <div>${reportLink("item", i)}</div></div></div>
      <h3>Location</h3>
      <p>${a.areas.length ? "Found in " + esc(a.areas.join(", ")) : "No source publishes a location for this item."}</p>
      ${a.methods.length ? `<p><b>How</b> ${esc(a.methods.join(" · "))}</p>` : ""}
      ${a.rec && a.rec.notes ? `<p class="note">${esc(a.rec.notes)}</p>` : ""}
      <h3>Used in ${(i.usedIn || []).length} recipes</h3><p>${used}</p>
      <h3>Sources</h3><p style="font-size:12px">${srcLine(i)}</p>`;
  } else if (kind === "event") {
    const e = byId(D.events, id); if (!e) return;
    const rw = (e.rewards || []).map(x => `<tr><td>${esc(x.name)}</td><td>${tba(x.cost)}</td><td>${tba(x.currency)}</td></tr>`).join("");
    bodyHtml = `<h2 style="font-size:20px">${esc(e.name)}</h2>
      <div class="mono" style="font-size:11px">${esc(e.id)} · ${esc(e.starts)} → ${esc(e.ends)}</div>
      <div>${reportLink("event", e)}</div>
      <h3>Rewards</h3><table><thead><tr><th>Reward</th><th>Cost</th><th>Currency</th></tr></thead><tbody>${rw}</tbody></table>
      <h3>Sources</h3><p style="font-size:12px">${srcLine(e)}</p>`;
  } else return;
  box.innerHTML = bodyHtml;
  box.style.display = "";
  res.classList.add("hidden");
  box.insertAdjacentHTML("beforeend", `<p><a class="src" href="#">← back to the list</a></p>`);
}

function renderList() {
  const qEl = document.getElementById("q");
  const kEl = document.getElementById("kind");
  const q = (qEl && qEl.value || "").trim().toLowerCase();
  const kf = kEl ? kEl.value : "";
  const out = [];
  const match = (hay) => !q || hay.toLowerCase().includes(q);

  if (!kf || kf === "recipe") {
    (D.recipes || []).filter(r => match(r.name + " " + (r.materials || []).map(m => m.name).join(" "))
        && (!kf || r.kind === kf || kf === "recipe")).slice(0, q ? 60 : 20).forEach(r => out.push(recipeRow(r)));
  }
  if (!kf || kf === "item") {
    (D.items || []).filter(i => match(i.name)).slice(0, q ? 60 : 12).forEach(i => out.push(itemRow(i)));
  }
  if (!kf || kf === "event") {
    (D.events || []).filter(e => match(e.name)).forEach(e => out.push(eventRow(e)));
  }
  document.getElementById("results").innerHTML = out.join("") || "<p>Nothing matched.</p>";
  const n = document.getElementById("count");
  if (n) n.textContent = `${out.length} rows`;
}

function renderBuilt() {
  const cells = (D.recipes || []).map(r => `<a class="cell" href="#recipe/${esc(r.id)}">
    ${spriteImg("recipes", r.id)}
    <span class="nm">${esc(r.name)}</span><span class="mt">${esc(r.kind || "")}</span></a>`).join("");
  document.getElementById("detail").innerHTML =
    `<h2 style="font-size:20px">Built items (${(D.recipes || []).length})</h2><div class="grid">${cells}</div>`;
  document.getElementById("detail").style.display = "";
  document.getElementById("results").classList.add("hidden");
}

function route() {
  const h = decodeURIComponent(location.hash.replace(/^#/, ""));
  const kinds = [...new Set((D.recipes || []).map(r => r.kind).filter(Boolean))].sort();
  const sel = document.getElementById("kind");
  if (sel && !sel.dataset.done) {
    kinds.forEach(k => sel.insertAdjacentHTML("beforeend", `<option value="${esc(k)}">${esc(k)}</option>`));
    sel.insertAdjacentHTML("beforeend", `<option value="item">items</option><option value="event">events</option>`);
    sel.dataset.done = "1";
  }
  if (h === "built") return renderBuilt();
  if (h.includes("/")) return renderDetail(h);
  document.getElementById("detail").style.display = "none";
  document.getElementById("results").classList.remove("hidden");
  renderList();
}

function initBrowser(labels) {
  LABELS = labels || {};
  fetch("assets/data.json").then(r => r.json()).then(d => {
    D = d; CFG = d.config || {};
    fetch("assets/sprites.json").then(r => r.json()).then(sp => { HAVE = sp; route(); }).catch(() => {});
    document.getElementById("q").addEventListener("input", renderList);
    document.getElementById("kind").addEventListener("change", renderList);
    window.addEventListener("hashchange", route);
    route();
  }).catch(e => {
    document.getElementById("results").innerHTML = `<p>Could not load assets/data.json (${esc(e.message)}). Serve this directory over http, not file://.</p>`;
  });
}
