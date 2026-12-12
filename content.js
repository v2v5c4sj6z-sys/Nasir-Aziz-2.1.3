/*
 * Nasir Aziz Co — Cases Excel Filter
 * © 2026 Nasir Aziz. All rights reserved. Proprietary software.
 * Unauthorized copying, modification, or redistribution is prohibited.
 */
(() => {
  if (window.top !== window && document.body === null) return;
  let adminEnabled = true; // Show extension immediately; remote control can disable it after verification.
  let filterOn = false;
  const tables = new Map();   // table -> {headerRow, filters: Map(col -> Set)}
  let toggleBtn = null, ownerCredit = null, popup = null, timer = null;

  const norm = s => (s || "").replace(/\s+/g, " ").trim();
  const isOurs = el => el && el.closest && el.closest(".nz-ui");

  // ---------- admin switch ----------
  function readControl(obj) {
    adminEnabled = !!(obj && obj.nzControl && obj.nzControl.enabled === true);
    refresh();
  }
  chrome.storage.local.get("nzControl", readControl);
  chrome.storage.onChanged.addListener(ch => { if (ch.nzControl) readControl({ nzControl: ch.nzControl.newValue }); });

  // ---------- table detection ----------
  function isFRow(r) { return !!(r && r.classList && r.classList.contains("nz-frow")); }
  function findTables() {
    return Array.from(document.querySelectorAll("table")).filter(t => {
      if (isOurs(t)) return false;
      if (Array.from(t.rows).filter(r => !isFRow(r)).length < 2) return false;
      const hr = headerRowOf(t);
      return hr && hr.cells.length >= 4;
    });
  }
  function headerRowOf(t) {
    const inHead = Array.from(t.querySelectorAll("thead tr")).filter(r => !isFRow(r));
    return inHead[0] || Array.from(t.rows).find(r => !isFRow(r));
  }
  function dataRows(t, hr) {
    return Array.from(t.rows).filter(r => r !== hr && !isFRow(r) && r.cells.length > 1 && !r.closest("thead"));
  }

  // ---------- language (Urdu / English) ----------
  // Table ke header ka text dekh kar pehchanta hai: Urdu (Arabic script) ziada ho to Urdu page.
  function isUrduTable(hr) {
    const txt = norm(hr ? hr.textContent : "");
    const ar = (txt.match(/[\u0600-\u06FF]/g) || []).length;
    const la = (txt.match(/[A-Za-z]/g) || []).length;
    if (ar || la) return ar > la;
    return /^ur/i.test(document.documentElement.lang || "") ||
           (document.body && getComputedStyle(document.body).direction === "rtl");
  }

  // ---------- filtering ----------
  const cellText = (row, c) => norm(row.cells[c] ? row.cells[c].textContent : "");
  function rowPasses(info, row, exceptCol) {
    for (const [c, set] of info.filters) {
      if (c === exceptCol) continue;
      if (!set.has(cellText(row, c))) return false;
    }
    return true;
  }
  function applyFilters(table) {
    const info = tables.get(table);
    const rows = dataRows(table, info.headerRow);
    let shown = 0;
    rows.forEach(r => {
      const ok = rowPasses(info, r, -1);
      r.style.display = ok ? "" : "none";
      if (ok) shown++;
    });
    if (info.filterRow) Array.from(info.filterRow.querySelectorAll(".nz-fcol")).forEach(b => {
      b.classList.toggle("active", info.filters.has(+b.dataset.col));
    });
    renderDash(table, info, shown);
  }
  function mk(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
  function colName(th, i) {
    const c = th.cloneNode(true);
    c.querySelectorAll(".nz-ui").forEach(x => x.remove());
    return norm(c.textContent) || ("Column " + (i + 1));
  }
  // Dashboard se hide hone wale columns (sirf dashboard se; table me filter ▼ rahega)
  const HIDE_COLS = ["sr","srno","sno","serial","serialno","serialnumber","caseno","casenumber","casetitle","title",
    "سیریل","سیریلنمبر","نمبرشمار","مقدمہنمبر","عنوانمقدمہ","عنوان"];
  const hideKey = n => n.toLowerCase().replace(/[\s\u200b-\u200f.#:_\-\/]+/g, "");
  // CMS number: Urdu page par is column ka filter aur dashboard card nahi banega
  // Urdu text ko normalize karo (alif-madda, ye/kaf/he ki shaklein, zabar-zer, spaces)
  const urduKey = n => (n || "")
    .replace(/[\u064B-\u065F\u0670\u200b-\u200f\s]+/g, "")
    .replace(/\u0622/g, "\u0627").replace(/[\u064A\u0649]/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9").replace(/[\u0647\u06C3\u06D5]/g, "\u06C1")
    .toLowerCase();
  // Urdu page par tamam columns ke liye English page ki tarah filter button.

  // ---------- Urdu labels ----------
  const MONTHS_UR = ["جنوری","فروری","مارچ","اپریل","مئی","جون","جولائی","اگست","ستمبر","اکتوبر","نومبر","دسمبر"];
  const TXT = {
    en: { total: "Total Cases", sel: "Selected Cases", act: "Active Filters", uniq: "unique", all: "(Select All)",
          blank: "(Blanks)", search: "Search...", dsearch: "Search (year / month / day)...", clear: "Clear", cancel: "Cancel", ok: "OK" },
    ur: { total: "کل مقدمات", sel: "منتخب مقدمات", act: "فعال فلٹر", uniq: "منفرد", all: "(سب منتخب کریں)",
          blank: "(خالی)", search: "تلاش...", dsearch: "تلاش (سال / مہینہ / دن)...", clear: "صاف", cancel: "منسوخ", ok: "ٹھیک ہے" }
  };
  const tx = info => TXT[info && info.urdu ? "ur" : "en"];
  const monthName = (info, m) => (info && info.urdu ? MONTHS_UR : MONTHS)[m - 1];
  const isHiddenCol = n => HIDE_COLS.includes(hideKey(n));
  function statBox(label, value) {
    const b = mk("div", "nz-stat");
    b.append(mk("div", "nz-num", String(value)), mk("div", "nz-lbl", label));
    return b;
  }
  function line(label, count, blank) {
    const l = mk("div", "nz-line");
    const a = mk("span", "nz-val", label || blank || "(Blanks)"); a.dir = "auto"; a.title = label || "";
    l.append(a, mk("span", "nz-cnt", String(count)));
    return l;
  }
  function detailsEl(info, key, label, count) {
    const d = document.createElement("details");
    d.dataset.k = key;
    d.open = info.open.has(key);
    const sm = mk("summary", "nz-sum");
    sm.append(mk("span", "nz-val", label), mk("span", "nz-cnt", String(count)));
    d.appendChild(sm);
    return d;
  }
  function buildDateBody(info, ci, texts) {
    const body = mk("div", "nz-cardbody");
    const tree = new Map();       // y -> m -> d -> count
    const others = new Map();
    texts.forEach(t => {
      const p = parseDate(t);
      if (!p) { others.set(t, (others.get(t) || 0) + 1); return; }
      if (!tree.has(p.y)) tree.set(p.y, new Map());
      const ym = tree.get(p.y);
      if (!ym.has(p.m)) ym.set(p.m, new Map());
      const md = ym.get(p.m);
      md.set(p.d, (md.get(p.d) || 0) + 1);
    });
    Array.from(tree.keys()).sort((a, b) => a - b).forEach(y => {
      const ym = tree.get(y);
      let yc = 0; ym.forEach(md => md.forEach(c => yc += c));
      const yd = detailsEl(info, ci + "|" + y, String(y), yc);
      Array.from(ym.keys()).sort((a, b) => a - b).forEach(m => {
        const md = ym.get(m);
        let mc = 0; md.forEach(c => mc += c);
        const mdEl = detailsEl(info, ci + "|" + y + "|" + m, monthName(info, m), mc);
        mdEl.className = "nz-sub";
        Array.from(md.keys()).sort((a, b) => a - b).forEach(d => {
          const ln = line(String(d), md.get(d)); ln.classList.add("nz-sub2");
          mdEl.appendChild(ln);
        });
        yd.appendChild(mdEl);
      });
      body.appendChild(yd);
    });
    Array.from(others.entries()).sort((a, b) => b[1] - a[1]).forEach(([t, c]) => body.appendChild(line(t, c, tx(info).blank)));
    return body;
  }
  function buildPlainBody(info, texts) {
    const body = mk("div", "nz-cardbody");
    const cnt = new Map();
    texts.forEach(t => cnt.set(t, (cnt.get(t) || 0) + 1));
    Array.from(cnt.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))
      .forEach(([t, c]) => body.appendChild(line(t, c, tx(info).blank)));
    return body;
  }

  function renderDash(table, info, shown) {
    const all = dataRows(table, info.headerRow);
    const vis = all.filter(r => r.style.display !== "none");
    if (!info.dash) {
      info.open = new Set();
      info.dash = mk("div", "nz-ui nz-dash");
      info.dash.addEventListener("toggle", e => {
        const d = e.target;
        if (d && d.dataset && d.dataset.k) { d.open ? info.open.add(d.dataset.k) : info.open.delete(d.dataset.k); }
      }, true);
      table.parentNode.insertBefore(info.dash, table);
      if (window.ResizeObserver) {
        let raf = 0;
        info.ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => syncDash(table, info)); });
        info.ro.observe(table);
      }
    }
    const dash = info.dash;
    dash.textContent = "";
    dash.dir = info.urdu ? "rtl" : "ltr";

    // --- summary numbers ---
    const stats = mk("div", "nz-stats");
    const T = tx(info);
    stats.append(statBox(T.total, all.length), statBox(T.sel, shown), statBox(T.act, info.filters.size));
    dash.appendChild(stats);

    // --- every category (column) with value counts of selected cases ---
    const grid = mk("div", "nz-grid");
    // v1.9: har column ke bilkul UPAR usi column ka card, usi naam se aur usi column ki width ke barabar
    // (tarteeb wohi jo page ke header ki hai; Urdu page par right se left).
    const cols = Array.from(info.headerRow.cells).map((th, i) => ({ th, i, nm: colName(th, i) }));
    cols.forEach(({ th, i, nm }) => {
      const texts = vis.map(r => cellText(r, i));
      const uniq = new Set(texts).size;
      const card = mk("div", "nz-card"); card.dataset.col = i;
      if (info.filters.has(i)) card.classList.add("nz-filtered");
      const head = mk("div", "nz-cardhead");
      const title = mk("span", "nz-cardtitle", nm); title.dir = "auto"; title.title = nm;
      const badge = mk("span", "nz-badge", uniq + " " + T.uniq); badge.dataset.n = uniq;
      head.append(title, badge);
      card.appendChild(head);
      card.appendChild(isDateCol(all, i) ? buildDateBody(info, i, texts) : buildPlainBody(info, texts));
      grid.appendChild(card);
    });
    dash.appendChild(grid);

    // Developer / owner credit, pinned to the dashboard bottom-left (also on Urdu pages).
    const credit = mk("div", "nz-ui nz-owner-credit", "© Nasir Aziz Co. All Rights Reserved.");
    credit.dir = "ltr";
    dash.appendChild(credit);

    syncDash(table, info);
  }

  // Dashboard ko table ke upar usi left/width par rakho aur har card ki width = us column ki width.
  function syncDash(table, info) {
    const dash = info.dash;
    if (!dash || !dash.isConnected || !table.isConnected) return;
    const tr = table.getBoundingClientRect();
    dash.style.position = "relative";
    dash.style.left = "0px";
    dash.style.width = tr.width + "px";
    dash.style.left = (tr.left - dash.getBoundingClientRect().left) + "px";
    const grid = dash.querySelector(".nz-grid");
    if (!grid) return;
    grid.dir = getComputedStyle(table).direction;
    const ths = Array.from(info.headerRow.cells);
    const T = tx(info);
    grid.querySelectorAll(".nz-card").forEach(card => {
      const th = ths[+card.dataset.col];
      if (!th) return;
      const w = th.getBoundingClientRect().width;
      card.style.width = w + "px";
      const bd = card.querySelector(".nz-badge");
      if (bd) bd.textContent = w < 110 ? bd.dataset.n : bd.dataset.n + " " + T.uniq;   // tang column: sirf ginti
    });
  }

  // ---------- date helpers (Year > Month > Day) ----------
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const toLatin = s => s.replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0);
  function ymd(y, m, d) { return (m < 1 || m > 12 || d < 1 || d > 31) ? null : { y, m, d }; }
  function parseDate(txt) {
    const s = toLatin(txt || "");
    let m;
    if ((m = s.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);
    if ((m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/))) return ymd(+m[3], +m[2], +m[1]);
    if ((m = s.match(/(\d{1,2})[\s\-]+([A-Za-z]{3,9})[\s\-,]+(\d{4})/))) {
      const mi = MONTHS.findIndex(n => n.toLowerCase().startsWith(m[2].toLowerCase().slice(0, 3)));
      if (mi >= 0) return ymd(+m[3], mi + 1, +m[1]);
    }
    return null;
  }
  function isDateCol(rows, col) {
    let non = 0, ok = 0;
    rows.forEach(r => { const t = cellText(r, col); if (t) { non++; if (parseDate(t)) ok++; } });
    return non > 0 && ok >= non * 0.6;
  }

  function placePopup(anchor, urdu) {
    document.body.appendChild(popup);
    const r = anchor.getBoundingClientRect();
    const w = popup.offsetWidth || 260;
    const vw = document.documentElement.clientWidth;
    let left = urdu ? r.right - w : r.left;      // Urdu: right edge align, English: left edge align
    left = Math.max(4, Math.min(left, vw - w - 4));
    popup.style.left = (left + window.scrollX) + "px";
    popup.style.top = (r.bottom + window.scrollY + 4) + "px";
  }

  function openDatePopup(table, col, anchor, avail, current) {
    const info = tables.get(table);
    const leaves = new Map();   // "y-m-d" -> {y,m,d,texts}
    const others = [];
    avail.forEach(t => {
      const p = parseDate(t);
      if (!p) { others.push(t); return; }
      const k = p.y + "-" + p.m + "-" + p.d;
      if (!leaves.has(k)) leaves.set(k, { y: p.y, m: p.m, d: p.d, texts: [] });
      leaves.get(k).texts.push(t);
    });
    const sel = new Set();
    leaves.forEach((l, k) => { if (!current || l.texts.some(t => current.has(t))) sel.add(k); });
    others.forEach(t => { if (!current || current.has(t)) sel.add("o:" + t); });
    const open = new Set();

    popup = document.createElement("div");
    popup.className = "nz-ui nz-pop nz-wide";
    popup.dir = info.urdu ? "rtl" : "ltr";
    const T = tx(info);
    popup.innerHTML = '<input type="text" placeholder="' + T.dsearch + '" dir="auto">' +
      '<div class="nz-list nz-tree"></div>' +
      '<div class="nz-btns"><button class="nz-clear">' + T.clear + '</button><button class="nz-cancel">' + T.cancel + '</button><button class="nz-ok">' + T.ok + '</button></div>';
    const list = popup.querySelector(".nz-list");
    const search = popup.querySelector("input");

    function mkRow(level, label, keys, expKey, q) {
      const div = document.createElement("div");
      div.className = "nz-row";
      div.style.paddingInlineStart = (level * 18) + "px";
      const ex = document.createElement("span");
      ex.className = "nz-exp";
      if (expKey !== null) {
        ex.textContent = (q || open.has(expKey)) ? "▼" : "▶";
        ex.onclick = () => { open.has(expKey) ? open.delete(expKey) : open.add(expKey); draw(); };
      }
      const lab = document.createElement("label");
      const cb = document.createElement("input"); cb.type = "checkbox";
      const n = keys.filter(k => sel.has(k)).length;
      cb.checked = keys.length > 0 && n === keys.length;
      cb.indeterminate = n > 0 && n < keys.length;
      cb.onchange = () => { keys.forEach(k => cb.checked ? sel.add(k) : sel.delete(k)); draw(); };
      const sp = document.createElement("span"); sp.dir = "auto"; sp.textContent = label;
      lab.append(cb, sp);
      div.append(ex, lab);
      return div;
    }

    function draw() {
      const q = search.value.trim().toLowerCase();
      const vis = Array.from(leaves.entries()).filter(([k, l]) =>
        !q || (l.y + " " + MONTHS[l.m - 1] + " " + monthName(info, l.m) + " " + l.d + " " + l.texts.join(" ")).toLowerCase().includes(q));
      const visOthers = others.filter(t => !q || t.toLowerCase().includes(q));
      const byYear = new Map();
      vis.forEach(([k, l]) => {
        if (!byYear.has(l.y)) byYear.set(l.y, new Map());
        const ym = byYear.get(l.y);
        if (!ym.has(l.m)) ym.set(l.m, []);
        ym.get(l.m).push([k, l]);
      });
      list.innerHTML = "";
      const allKeys = vis.map(x => x[0]).concat(visOthers.map(t => "o:" + t));
      list.appendChild(mkRow(0, T.all, allKeys, null, q));
      Array.from(byYear.keys()).sort((a, b) => a - b).forEach(y => {
        const ym = byYear.get(y);
        const yKeys = [];
        ym.forEach(arr => arr.forEach(x => yKeys.push(x[0])));
        list.appendChild(mkRow(0, String(y), yKeys, "y" + y, q));
        if (!(q || open.has("y" + y))) return;
        Array.from(ym.keys()).sort((a, b) => a - b).forEach(m => {
          const arr = ym.get(m).sort((a, b) => a[1].d - b[1].d);
          list.appendChild(mkRow(1, monthName(info, m), arr.map(x => x[0]), "y" + y + "m" + m, q));
          if (!(q || open.has("y" + y + "m" + m))) return;
          arr.forEach(([k, l]) => list.appendChild(mkRow(2, String(l.d), [k], null, q)));
        });
      });
      visOthers.forEach(t => list.appendChild(mkRow(0, t || T.blank, ["o:" + t], null, q)));
    }
    draw();
    search.oninput = draw;
    popup.querySelector(".nz-cancel").onclick = closePopup;
    popup.querySelector(".nz-clear").onclick = () => { info.filters.delete(col); applyFilters(table); closePopup(); };
    popup.querySelector(".nz-ok").onclick = () => {
      const total = leaves.size + others.length;
      if (sel.size === total) info.filters.delete(col);
      else {
        const texts = new Set();
        leaves.forEach((l, k) => { if (sel.has(k)) l.texts.forEach(t => texts.add(t)); });
        others.forEach(t => { if (sel.has("o:" + t)) texts.add(t); });
        info.filters.set(col, texts);
      }
      applyFilters(table); closePopup();
    };
    placePopup(anchor, info.urdu);
    search.focus();
  }

  // ---------- popup ----------
  function closePopup() { if (popup) { popup.remove(); popup = null; } }
  function openPopup(table, col, anchor) {
    closePopup();
    const info = tables.get(table);
    const rows = dataRows(table, info.headerRow);
    const avail = Array.from(new Set(rows.filter(r => rowPasses(info, r, col)).map(r => cellText(r, col))));
    avail.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const current = info.filters.get(col);
    if (isDateCol(rows, col)) return openDatePopup(table, col, anchor, avail, current);
    const sel = new Set(current ? avail.filter(v => current.has(v)) : avail);

    popup = document.createElement("div");
    popup.className = "nz-ui nz-pop";
    popup.dir = info.urdu ? "rtl" : "ltr";
    const T = tx(info);
    popup.innerHTML = '<input type="text" placeholder="' + T.search + '" dir="auto">' +
      '<div class="nz-list"></div>' +
      '<div class="nz-btns"><button class="nz-clear">' + T.clear + '</button><button class="nz-cancel">' + T.cancel + '</button><button class="nz-ok">' + T.ok + '</button></div>';
    const list = popup.querySelector(".nz-list");
    const search = popup.querySelector("input");

    function draw() {
      const q = search.value.toLowerCase();
      const vis = avail.filter(v => v.toLowerCase().includes(q));
      list.innerHTML = "";
      const all = document.createElement("label");
      const allCb = document.createElement("input"); allCb.type = "checkbox";
      allCb.checked = vis.length > 0 && vis.every(v => sel.has(v));
      allCb.onchange = () => { vis.forEach(v => allCb.checked ? sel.add(v) : sel.delete(v)); draw(); };
      all.append(allCb, T.all);
      list.appendChild(all);
      vis.forEach(v => {
        const l = document.createElement("label");
        const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = sel.has(v);
        cb.onchange = () => { cb.checked ? sel.add(v) : sel.delete(v); allCb.checked = vis.every(x => sel.has(x)); };
        const sp = document.createElement("span"); sp.dir = "auto"; sp.textContent = v || T.blank;
        l.append(cb, sp);
        list.appendChild(l);
      });
    }
    draw();
    search.oninput = draw;
    popup.querySelector(".nz-cancel").onclick = closePopup;
    popup.querySelector(".nz-clear").onclick = () => { info.filters.delete(col); applyFilters(table); closePopup(); };
    popup.querySelector(".nz-ok").onclick = () => {
      if (sel.size === avail.length) info.filters.delete(col); else info.filters.set(col, new Set(sel));
      applyFilters(table); closePopup();
    };
    placePopup(anchor, info.urdu);
    search.focus();
  }
  document.addEventListener("mousedown", e => {
    if (popup && !isOurs(e.target)) closePopup();
  }, true);

  // ---------- setup / teardown ----------
  // Har column ke UPAR ek filter row: usi column ke naam ka filter button.
  // English page: naam LEFT side par, Urdu page: naam RIGHT side par.
  function buildFilterRow(t, info) {
    const fr = document.createElement("tr");
    fr.className = "nz-ui nz-frow";
    fr.dir = info.urdu ? "rtl" : "ltr";
    Array.from(info.headerRow.cells).forEach((th, i) => {
      const cell = document.createElement("th");
      cell.className = "nz-ui nz-fcell";
      if (th.colSpan > 1) cell.colSpan = th.colSpan;
      const name = colName(th, i);
      const b = mk("div", "nz-ui nz-fcol");
      b.dataset.col = i; b.title = name;
      b.append(mk("span", "nz-fname", name), mk("span", "nz-farr", "▼"));
      b.addEventListener("click", e => { e.stopPropagation(); e.preventDefault(); openPopup(t, i, b); });
      cell.appendChild(b);
      fr.appendChild(cell);
    });
    info.headerRow.parentNode.insertBefore(fr, info.headerRow);
    return fr;
  }
  function setupTables() {
    findTables().forEach(t => {
      const hr = headerRowOf(t);
      const urdu = isUrduTable(hr);
      let info = tables.get(t);
      if (!info) {
        info = { headerRow: hr, urdu, filters: new Map(), dash: null, footer: null, filterRow: null };
        tables.set(t, info);
      } else {
        info.headerRow = hr;
        if (info.urdu !== urdu) {                     // page ki language badli: dobara banao
          info.urdu = urdu; info.filters.clear();
          if (info.filterRow) { info.filterRow.remove(); info.filterRow = null; }
        }
      }
      if (info.filterRow && (!info.filterRow.isConnected || info.filterRow.cells.length !== hr.cells.length)) {
        info.filterRow.remove(); info.filterRow = null;
      }
      if (!info.filterRow) info.filterRow = buildFilterRow(t, info);
    });
  }
  function teardownTables() {
    closePopup();
    tables.forEach((info, t) => {
      dataRows(t, info.headerRow).forEach(r => r.style.display = "");
      if (info.filterRow) info.filterRow.remove();
      if (info.ro) info.ro.disconnect();
      if (info.dash) info.dash.remove();
      if (info.footer) info.footer.remove();
    });
    tables.clear();
  }

  function ensureToggle() {
    if (toggleBtn) return;
    toggleBtn = document.createElement("button");
    toggleBtn.id = "nz-toggle"; toggleBtn.className = "nz-ui";
    toggleBtn.onclick = () => { filterOn = !filterOn; refresh(); };
    document.body.appendChild(toggleBtn);
    if (!ownerCredit) {
      ownerCredit = document.createElement("div");
      ownerCredit.id = "nz-owner-credit";
      ownerCredit.className = "nz-ui";
      ownerCredit.textContent = "Developed by Nasir Aziz";
      document.body.appendChild(ownerCredit);
    }
  }
  function refresh() {
    if (!document.body) return;
    if (!adminEnabled) {
      teardownTables();
      if (toggleBtn) { toggleBtn.remove(); toggleBtn = null; }
      if (ownerCredit) { ownerCredit.remove(); ownerCredit = null; }
      filterOn = false;
      return;
    }
    // Keep owner branding and ON/OFF control visible even before a table is detected.
    ensureToggle();
    toggleBtn.textContent = filterOn ? "✖ Close Filter" : "📋 Cases Filter";
    toggleBtn.classList.toggle("on", filterOn);
    if (filterOn) { setupTables(); tables.forEach((_, t) => applyFilters(t)); }
    else teardownTables();
  }

  new MutationObserver(muts => {
    if (muts.every(m => {
      const ch = Array.from(m.addedNodes).concat(Array.from(m.removedNodes));
      return isOurs(m.target) || (ch.length > 0 && ch.every(isOurs));
    })) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!adminEnabled) return;
      // purane (hata diye gaye) tables saaf karo
      tables.forEach((_, t) => { if (!document.contains(t)) tables.delete(t); });
      refresh();
    }, 600);
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("resize", () => tables.forEach((info, t) => syncDash(t, info)));
  refresh();
})();
