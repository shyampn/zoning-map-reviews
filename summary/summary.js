/* Progress and hours. The site is public, so this page holds no numbers: it loads
   summary.json (made by tools/summary.py) from the private repository with the viewer's token. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const cfg = window.SUMMARY_CONFIG || {};
  const API = (cfg.api_base || "https://api.github.com").replace(/\/$/, "");
  const WEB = (cfg.web_base || "https://github.com").replace(/\/$/, "");
  const TOKEN_KEY = "zoning-review:token", REPO_KEY = "zoning-review:repo";       // shared with the review pages
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } },
  };
  const STATES = [["approved", "Approved", "#008a17"], ["needs-review", "Waiting for review", "#257de0"],
    ["changes-requested", "Waiting for fixes", "#f47230"], ["tracing", "Being traced", "#6a4ce2"],
    ["failed", "Failed", "#ec4647"], ["queued", "Not started", "#a5a8ac"], ["unlabeled", "No label", "#d5d3cd"]];
  const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  const OTHER = "#a5a8ac";
  let D = null, days = 0, repo = "";

  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (k === "style" || k.includes("-")) e.setAttribute(k, v); else e[k] = v; }
    e.append(...kids.filter((k) => k != null));
    return e;
  }
  function svg(tag, attrs, text) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }
  const hm = (sec) => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const day = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const num = (n) => n.toLocaleString();
  const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const tile = (value, label, sub) => el("div", { className: "tile" }, el("span", { textContent: label }), el("b", { textContent: value }), sub ? el("small", { textContent: sub }) : null);
  const localDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  function weekOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; }
  function since() { return days ? new Date(Date.now() - days * 864e5) : new Date(0); }

  /* ---------- loading ---------- */
  async function load() {
    const token = store.get(TOKEN_KEY);
    repo = store.get(REPO_KEY) || cfg.repo || "";
    $("error").hidden = true;
    if (!token || !repo) return signIn();
    $("refresh").disabled = true;
    try {
      const res = await fetch(`${API}/repos/${repo}/contents/summary.json?ref=summary-data`, { cache: "no-store", headers: {
        Accept: "application/vnd.github.raw+json", Authorization: "Bearer " + token, "X-GitHub-Api-Version": "2022-11-28" } });
      if (res.status === 401) return signIn("GitHub didn't accept the token. It may have expired.");
      if (res.status === 403 || res.status === 404) return signIn("Nothing found. Check the repository name, and that your token can read it.");
      if (!res.ok) throw new Error(`GitHub said ${res.status}. Try again in a minute.`);
      D = await res.json();
      $("signin").hidden = true; $("content").hidden = false; $("refresh").hidden = false;
      render();
    } catch (e) { $("error").textContent = `Couldn't load the numbers: ${e.message}`; $("error").hidden = false; $("refresh").hidden = false; }
    finally { $("refresh").disabled = false; }
  }
  function signIn(why) {
    $("content").hidden = true; $("signin").hidden = false; $("refresh").hidden = true; $("repo").value = repo;
    $("error").textContent = why || ""; $("error").hidden = !why;
  }

  /* ---------- columns per week ---------- */
  function showTip(text, x, y) {
    const t = $("tip"); t.textContent = text; t.hidden = false;
    t.style.left = Math.max(4, Math.min(innerWidth - t.offsetWidth - 8, x + 12)) + "px";
    t.style.top = Math.max(4, y - t.offsetHeight - 10) + "px";
  }
  /** rows: [{date, key, value}]; series: [{key, name, color}]; fmt: value -> text */
  function columns(box, rows, series, fmt, unit) {
    box.replaceChildren();
    if (!rows.length) { box.append(el("p", { className: "muted", textContent: "Nothing in this period." })); return; }
    const first = weekOf(days ? since() : new Date(Math.min(...rows.map((r) => r.date)))), weeks = [];
    for (let w = first; w <= new Date(); w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7)) weeks.push({ start: w, by: {}, total: 0 });
    for (const r of rows) {
      const t = weekOf(r.date).getTime(), w = weeks.find((x) => x.start.getTime() === t);
      if (w) { w.by[r.key] = (w.by[r.key] || 0) + r.value; w.total += r.value; }
    }
    const W = Math.max(280, box.clientWidth), H = 220, L = 40, B = 24, T = 18, top = Math.max(...weeks.map((w) => w.total));
    const step = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => top / s <= 5 && (unit === "h" || s >= 1)) || 1000;
    const max = Math.max(step, Math.ceil(top / step) * step), y = (v) => T + (H - T - B) * (1 - v / max);
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": "One column per week" });
    for (let v = 0; v <= max + 1e-9; v += step) {
      g.append(svg("line", { x1: L, x2: W, y1: y(v), y2: y(v), stroke: v ? "#eeece7" : "#c9c6bf" }), svg("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, num(v)));
    }
    const slot = (W - L) / weeks.length, bw = Math.min(24, slot * 0.7), every = Math.ceil(48 / slot);
    weeks.forEach((w, i) => {
      const x = L + slot * i + (slot - bw) / 2; let at = 0;
      const parts = series.filter((s) => w.by[s.key] > 0);
      parts.forEach((s, k) => {
        const y1 = y(at + w.by[s.key]), y0 = y(at) - (k ? 2 : 0), h = Math.max(1, y0 - y1); at += w.by[s.key];
        const r = k === parts.length - 1 ? Math.min(4, h) : 0;
        g.append(svg("path", { fill: s.color, d: `M${x},${y0}V${y0 - h + r}q0,${-r} ${r},${-r}H${x + bw - r}q${r},0 ${r},${r}V${y0}Z` }));
      });
      if (w.total) g.append(svg("text", { x: x + bw / 2, y: y(w.total) - 5, "text-anchor": "middle", class: "cap" }, fmt(w.total, true)));
      if (i % every === 0) {
        const mid = x + bw / 2, edge = mid + 20 > W;                    // the last label stays inside the chart
        g.append(svg("text", { x: edge ? W : mid, y: H - 6, "text-anchor": edge ? "end" : "middle" }, day(w.start)));
      }
      const text = `Week of ${day(w.start)}: ${fmt(w.total)}` + (series.length > 1 ? parts.map((s) => `\n${s.name}: ${fmt(w.by[s.key])}`).join("") : "");
      const band = svg("rect", { x: L + slot * i, y: 0, width: slot, height: H - B, fill: "transparent", class: "band", tabindex: 0, role: "img", "aria-label": text });
      band.addEventListener("pointermove", (e) => showTip(text, e.clientX, e.clientY));
      band.addEventListener("focus", () => { const b = band.getBoundingClientRect(); showTip(text, b.left, b.top + 40); });
      for (const ev of ["pointerleave", "blur"]) band.addEventListener(ev, () => { $("tip").hidden = true; });
      g.append(band);
    });
    if (series.length > 1) box.append(el("ul", { className: "legend" }, ...series.map((s) => el("li", {}, el("span", { className: "key", style: `background:${s.color}` }), s.name))));
    box.append(g);
  }

  /* ---------- sections ---------- */
  function table(node, heads, rows) {
    node.replaceChildren(el("thead", {}, el("tr", {}, ...heads.map((h) => el("th", { textContent: h[0], className: h[1] || "", scope: "col" })))),
      el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c, i) => el("td", { className: heads[i][1] || "" }, c == null ? "" : c))))));
  }
  function renderNow() {
    const count = Object.fromEntries(STATES.map(([s]) => [s, D.maps.filter((m) => m.state === s).length])), n = D.maps.length;
    const waits = D.maps.filter((m) => m.state === "needs-review" && m.published).sort((a, b) => new Date(a.published) - new Date(b.published));
    const oldest = waits.length ? Math.floor((Date.now() - new Date(waits[0].published)) / 864e5) : 0;
    $("now-tiles").replaceChildren(
      tile(`${num(count.approved)} of ${num(n)}`, "Approved", n ? `${Math.round(100 * count.approved / n)}% of all maps` : ""),
      tile(num(count["needs-review"]), "Waiting for review", waits.length ? `Longest wait: ${oldest} day${oldest === 1 ? "" : "s"}` : ""),
      tile(num(count["changes-requested"]), "Waiting for fixes", "Needs /process-queue in Claude"),
      tile(num(count.failed), "Failed", count.failed ? "A person needs to look" : ""));
    const shown = STATES.filter(([s]) => count[s]);
    $("state-bar").replaceChildren(...shown.map(([s, name, color]) => el("i", { style: `flex:${count[s]} 1 0;background:${color}`, title: `${name}: ${count[s]}` })));
    $("state-legend").replaceChildren(...shown.map(([s, name, color]) => el("li", {}, el("span", { className: "key", style: `background:${color}` }), `${name} ${num(count[s])}`)));
  }
  function renderWork() {
    document.querySelectorAll("[data-days]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.days) === days)));
    const from = since(), rs = D.reviews.filter((r) => new Date(r.at) >= from);
    // Colors follow the account (order of first review), whatever period is shown
    const all = [...new Set(D.reviews.map((r) => r.by))], color = (a) => SERIES[all.indexOf(a)] || OTHER;
    const rows = all.map((a) => {
      const mine = rs.filter((r) => r.by === a);
      return { a, mine, sec: sum(mine, (r) => r.seconds), est: sum(mine.filter((r) => !r.measured), (r) => r.seconds) };
    }).filter((x) => x.mine.length).sort((x, y) => y.sec - x.sec);
    const cells = (name, x) => { const c = x.mine.length; return [name, hm(x.sec), hm(x.sec - x.est), hm(x.est), num(c),
      num(x.mine.filter((r) => r.decision === "approved").length), num(x.mine.filter((r) => r.decision === "changes_requested").length),
      hm(x.sec / c), day(new Date(x.mine[x.mine.length - 1].at))]; };
    const body = rows.map((x) => cells(el("span", {}, el("span", { className: "key", style: `background:${color(x.a)}` }), x.a), x));
    if (rows.length > 1) body.push(cells(el("b", { textContent: "Everyone" }), { mine: rs, sec: sum(rows, (x) => x.sec), est: sum(rows, (x) => x.est) }));
    table($("people"), [["Account"], ["Hours", "num"], ["Timed", "num"], ["Estimated", "num"], ["Reviews", "num"], ["Approved", "num"], ["Sent back", "num"], ["Per review", "num"], ["Last review"]], body);
    if (!rows.length) $("people").replaceChildren(el("caption", { className: "muted", textContent: "No reviews in this period." }));
    const h = (v, short) => (short ? (v < 0.1 ? "<0.1" : v.toFixed(1)) : hm(v * 3600));
    const named = all.slice(0, SERIES.length).filter((a) => rows.some((x) => x.a === a)).map((a) => ({ key: a, name: a, color: color(a) }));
    if (rows.some((x) => all.indexOf(x.a) >= SERIES.length)) named.push({ key: "\u0000other", name: "Others", color: OTHER });
    columns($("chart-hours"), rs.map((r) => ({ date: new Date(r.at), key: all.indexOf(r.by) < SERIES.length ? r.by : "\u0000other", value: r.seconds / 3600 })), named, h, "h");
    $("hours-note").textContent = "Hours cover time spent on maps whose review was sent. Timed: counted by the review page while it's open and in use. "
      + `Estimated: for reviews sent without the timer, the time since the account's previous review, or ${hm(D.typical_review_seconds)} (the typical gap) when that was over ${D.sitting_minutes} minutes earlier. `
      + "Other work, such as running Claude or meetings, isn't counted.";

    const done = D.maps.filter((m) => m.approved_at), inRange = done.filter((m) => new Date(m.approved_at) >= from);
    const left = D.maps.filter((m) => m.state !== "approved").length;
    const recent = done.filter((m) => Date.now() - new Date(m.approved_at) < 28 * 864e5).length;
    const firstTry = inRange.filter((m) => m.revision === 1).length;
    $("progress-tiles").replaceChildren(
      tile(num(inRange.length), "Approved in this period"),
      tile(inRange.length ? `${Math.round(100 * firstTry / inRange.length)}%` : "–", "Approved on the first version", `${firstTry} of ${inRange.length} maps`),
      tile(inRange.length ? (sum(inRange, (m) => m.revision) / inRange.length).toFixed(1) : "–", "Versions per approved map", "Average"),
      tile(!left ? "Done" : recent ? `${Math.ceil(left / (recent / 4))} weeks` : "–", "Time left at the current pace", `${num(left)} maps left, ${num(recent)} approved in the last 4 weeks`));
    columns($("chart-approved"), inRange.map((m) => ({ date: new Date(m.approved_at), key: "n", value: 1 })), [{ key: "n", name: "Approved", color: SERIES[0] }], (v) => num(v));

    const cl = D.claude.map((c) => ({ ...c, d: localDate(c.date) })).filter((c) => c.d >= from);
    const kind = (re) => cl.filter((c) => re.test(c.method)), traced = kind(/^workbench$/), fixed = kind(/^workbench fix$/);
    const per = (list) => (list.length ? `${Math.round(sum(list, (c) => c.minutes) / list.length)} min each on average` : "");
    $("claude-tiles").replaceChildren(tile(hm(60 * sum(cl, (c) => c.minutes)), "Total", "Includes surveys and tool work"),
      tile(num(traced.length), "First traces", per(traced)), tile(num(fixed.length), "Fixes and redraws", per(fixed)));
    columns($("chart-claude"), cl.map((c) => ({ date: c.d, key: "c", value: c.minutes / 60 })), [{ key: "c", name: "Claude", color: SERIES[0] }], h, "h");
  }
  function renderMaps() {
    const pick = $("state-filter").value, name = Object.fromEntries(STATES.map(([s, n]) => [s, n]));
    const list = D.maps.filter((m) => !pick || m.state === pick).sort((a, b) => a.issue - b.issue);
    const link = (href, text) => el("a", { href, textContent: text });
    table($("maps"), [["Map"], ["State"], ["Version", "num"], ["Review time", "num"], ["Reviewed by"], ["Issue", "num"]], list.map((m) => {
      const rs = D.reviews.filter((r) => r.map === m.id), t = m.title === m.id ? m.id : `${m.title} (${m.id})`;
      return [m.revision ? link(`../${encodeURIComponent(m.id)}/r${m.revision}/?issue=${m.issue}`, t) : t, name[m.state] || m.state, m.revision || "–",
        rs.length ? hm(sum(rs, (r) => r.seconds)) : "–", [...new Set(rs.map((r) => r.by))].join(", ") || "–", link(`${WEB}/${repo}/issues/${m.issue}`, String(m.issue))];
    }));
  }
  function render() {
    $("updated").textContent = "Updated " + new Date(D.generated_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    const keep = $("state-filter").value;
    $("state-filter").replaceChildren(el("option", { value: "", textContent: `All maps (${D.maps.length})` }),
      ...STATES.map(([s, n]) => [s, n, D.maps.filter((m) => m.state === s).length]).filter((x) => x[2]).map(([s, n, c]) => el("option", { value: s, textContent: `${n} (${c})` })));
    $("state-filter").value = keep; if ($("state-filter").selectedIndex < 0) $("state-filter").value = "";
    renderNow(); renderWork(); renderMaps();
  }
  $("signin").addEventListener("submit", (e) => {
    e.preventDefault();
    const r = $("repo").value.trim(), t = $("token").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(r) || !t) { $("error").textContent = "Enter the repository as owner/name, and your token."; $("error").hidden = false; return; }
    store.set(REPO_KEY, r); store.set(TOKEN_KEY, t); $("token").value = ""; load();
  });
  $("refresh").addEventListener("click", load);
  $("state-filter").addEventListener("change", renderMaps);
  document.querySelectorAll("[data-days]").forEach((b) => b.addEventListener("click", () => { days = Number(b.dataset.days); renderWork(); }));
  let width = innerWidth;
  addEventListener("resize", () => { if (D && innerWidth !== width) { width = innerWidth; renderWork(); } });
  load();
})();
