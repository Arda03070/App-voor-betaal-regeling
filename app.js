const KEY = "kasboek.v1";

const SPEND_CATS = [
  { id: "wonen", label: "Wonen", color: "#1f6b4a" },
  { id: "energie", label: "Energie", color: "#c4a15a" },
  { id: "verzekering", label: "Verzekeringen", color: "#3d6f8a" },
  { id: "vervoer", label: "Vervoer", color: "#5b6b8a" },
  { id: "boodschappen", label: "Boodschappen", color: "#2f7d5a" },
  { id: "eten", label: "Eten & drinken", color: "#c45c3e" },
  { id: "zorg", label: "Zorg", color: "#8a5a7a" },
  { id: "abonnement", label: "Abonnementen", color: "#7a6248" },
  { id: "vrije-tijd", label: "Vrije tijd", color: "#3f7a78" },
  { id: "sparen", label: "Sparen", color: "#1e4d3a" },
  { id: "overig", label: "Overig", color: "#8a8175" },
];

const INCOME_CATS = [
  { id: "salaris", label: "Salaris", color: "#1f6b4a" },
  { id: "studiefinanciering", label: "Studiefinanciering", color: "#3f7a78" },
  { id: "toeslag", label: "Toeslag", color: "#3d6f8a" },
  { id: "uitkering", label: "Uitkering", color: "#7a6248" },
  { id: "freelance", label: "Freelance", color: "#c4a15a" },
  { id: "overig", label: "Overig", color: "#8a8175" },
];

const CATEGORY_RULES = [
  [/zorgverzekering|interpolis|zilveren kruis|\bvgz\b|menzis|univ[eé]|fbto|ditzo|\bcz\b/, "verzekering"],
  [/apotheek|huisarts|ziekenhuis|tandarts/, "zorg"],
  [/albert heijn|\bah\b|jumbo|lidl|aldi|hoogvliet|picnic|dirk van den broek/, "boodschappen"],
  [/ns reiz|ov-chip|ovpay|arriva|connexxion|\bgvb\b|\bret\b|qpark|parkeren|shell|tankstation/, "vervoer"],
  [/netflix|spotify|disney|videoland|ziggo|\bkpn\b|odido|vodafone|tele2|icloud|prime video|youtube/, "abonnement"],
  [/thuisbezorgd|uber\s*eats|restaurant|eetcaf[eé]|caf[eé]|koffie|starbucks|mcdonald/, "eten"],
  [/hypotheek|\bhuur\b|\bvve\b/, "wonen"],
  [/vattenfall|essent|eneco|greenchoice|budget energie|energie/, "energie"],
  [/verzekering|\baov\b|inboedel/, "verzekering"],
];

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

let state = blank();
const ui = { query: "" };
const link = { mode: "local", urls: [] };
let syncChain = Promise.resolve();

function blank() {
  return {
    version: 1,
    month: thisMonth(),
    incomes: [],
    fixed: [],
    expenses: [],
    shifts: [],
    settings: { wage: 0, dayHours: 3.5, overtimePercent: 130, payDay: 23, payLag: 0 },
  };
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function isoToday() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addMonths(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function formatMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("nl-NL", { month: "long", year: "numeric" });
}

function formatDay(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
}

function monthMeta(ym) {
  const [y, m] = ym.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  const today = new Date();
  const current = today.getFullYear() === y && today.getMonth() + 1 === m;
  return { days, day: current ? today.getDate() : null };
}

function money(n) {
  return euro.format(Number.isFinite(n) ? n : 0);
}

function amountToInput(n) {
  return Number(n || 0).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function parseAmount(raw) {
  if (typeof raw === "number") return raw;
  if (raw == null) return NaN;
  let s = String(raw).trim().replace(/€/g, "").replace(/\u00a0/g, "").replace(/\s/g, "");
  if (!s) return NaN;
  s = s.replace(/^\+/, "");
  const neg = s.startsWith("-") || s.endsWith("-");
  s = s.replace(/-/g, "");
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return neg ? -n : n;
}

function toCents(n) {
  return Math.round(Number(n) * 100);
}

function sumCents(list, pick) {
  return list.reduce((sum, item) => sum + toCents(pick(item)), 0);
}

function catMeta(id, list) {
  return (list || SPEND_CATS).find((c) => c.id === id) || SPEND_CATS[SPEND_CATS.length - 1];
}

function guessSpendCategory(name) {
  const text = String(name || "").toLowerCase();
  for (const [rule, id] of CATEGORY_RULES) {
    if (rule.test(text)) return id;
  }
  return "overig";
}

function guessIncomeCategory(name) {
  const text = String(name || "").toLowerCase();
  if (/salaris|loon|werkgever/.test(text)) return "salaris";
  if (/studiefinanciering|stufi|duo|school/.test(text)) return "studiefinanciering";
  if (/toeslag/.test(text)) return "toeslag";
  if (/uitkering|\buwv\b/.test(text)) return "uitkering";
  if (/freelance|factuur/.test(text)) return "freelance";
  return "overig";
}

function incomeInMonth(item, ym) {
  if (item.kind === "once") return (item.date || "").slice(0, 7) === ym;
  if (item.start && item.start > ym) return false;
  return true;
}

function fixedActiveInMonth(item, ym) {
  if (!item.active) return false;
  if (item.start && item.start > ym) return false;
  return true;
}

function itemDay(value) {
  const day = Math.round(Number(value));
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  return day;
}

function readDay(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return itemDay(raw);
}

function dayPhrase(day, ym) {
  if (!day) return "elke maand";
  const [year, month] = ym.split("-").map(Number);
  const pay = actualPayDate(year, month - 1, day);
  if (pay.shifted) return `elke ${day}e · maandag ${formatDay(isoFromDate(pay.date))}`;
  return `elke ${day}e`;
}
function normalizePayday(value) {
  const day = Math.round(Number(value));
  if (!Number.isFinite(day) || day < 1 || day > 31) return 23;
  return day;
}

function normalizeLag(value) {
  const lag = Math.round(Number(value));
  if (!Number.isFinite(lag) || lag < 0) return 0;
  return Math.min(12, lag);
}

function isoFromDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function clampedDate(year, monthIndex, day) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, last));
}

function actualPayDate(year, monthIndex, payday) {
  const nominal = clampedDate(year, monthIndex, payday);
  const date = new Date(nominal.getFullYear(), nominal.getMonth(), nominal.getDate());
  const dow = date.getDay();
  if (dow === 6) date.setDate(date.getDate() + 2);
  else if (dow === 0) date.setDate(date.getDate() + 1);
  return {
    nominal,
    date,
    shifted: dow === 6 || dow === 0,
    weekend: dow === 6 ? "zaterdag" : dow === 0 ? "zondag" : "",
  };
}

function addDaysIso(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  return isoFromDate(new Date(year, month - 1, day + days));
}

function rawCycle(payday, closeYm) {
  const day = normalizePayday(payday);
  const [year, month] = closeYm.split("-").map(Number);
  const close = actualPayDate(year, month - 1, day);
  const prevAnchor = new Date(year, month - 2, 1);
  const prev = actualPayDate(prevAnchor.getFullYear(), prevAnchor.getMonth(), day);
  if (close.shifted) {
    return {
      start: isoFromDate(new Date(prev.date.getFullYear(), prev.date.getMonth(), prev.date.getDate() + 1)),
      end: isoFromDate(new Date(close.date.getFullYear(), close.date.getMonth(), close.date.getDate() - 1)),
      mondayUntil: false,
    };
  }
  return {
    start: isoFromDate(prev.date),
    end: isoFromDate(close.date),
    mondayUntil: prev.shifted,
  };
}

function resolvedClose(payday, closeYm) {
  const months = [addMonths(closeYm, -1), closeYm, addMonths(closeYm, 1)];
  const ranges = months.map((ym) => ({ ym, ...rawCycle(payday, ym) }));
  for (let i = 0; i < ranges.length - 1; i += 1) {
    if (ranges[i].end < ranges[i + 1].start) continue;
    if (ranges[i].mondayUntil) ranges[i + 1].start = addDaysIso(ranges[i].end, 1);
    else ranges[i].end = addDaysIso(ranges[i + 1].start, -1);
  }
  return ranges[1];
}

function payCycle(payday, ym, lag = 0) {
  const day = normalizePayday(payday);
  const behind = normalizeLag(lag);
  const closeYm = addMonths(ym, -behind);
  const span = resolvedClose(payday, closeYm);
  const [payYear, payMonth] = ym.split("-").map(Number);
  const pay = actualPayDate(payYear, payMonth - 1, day);
  return {
    day,
    lag: behind,
    start: span.start,
    end: span.end,
    payDate: isoFromDate(pay.date),
    nominal: isoFromDate(pay.nominal),
    shifted: pay.shifted,
    weekend: pay.weekend,
  };
}

function salaryMonth(iso, payday, lag = 0) {
  const [year, month] = iso.split("-").map(Number);
  const around = `${year}-${pad(month)}`;
  for (let delta = -3; delta <= 16; delta += 1) {
    const ym = addMonths(around, delta);
    const cycle = payCycle(payday, ym, lag);
    if (cycle.start <= iso && iso <= cycle.end) return ym;
  }
  return around;
}

function ensureSettings(data) {
  const current = data.settings || {};
  return {
    wage: Number(current.wage) || 0,
    dayHours: Number(current.dayHours) > 0 ? Number(current.dayHours) : 3.5,
    overtimePercent: Number(current.overtimePercent) > 0 ? Number(current.overtimePercent) : 130,
    payDay: normalizePayday(current.payDay),
    payLag: normalizeLag(current.payLag),
  };
}

function shiftPay(hours, rules) {
  const wage = Number(rules.wage) || 0;
  const cap = Number(rules.dayHours) > 0 ? Number(rules.dayHours) : 3.5;
  const factor = (Number(rules.overtimePercent) > 0 ? Number(rules.overtimePercent) : 130) / 100;
  const worked = Math.max(0, Number(hours) || 0);
  const normal = Math.min(worked, cap);
  const extra = Math.max(0, worked - cap);
  const normalCents = Math.round(normal * wage * 100);
  const extraCents = Math.round(extra * wage * factor * 100);
  return { normal, extra, normalCents, extraCents, totalCents: normalCents + extraCents };
}

function parseHours(raw) {
  const value = String(raw ?? "").trim().replace(/\s/g, "");
  const clock = value.match(/^(\d+):(\d{1,2})$/);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  return parseAmount(value);
}

function formatHours(n) {
  return (Number(n) || 0).toLocaleString("nl-NL", { maximumFractionDigits: 2 });
}

function summarize(data, ym) {
  const rules = ensureSettings(data);
  const incomes = data.incomes.filter((item) => incomeInMonth(item, ym));
  const fixed = data.fixed.filter((item) => fixedActiveInMonth(item, ym));
  const monthExpenses = data.expenses
    .filter((item) => (item.date || "").slice(0, 7) === ym)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.name.localeCompare(b.name, "nl")));
  const spending = monthExpenses.filter((item) => !item.covered);
  const cycle = payCycle(rules.payDay, ym, rules.payLag);
  const withPay = (item) => ({ ...item, pay: shiftPay(item.hours, rules) });
  const shifts = (data.shifts || [])
    .filter((item) => item.date >= cycle.start && item.date <= cycle.end)
    .map(withPay)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const carried = (data.shifts || [])
    .filter((item) => (item.date || "").slice(0, 7) === ym && (item.date < cycle.start || item.date > cycle.end))
    .map(withPay)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const workCents = shifts.reduce((sum, item) => sum + item.pay.totalCents, 0);
  const workHours = shifts.reduce((sum, item) => sum + (Number(item.hours) || 0), 0);
  const extraHours = shifts.reduce((sum, item) => sum + item.pay.extra, 0);
  const incomeCents = sumCents(incomes, (item) => item.amount) + workCents;
  const fixedCents = sumCents(fixed, (item) => item.amount);
  const spendCents = sumCents(spending, (item) => item.amount);
  const leftCents = incomeCents - fixedCents - spendCents;
  return {
    incomes,
    fixed,
    monthExpenses,
    spending,
    shifts,
    carried,
    cycle,
    rules,
    workCents,
    workHours,
    extraHours,
    incomeCents,
    fixedCents,
    spendCents,
    leftCents,
    income: incomeCents / 100,
    fixedTotal: fixedCents / 100,
    spend: spendCents / 100,
    left: leftCents / 100,
    free: (incomeCents - fixedCents) / 100,
  };
}

function hasData(data = state) {
  return data.incomes.length + data.fixed.length + data.expenses.length + (data.shifts || []).length > 0;
}

function hasSavedWork(data = state) {
  if (!data) return false;
  const settings = data.settings || {};
  return (
    (data.incomes?.length || 0) + (data.fixed?.length || 0) + (data.expenses?.length || 0) + (data.shifts?.length || 0) > 0 ||
    Number(settings.wage) > 0
  );
}

function readLocal() {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return null;
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("kasboek", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("data")) request.result.createObjectStore("data");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet() {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const request = db.transaction("data", "readonly").objectStore("data").get(KEY);
      request.onsuccess = () => resolve(sanitize(request.result));
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSet(data) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const request = db.transaction("data", "readwrite").objectStore("data").put(data, KEY);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  } catch {
    /* de telefoon bewaart dan nog steeds de andere kopie */
  }
}

function dataUrl() {
  return new URL("./kasboek-gegevens.json", location.href).href;
}

async function cacheGet() {
  try {
    const cache = await caches.open("kasboek-gegevens");
    const response = await cache.match(dataUrl());
    if (!response) return null;
    return sanitize(await response.json());
  } catch {
    return null;
  }
}

async function cacheSet(data) {
  try {
    const cache = await caches.open("kasboek-gegevens");
    await cache.put(dataUrl(), new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } }));
  } catch {
    /* niet elke browser laat deze extra kopie toe */
  }
}

function richest(copies) {
  return copies.filter(Boolean).sort((a, b) => {
    const score = (item) => (hasSavedWork(item) ? 1e15 : 0) + (Number(item.updatedAt) || 0);
    return score(b) - score(a);
  })[0] || null;
}

function sanitize(data) {
  if (!data || data.version !== 1) return null;
  if (!Array.isArray(data.incomes) || !Array.isArray(data.fixed) || !Array.isArray(data.expenses)) return null;
  data.month = data.month || thisMonth();
  data.updatedAt = Number(data.updatedAt) || 0;
  data.shifts = Array.isArray(data.shifts) ? data.shifts : [];
  data.settings = ensureSettings(data);
  return data;
}

let trusted = false;

function writeLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    toast("Opslaan lukte niet. Je browser blokkeert lokale opslag.");
  }
}

function remember(options = {}) {
  if (!options.wipe && !hasSavedWork(state)) {
    if (!trusted) return;
  }
  if (hasSavedWork(state)) trusted = true;
  writeLocal();
  idbSet(state);
  cacheSet(state);
}

function save() {
  remember();
}

function commit(options = {}) {
  state.updatedAt = Date.now();
  remember(options);
  render();
}

function enqueueSync(task) {
  syncChain = syncChain.then(task, task);
  return syncChain;
}

async function push() {
  try {
    const response = await fetch("/api/kasboek", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state),
    });
    if (!response.ok) throw new Error("put");
    link.mode = "shared";
  } catch {
    if (location.protocol !== "file:") link.mode = "local";
  }
}

async function pull() {
  let info = null;
  let remote = null;
  try {
    info = await fetch("/api/info").then((response) => response.json());
    const response = await fetch("/api/kasboek");
    remote = response.ok ? await response.json() : null;
  } catch {
    link.mode = "local";
    link.urls = [];
    return;
  }
  link.mode = "shared";
  link.urls = Array.isArray(info?.urls) ? info.urls : [];
  const remoteData = sanitize(remote);
  const localAt = Number(state.updatedAt) || 0;
  const remoteAt = remoteData?.updatedAt || 0;
  if (remoteData && remoteAt >= localAt) {
    const viewing = state.month;
    state = remoteData;
    state.month = viewing || remoteData.month || thisMonth();
    writeLocal();
  } else if (hasData() && (!remoteData || localAt > remoteAt)) {
    await push();
  }
}

function h(tag, props, ...children) {
  const svg = ["svg", "circle", "path", "g", "rect", "line", "text"].includes(tag);
  const node = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  let pendingValue;
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.setAttribute("class", value);
    else if (key === "dataset") {
      for (const [dataKey, dataValue] of Object.entries(value)) node.dataset[dataKey] = String(dataValue);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "value") pendingValue = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  if (pendingValue != null && "value" in node) node.value = String(pendingValue);
  return node;
}

function icon(name) {
  const paths = { left: "M13 4 L7 10 L13 16", right: "M7 4 L13 10 L7 16" };
  return h(
    "svg",
    { viewBox: "0 0 20 20", class: "icon", "aria-hidden": "true" },
    h("path", {
      d: paths[name],
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
}

function percentOf(part, whole) {
  if (!whole) return "";
  return `${Math.round((part / whole) * 100)}% van je inkomen`;
}

function render() {
  const root = document.getElementById("app");
  const focusId = document.activeElement?.id;
  const selStart = document.activeElement?.selectionStart;
  const selEnd = document.activeElement?.selectionEnd;
  root.replaceChildren(view());
  if (!focusId) return;
  const next = document.getElementById(focusId);
  if (!next) return;
  next.focus();
  if (typeof selStart === "number" && next.setSelectionRange) {
    try {
      next.setSelectionRange(selStart, selEnd);
    } catch {
      /* niet elk veld heeft een selectie */
    }
  }
}

function view() {
  const summary = summarize(state, state.month);
  const fresh = !hasData();
  const meta = monthMeta(state.month);
  const parts = barParts(summary);

  return h("main", { class: "app" }, [
    h("header", { class: "top" }, [
      h("div", { class: "brand" }, [
        h("div", { class: "mark", "aria-hidden": "true" }, "€"),
        h("div", {}, [h("strong", {}, "Kasboek"), h("span", {}, "Uren, inkomen en wat je overhoudt")]),
      ]),
      h("div", { class: "actions no-print" }, [
        h("button", { class: "btn", type: "button", onClick: openImport }, "Importeer bank-CSV"),
        meerMenu(),
      ]),
    ]),
    fresh ? welcome() : null,
    h("section", { class: summary.leftCents < 0 && !fresh ? "hero deficit" : "hero" }, [
      h("div", { class: "hero-top" }, [
        h("div", { class: "month-nav" }, [
          h("button", { class: "icon-btn", type: "button", "aria-label": "Vorige maand", onClick: () => shiftMonth(-1) }, icon("left")),
          h("p", { class: "month-label" }, formatMonth(state.month)),
          h("button", { class: "icon-btn", type: "button", "aria-label": "Volgende maand", onClick: () => shiftMonth(1) }, icon("right")),
        ]),
        h("p", { class: "day-note" }, meta.day ? `Dag ${meta.day} van ${meta.days}` : `${meta.days} dagen`),
      ]),
      h("p", { class: "eyebrow" }, "Deze maand"),
      h("h1", {}, fresh ? "Nog geen overzicht" : summary.leftCents < 0 ? "Je komt tekort" : "Je houdt over"),
      h("p", { class: "hero-amount", dataset: { testid: "left" } }, money(summary.left)),
      h("p", { class: "lede" }, leftoverCopy(summary, fresh)),
      h(
        "p",
        { class: "formula" },
        fresh
          ? "Overhouden = inkomen − vaste lasten − uitgaven"
          : `${money(summary.income)} inkomen − ${money(summary.fixedTotal)} vaste lasten − ${money(summary.spend)} uitgaven`
      ),
      parts.length ? h("div", { class: "stack", "aria-hidden": "true" }, parts.map((part) => h("span", { style: `width:${part.pct}%;background:${part.color}` }))) : null,
      h("ul", { class: "legend" }, [
        h("li", {}, [h("i", { class: "swatch", style: "background:#e0b15a" }), `Vaste lasten ${money(summary.fixedTotal)}`]),
        h("li", {}, [h("i", { class: "swatch", style: "background:#e07a5f" }), `Uitgaven ${money(summary.spend)}`]),
        h("li", {}, [h("i", { class: "swatch", style: "background:#b7e0cb" }), summary.leftCents < 0 ? `Tekort ${money(Math.abs(summary.left))}` : `Over ${money(Math.max(0, summary.left))}`]),
      ]),
    ]),
    h("section", { class: "stats" }, [
      statButton(
        "Inkomen",
        summary.income,
        summary.workCents ? `waarvan ${money(summary.workCents / 100)} uit uren` : summary.incomes.length ? `${summary.incomes.length} bron${summary.incomes.length === 1 ? "" : "nen"}` : "Nog niets",
        "inkomsten",
        "income"
      ),
      statButton("Vaste lasten", summary.fixedTotal, percentOf(summary.fixedTotal, summary.income) || "Elke maand", "vaste-lasten", "fixed"),
      statButton("Uitgaven", summary.spend, percentOf(summary.spend, summary.income) || "Los van je vaste lasten", "uitgaven", "spend"),
    ]),
    h("section", { class: "grid" }, [
      hoursPanel(summary),
      incomePanel(summary),
      fixedPanel(summary),
      expensePanel(summary),
    ]),
    phonePanel(),
    h(
      "p",
      { class: "note" },
      "Alles blijft op dit toestel bewaard, ook als de app wordt bijgewerkt en ook zonder wifi. Je bankwachtwoord vul je hier nooit in: een CSV uit je bank importeer je zelf."
    ),
  ]);
}

function leftoverCopy(summary, fresh) {
  if (fresh) return "Zet je inkomen en vaste lasten erbij. Dan zie je hier wat je deze maand overhoudt.";
  if (summary.incomeCents <= 0 && summary.fixedCents + summary.spendCents > 0) {
    return "Er staat nog geen inkomen voor deze maand. Voeg het toe, dan klopt wat je overhoudt.";
  }
  if (summary.fixedCents > summary.incomeCents && summary.incomeCents > 0) {
    return "Je vaste lasten zijn hoger dan je inkomen.";
  }
  if (summary.leftCents < 0) return `Na je vaste lasten kon je ${money(summary.free)} uitgeven. Je zit er ${money(Math.abs(summary.left))} overheen.`;
  if (summary.leftCents === 0) return "Je komt deze maand precies uit.";
  return `Na je vaste lasten kun je ${money(summary.free)} uitgeven. Daarvan is ${money(summary.spend)} op, dus dit houd je over.`;
}

function barParts(summary) {
  const { incomeCents, fixedCents, spendCents, leftCents } = summary;
  if (incomeCents <= 0 && fixedCents <= 0 && spendCents <= 0) return [];
  const total = Math.max(incomeCents, fixedCents + spendCents, 1);
  return [
    { color: "#e0b15a", cents: fixedCents },
    { color: "#e07a5f", cents: spendCents },
    { color: "#b7e0cb", cents: Math.max(0, leftCents) },
  ]
    .filter((part) => part.cents > 0)
    .map((part) => ({ ...part, pct: (part.cents / total) * 100 }));
}

function statButton(label, amount, sub, target, testid) {
  return h(
    "button",
    {
      class: "stat",
      type: "button",
      onClick: () => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    },
    [
      h("span", {}, label),
      h("strong", { dataset: { testid } }, money(amount)),
      h("em", {}, sub),
    ]
  );
}

function phonePanel() {
  return h("details", { class: "phone", open: hasData() ? null : true }, [
    h("summary", {}, "Zet Kasboek op je beginscherm"),
    h("ol", { class: "phone-steps" }, [
      h("li", {}, "Op een iPhone: open deze pagina in Safari, niet in WhatsApp. Tik op de deelknop en kies Zet op beginscherm."),
      h("li", {}, "Op Android: open deze pagina in Chrome, tik op het menu en kies Toevoegen aan startscherm."),
      h("li", {}, "Open Kasboek daarna via het icoon. Je computer mag uit staan."),
    ]),
    h("p", {}, "Iedereen heeft een eigen kasboek. Jouw uurloon, uren en bedragen blijven op dit toestel, ook als de app wordt bijgewerkt."),
  ]);
}

function welcome() {
  return h("section", { class: "welcome" }, [
    h("div", {}, [
      h("p", { class: "welcome-title" }, "Begin met je maand"),
      h("p", {}, "Vul je uurloon en je uren in. Daarna zie je wat normaal is, wat extra is, en wat je overhoudt."),
    ]),
    h("div", { class: "welcome-actions no-print" }, [
      h("button", { class: "btn", type: "button", onClick: () => openShift() }, "Uren"),
      h("button", { class: "btn secondary", type: "button", onClick: () => openIncome() }, "Inkomen"),
      h("button", { class: "btn secondary", type: "button", onClick: () => openFixed() }, "Vaste last"),
      h("button", { class: "btn secondary", type: "button", onClick: loadDemo }, "Laad voorbeeld"),
    ]),
  ]);
}

function meerMenu() {
  return h("details", { class: "menu" }, [
    h("summary", {}, "Meer"),
    h("div", { class: "menu-pop" }, [
      h("button", { type: "button", onClick: exportBackup }, "Backup downloaden"),
      h("button", { type: "button", onClick: () => document.getElementById("backup-file").click() }, "Backup terugzetten"),
      h("button", { type: "button", onClick: loadDemo }, "Voorbeeld laden"),
      h("button", { type: "button", class: "danger-text", onClick: clearAll }, "Alles wissen"),
      h("input", {
        id: "backup-file",
        type: "file",
        accept: "application/json,.json",
        hidden: true,
        onChange: (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) restoreBackup(file);
        },
      }),
    ]),
  ]);
}

function hoursPanel(summary) {
  const rules = summary.rules;
  return h("article", { class: "panel span-2", id: "uren" }, [
    h("div", { class: "panel-head" }, [
      h("h2", {}, "Gewerkte uren"),
      h("button", { class: "btn small no-print", type: "button", onClick: () => openShift() }, "Uren invullen"),
    ]),
    h("p", { class: "rule" }, `De eerste ${formatHours(rules.dayHours)} uur op een dag zijn je normale uurloon. Alles daarboven telt voor ${formatHours(rules.overtimePercent)}%.`),
    h("div", { class: "wage-row no-print" }, [
      h("label", { class: "field wage-field" }, [
        "Jouw uurloon",
        h("input", {
          id: "wage-input",
          type: "text",
          inputmode: "decimal",
          placeholder: "bijvoorbeeld 14,50",
          value: rules.wage ? amountToInput(rules.wage) : "",
          autocomplete: "off",
          onBlur: saveWage,
          onKeydown: (event) => {
            if (event.key === "Enter") event.target.blur();
          },
        }),
      ]),
      h("label", { class: "field wage-field payday-field" }, [
        "Uitbetaaldag",
        h("input", {
          id: "payday-input",
          type: "text",
          inputmode: "numeric",
          placeholder: "23",
          value: String(rules.payDay),
          autocomplete: "off",
          onBlur: savePayday,
          onKeydown: (event) => {
            if (event.key === "Enter") event.target.blur();
          },
        }),
      ]),
      h("button", { class: "btn secondary small", type: "button", onClick: openPayRules }, "Drempel aanpassen"),
    ]),
    h("div", { class: "lag-row no-print" }, [
      h("label", { class: "lag-check" }, [
        h("input", {
          type: "checkbox",
          checked: rules.payLag > 0,
          onChange: (event) => savePayLag(event.target.checked ? 1 : 0),
        }),
        "Mijn salaris loopt achter",
      ]),
      rules.payLag > 0
        ? h("label", { class: "field wage-field payday-field lag-months" }, [
            "Hoeveel maanden",
            h("input", {
              id: "lag-input",
              type: "text",
              inputmode: "numeric",
              value: String(rules.payLag),
              autocomplete: "off",
              onBlur: savePayLagAmount,
              onKeydown: (event) => {
                if (event.key === "Enter") event.target.blur();
              },
            }),
          ])
        : null,
    ]),
    paydayCard(summary),
    summary.shifts.length
      ? summary.shifts.map((shift) => shiftRow(shift))
      : summary.carried.length
        ? null
        : h("p", { class: "empty" }, rules.payLag > 0 ? `Nog geen uren voor dit salaris. Je krijgt ze ${rules.payLag} maand${rules.payLag === 1 ? "" : "en"} later.` : "Nog geen uren voor dit salaris. Uren vanaf de uitbetaaldag tellen de maand erna mee."),
    summary.carried.length
      ? [
          h("p", { class: "empty" }, "Deze uren horen niet bij deze maand."),
          ...summary.carried.map((shift) => shiftRow(shift, `telt mee in ${formatMonth(salaryMonth(shift.date, rules.payDay, rules.payLag))}`)),
        ]
      : null,
    h("div", { class: "total-line" }, [
      h("span", {}, summary.extraHours > 0 ? `Dit salaris ${formatHours(summary.workHours)} uur, waarvan ${formatHours(summary.extraHours)} extra` : `Dit salaris ${formatHours(summary.workHours)} uur`),
      h("span", { dataset: { testid: "work-pay" } }, money(summary.workCents / 100)),
    ]),
  ]);
}

function shiftRow(shift, extraNote) {
  return entryButton(
    { name: formatDay(shift.date), amount: shift.pay.totalCents / 100 },
    { color: shift.pay.extra > 0 ? "#c45c3e" : "#1f6b4a" },
    true,
    () => openShift(shift),
    [
      `${formatHours(shift.hours)} uur`,
      shift.pay.extra > 0 ? `${formatHours(shift.pay.normal)} normaal + ${formatHours(shift.pay.extra)} extra` : "allemaal normaal",
      extraNote || null,
      shift.note || null,
    ]
  );
}

function paydayCard(summary) {
  const cycle = summary.cycle;
  const today = isoToday();
  const open = today >= cycle.start && today <= cycle.end;
  const when = formatDay(cycle.payDate);
  const range = `${formatDay(cycle.start)} t/m ${formatDay(cycle.end)}`;
  const hours =
    summary.extraHours > 0
      ? `${formatHours(summary.workHours)} uur, waarvan ${formatHours(summary.extraHours)} extra`
      : `${formatHours(summary.workHours)} uur`;
  let title = `Verdiend voor ${when}`;
  let detail = `${hours}, van ${range}. Dit krijg je op ${when}.`;
  if (today < cycle.start && summary.workHours === 0) {
    title = "Deze uitbetaling is nog niet begonnen";
    detail = `Uren van ${formatDay(cycle.start)} t/m ${formatDay(cycle.end)} tellen mee. Uitbetaald op ${when}.`;
  } else if (today < cycle.start) {
    title = `Al verdiend voor ${when}`;
    detail = `${hours}. Dit krijg je op ${when}.`;
  } else if (!open) {
    title = `Uitbetaald op ${when}`;
    detail = `${hours}, van ${range}.`;
  } else if (summary.workHours === 0) {
    title = `Nog niets verdiend voor ${when}`;
    detail = `Uren van ${formatDay(cycle.start)} t/m vandaag tellen mee.`;
  }
  return h("div", { class: "payday" }, [
    h("div", {}, [
      h("p", { class: "eyebrow" }, [cycle.shifted ? `Maandag erna, want de ${cycle.day}e is ${cycle.weekend}` : `Elke maand op de ${cycle.day}e`, cycle.lag > 0 ? ` · ${cycle.lag} maand${cycle.lag === 1 ? "" : "en"} later` : ""].join("")),
      h("p", { class: "payday-title" }, title),
      h("p", { class: "rule" }, detail),
    ]),
    h("strong", { dataset: { testid: "payday-earned" } }, money(summary.workCents / 100)),
  ]);
}

function savePayLag(lag) {
  const payLag = normalizeLag(lag);
  if (payLag === ensureSettings(state).payLag) return;
  state.settings = { ...ensureSettings(state), payLag };
  commit();
  toast(payLag === 0 ? "Salaris telt mee in de maand van uitbetaling." : `Salaris loopt ${payLag} maand${payLag === 1 ? "" : "en"} achter.`);
}

function savePayLagAmount(event) {
  const value = Math.round(parseAmount(event.target.value));
  if (!Number.isFinite(value) || value < 1 || value > 12) {
    toast("Kies 1 t/m 12 maanden.");
    event.target.value = String(ensureSettings(state).payLag || 1);
    return;
  }
  savePayLag(value);
}

function savePayday(event) {
  const value = Math.round(parseAmount(event.target.value));
  if (!Number.isFinite(value) || value < 1 || value > 31) {
    toast("Kies een dag van 1 t/m 31.");
    event.target.value = String(ensureSettings(state).payDay);
    return;
  }
  if (value === ensureSettings(state).payDay) return;
  state.settings = { ...ensureSettings(state), payDay: value };
  commit();
  toast("Uitbetaaldag opgeslagen.");
}

function saveWage(event) {
  const value = parseAmount(event.target.value);
  if (!Number.isFinite(value) || value < 0) {
    toast("Vul een uurloon van 0 of hoger in.");
    return;
  }
  const wage = roundMoney(value);
  if (wage === ensureSettings(state).wage) return;
  state.settings = { ...ensureSettings(state), wage };
  commit();
  toast("Uurloon opgeslagen.");
}

function openShift(item) {
  const draft = item
    ? { ...item, hours: formatHours(item.hours) }
    : { date: defaultDate(), hours: "", note: "" };
  openForm({
    title: item ? "Uren wijzigen" : "Uren invullen",
    draft,
    fields: [
      { key: "date", label: "Datum", type: "date" },
      { key: "hours", label: "Gewerkte uren", type: "text", placeholder: "4 of 4:30" },
      { key: "note", label: "Notitie", type: "text", placeholder: "niet verplicht" },
    ],
    submitLabel: "Opslaan",
    onDelete: item ? () => removeItem("shifts", item.id) : null,
    onSubmit: (values) => {
      const hours = parseHours(values.hours);
      if (!values.date) return "Kies een datum.";
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return "Vul je uren in, bijvoorbeeld 4 of 4:30.";
      const next = {
        id: item?.id || uid(),
        date: values.date,
        hours: Math.round(hours * 100) / 100,
        note: values.note || "",
      };
      const sameDay = state.shifts.findIndex((shift) => shift.date === next.date && shift.id !== next.id);
      if (sameDay >= 0) {
        next.id = state.shifts[sameDay].id;
        state.shifts[sameDay] = next;
      } else {
        upsert("shifts", next);
      }
      state.month = salaryMonth(next.date, ensureSettings(state).payDay, ensureSettings(state).payLag);
      toast("Uren opgeslagen.");
    },
  });
}

function openPayRules() {
  const rules = ensureSettings(state);
  openForm({
    title: "Wanneer telt extra loon",
    draft: { dayHours: formatHours(rules.dayHours), overtimePercent: formatHours(rules.overtimePercent) },
    fields: [
      { key: "dayHours", label: "Normale uren per dag", type: "text", placeholder: "3,5" },
      { key: "overtimePercent", label: "Percentage daarboven", type: "text", placeholder: "130" },
    ],
    submitLabel: "Opslaan",
    onSubmit: (values) => {
      const dayHours = parseHours(values.dayHours);
      const overtimePercent = parseAmount(values.overtimePercent);
      if (!Number.isFinite(dayHours) || dayHours <= 0 || dayHours > 24) return "Vul de normale uren in, bijvoorbeeld 3,5.";
      if (!Number.isFinite(overtimePercent) || overtimePercent <= 0) return "Vul het percentage in, bijvoorbeeld 130.";
      state.settings = { ...ensureSettings(state), dayHours, overtimePercent };
      toast("Drempel opgeslagen.");
    },
  });
}

function incomePanel(summary) {
  const rows = state.incomes
    .slice()
    .sort((a, b) => Number(a.kind === "once") - Number(b.kind === "once") || b.amount - a.amount);
  return h("article", { class: "panel", id: "inkomsten" }, [
    h("div", { class: "panel-head" }, [
      h("h2", {}, "Inkomsten"),
      h("button", { class: "btn small no-print", type: "button", onClick: () => openIncome() }, "Toevoegen"),
    ]),
    rows.length
      ? rows.map((item) => entryButton(item, catMeta(item.category, INCOME_CATS), incomeInMonth(item, state.month), () => openIncome(item), [
          item.kind === "once" ? formatDay(item.date) : dayPhrase(itemDay(item.payDay), state.month),
          catMeta(item.category, INCOME_CATS).label,
          item.start ? `vanaf ${formatMonth(item.start)}` : null,
        ]))
      : summary.workCents > 0
        ? null
        : h("p", { class: "empty" }, "Nog geen vast inkomen. Gewerkte uren tellen hier vanzelf mee."),
    summary.workCents > 0
      ? entryButton(
          { name: "Gewerkte uren", amount: summary.workCents / 100 },
          { color: "#1f6b4a" },
          true,
          () => document.getElementById("uren")?.scrollIntoView({ behavior: "smooth", block: "start" }),
          [`${formatHours(summary.workHours)} uur in dit salaris`]
        )
      : null,
    h("div", { class: "total-line" }, [h("span", {}, "Telt mee deze maand"), h("span", {}, money(summary.income))]),
  ]);
}

function fixedPanel(summary) {
  const rows = state.fixed.slice().sort((a, b) => Number(b.active) - Number(a.active) || b.amount - a.amount);
  return h("article", { class: "panel", id: "vaste-lasten" }, [
    h("div", { class: "panel-head" }, [
      h("h2", {}, "Vaste lasten"),
      h("button", { class: "btn small no-print", type: "button", onClick: () => openFixed() }, "Toevoegen"),
    ]),
    rows.length
      ? rows.map((item) => {
          const meta = catMeta(item.category);
          const counts = fixedActiveInMonth(item, state.month);
          return h("div", { class: counts ? "item" : "item off" }, [
            h("i", { class: "dot", style: `background:${meta.color}` }),
            h("button", { class: "item-main", type: "button", onClick: () => openFixed(item) }, [
              h("span", { class: "item-name" }, item.name),
              h("span", { class: "item-meta" }, [meta.label, item.start ? `vanaf ${formatMonth(item.start)}` : dayPhrase(itemDay(item.payDay), state.month), item.active ? null : "uit"].filter(Boolean).join(" · ")),
            ]),
            h("div", { class: "item-right" }, [
              h("div", { class: "amount" }, money(item.amount)),
              h("div", { class: "item-tools no-print" }, [
                h(
                  "button",
                  {
                    class: item.active ? "switch on" : "switch",
                    type: "button",
                    role: "switch",
                    "aria-checked": item.active ? "true" : "false",
                    "aria-label": `${item.name} ${item.active ? "uitzetten" : "aanzetten"}`,
                    onClick: () => {
                      item.active = !item.active;
                      commit();
                    },
                  },
                  h("i", {})
                ),
                h("button", { class: "btn ghost", type: "button", onClick: () => openFixed(item) }, "Wijzig"),
              ]),
            ]),
          ]);
        })
      : h("p", { class: "empty" }, "Nog geen vaste lasten. Huur, verzekering, energie en abonnementen horen hier."),
    h("div", { class: "total-line" }, [h("span", {}, "Telt mee deze maand"), h("span", {}, money(summary.fixedTotal))]),
  ]);
}

function entryButton(item, meta, active, onEdit, metaParts) {
  return h("button", { class: active ? "item" : "item off", type: "button", onClick: onEdit }, [
    h("i", { class: "dot", style: `background:${meta.color}` }),
    h("span", { class: "item-copy" }, [
      h("span", { class: "item-name" }, item.name),
      h("span", { class: "item-meta" }, metaParts.filter(Boolean).join(" · ")),
    ]),
    h("span", { class: "item-right amount" }, money(item.amount)),
  ]);
}

function expensePanel(summary) {
  const query = ui.query.trim().toLowerCase();
  const visible = summary.spending.filter((item) => !query || item.name.toLowerCase().includes(query) || catMeta(item.category).label.toLowerCase().includes(query));
  const covered = summary.monthExpenses.filter((item) => item.covered);
  const groups = new Map();
  for (const item of visible) {
    const id = item.category || "overig";
    groups.set(id, (groups.get(id) || 0) + item.amount);
  }
  const cats = [...groups.entries()].sort((a, b) => b[1] - a[1]);

  return h("article", { class: "panel span-2", id: "uitgaven" }, [
    h("div", { class: "panel-head" }, [
      h("h2", {}, "Uitgaven"),
      h("div", { class: "row-actions no-print" }, [
        h("input", {
          id: "expense-search",
          class: "search",
          type: "search",
          placeholder: "Zoek uitgave",
          value: ui.query,
          "aria-label": "Zoek uitgave",
          onInput: (event) => {
            ui.query = event.target.value;
            render();
          },
        }),
        h("button", { class: "btn small", type: "button", onClick: () => openExpense() }, "Toevoegen"),
      ]),
    ]),
    cats.length
      ? h(
          "div",
          { class: "cats" },
          cats.map(([id, amount]) => {
            const meta = catMeta(id);
            return h("div", { class: "cat-row" }, [
              h("span", {}, meta.label),
              h("div", { class: "cat-track" }, h("span", { style: `width:${(amount / (cats[0][1] || 1)) * 100}%;background:${meta.color}` })),
              h("strong", {}, money(amount)),
            ]);
          })
        )
      : null,
    visible.length
      ? visible.map((item) => entryButton(item, catMeta(item.category), true, () => openExpense(item), [formatDay(item.date), catMeta(item.category).label]))
      : h("p", { class: "empty" }, query ? "Geen uitgave met die zoekterm." : "Nog geen losse uitgaven deze maand."),
    covered.length
      ? h("details", { class: "covered" }, [
          h("summary", {}, `Niet dubbel geteld (${covered.length}) — hoort bij je vaste lasten`),
          ...covered.map((item) => entryButton(item, catMeta(item.category), false, () => openExpense(item), [formatDay(item.date), "telt niet nog een keer"])),
        ])
      : null,
    h("div", { class: "total-line" }, [h("span", {}, "Uitgaven deze maand"), h("span", { dataset: { testid: "spend-total" } }, money(summary.spend))]),
  ]);
}

function shiftMonth(delta) {
  state.month = addMonths(state.month, delta);
  commit();
}

function openIncome(item) {
  const draft = item
    ? { ...item }
    : { name: "", amount: "", kind: "monthly", start: "", date: defaultDate(), category: "salaris", payDay: "23" };
  openForm({
    title: item ? "Inkomen wijzigen" : "Inkomen toevoegen",
    draft,
    fields: (values) => [
      { key: "name", label: "Naam", type: "text", placeholder: "Salaris" },
      { key: "amount", label: "Bedrag", type: "amount" },
      { key: "category", label: "Soort", type: "select", options: INCOME_CATS },
      {
        key: "kind",
        label: "Hoe vaak",
        type: "choice",
        options: [
          { id: "monthly", label: "Elke maand" },
          { id: "once", label: "Eenmalig" },
        ],
      },
      values.kind === "once"
        ? { key: "date", label: "Datum", type: "date" }
        : { key: "payDay", label: "Welke dag van de maand", type: "text", inputmode: "numeric", placeholder: "23", hint: "1 t/m 31. Valt die dag in het weekend, dan is het de maandag erna." },
      values.kind === "once"
        ? null
        : { key: "start", label: "Vanaf maand", type: "month", hint: "Leeg laten = telt elke maand mee" },
    ].filter(Boolean),
    submitLabel: "Opslaan",
    onDelete: item ? () => removeItem("incomes", item.id) : null,
    onSubmit: (values) => {
      const check = requireNameAmount(values);
      if (check) return check;
      if (values.kind === "once" && !values.date) return "Kies een datum.";
      const monthly = values.kind !== "once";
      const payDay = monthly ? readDay(values.payDay) : "";
      if (monthly && payDay == null) return "Kies een dag van 1 t/m 31.";
      const next = {
        id: item?.id || uid(),
        name: values.name,
        amount: roundMoney(values.amount),
        kind: monthly ? "monthly" : "once",
        category: values.category || "overig",
        start: monthly ? values.start || "" : "",
        date: monthly ? "" : values.date,
        payDay: monthly ? payDay : "",
      };
      upsert("incomes", next);
      toast(item ? "Inkomen bijgewerkt." : "Inkomen toegevoegd.");
    },
  });
}

function openFixed(item) {
  const draft = item
    ? { ...item, amount: item.amount }
    : { name: "", amount: "", category: "wonen", start: "", active: true, payDay: "1" };
  openForm({
    title: item ? "Vaste last wijzigen" : "Vaste last toevoegen",
    draft,
    fields: [
      { key: "name", label: "Naam", type: "text", placeholder: "Huur" },
      { key: "amount", label: "Bedrag per maand", type: "amount" },
      { key: "payDay", label: "Welke dag van de maand", type: "text", inputmode: "numeric", placeholder: "1", hint: "1 t/m 31. Valt die dag in het weekend, dan is het de maandag erna." },
      { key: "category", label: "Categorie", type: "select", options: SPEND_CATS },
      { key: "start", label: "Vanaf maand", type: "month", hint: "Leeg laten = telt elke maand mee" },
    ],
    submitLabel: "Opslaan",
    onDelete: item ? () => removeItem("fixed", item.id) : null,
    onSubmit: (values) => {
      const check = requireNameAmount(values);
      if (check) return check;
      const payDay = readDay(values.payDay);
      if (payDay == null) return "Kies een dag van 1 t/m 31.";
      upsert("fixed", {
        id: item?.id || uid(),
        name: values.name,
        amount: roundMoney(values.amount),
        category: values.category || "overig",
        start: values.start || "",
        active: item ? item.active : true,
        payDay,
      });
      toast(item ? "Vaste last bijgewerkt." : "Vaste last toegevoegd.");
    },
  });
}

function openExpense(item) {
  const draft = item
    ? { ...item, covered: Boolean(item.covered) }
    : { name: "", amount: "", date: defaultDate(), category: "boodschappen", covered: false };
  openForm({
    title: item ? "Uitgave wijzigen" : "Uitgave toevoegen",
    draft,
    fields: [
      { key: "name", label: "Naam", type: "text", placeholder: "Boodschappen" },
      { key: "amount", label: "Bedrag", type: "amount" },
      { key: "date", label: "Datum", type: "date" },
      { key: "category", label: "Categorie", type: "select", options: SPEND_CATS },
      { key: "covered", label: "Dit hoort bij mijn vaste lasten, tel het niet nog een keer", type: "checkbox" },
    ],
    submitLabel: "Opslaan",
    onDelete: item ? () => removeItem("expenses", item.id) : null,
    onSubmit: (values) => {
      const check = requireNameAmount(values);
      if (check) return check;
      if (!values.date) return "Kies een datum.";
      upsert("expenses", {
        id: item?.id || uid(),
        name: values.name,
        amount: roundMoney(values.amount),
        date: values.date,
        category: values.category || "overig",
        covered: Boolean(values.covered),
        source: item?.source || "manual",
      });
      if ((values.date || "").slice(0, 7) !== state.month) state.month = values.date.slice(0, 7);
      toast(item ? "Uitgave bijgewerkt." : "Uitgave toegevoegd.");
    },
  });
}

function requireNameAmount(values) {
  if (!String(values.name || "").trim()) return "Vul een naam in.";
  if (!Number.isFinite(values.amount) || values.amount <= 0) return "Vul een bedrag groter dan 0 in.";
  return "";
}

function roundMoney(n) {
  return Math.round(Number(n) * 100) / 100;
}

function defaultDate() {
  const today = isoToday();
  return today.startsWith(state.month) ? today : `${state.month}-01`;
}

function upsert(list, item) {
  const index = state[list].findIndex((row) => row.id === item.id);
  if (index >= 0) state[list][index] = item;
  else state[list].push(item);
}

function removeItem(list, id) {
  state[list] = state[list].filter((row) => row.id !== id);
  commit();
  toast("Verwijderd.");
}

function openForm({ title, draft, fields, submitLabel, onSubmit, onDelete }) {
  const getFields = typeof fields === "function" ? fields : () => fields;
  const dialog = h("dialog", { class: "modal", "aria-labelledby": "dialog-title" });
  const error = h("p", { class: "form-error", id: "form-error" });
  const body = h("div", { class: "fields" });
  const form = h("form", {}, [
    h("h2", { id: "dialog-title" }, title),
    body,
    error,
    h("div", { class: "sheet-actions" }, [
      onDelete
        ? h("button", { class: "btn danger", type: "button", onClick: () => confirmDelete(onDelete) }, "Verwijderen")
        : h("span", {}),
      h("div", { class: "row-actions" }, [
        h("button", { class: "btn secondary", type: "button", onClick: closeModal }, "Annuleren"),
        h("button", { class: "btn", type: "submit" }, submitLabel),
      ]),
    ]),
  ]);

  function paint() {
    body.replaceChildren(...getFields(draft).map((field) => renderField(field, draft, () => {
      Object.assign(draft, readForm(form, getFields(draft)));
      paint();
    })));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    Object.assign(draft, readForm(form, getFields(draft)));
    const result = onSubmit(draft);
    if (result) {
      error.textContent = result;
      return;
    }
    closeModal();
    commit();
  });

  dialog.append(h("div", { class: "sheet" }, form));
  showDialog(dialog);
  paint();
  dialog.querySelector("input, select, textarea")?.focus();
}

function renderField(field, draft, onChoice) {
  const value = draft[field.key];
  if (field.type === "choice") {
    return h("div", { class: "field" }, [
      h("span", {}, field.label),
      h(
        "div",
        { class: "choice" },
        field.options.map((option) =>
          h("label", {}, [
            h("input", {
              type: "radio",
              name: field.key,
              value: option.id,
              checked: (value || field.options[0].id) === option.id,
              onChange: onChoice,
            }),
            option.label,
          ])
        )
      ),
    ]);
  }
  if (field.type === "checkbox") {
    return h("label", { class: "check" }, [
      h("input", { type: "checkbox", name: field.key, checked: Boolean(value) }),
      h("span", {}, field.label),
    ]);
  }
  const control =
    field.type === "select"
      ? h(
          "select",
          { name: field.key },
          field.options.map((option) => h("option", { value: option.id, selected: option.id === (value || field.options[0].id) }, option.label))
        )
      : h("input", {
          name: field.key,
          type: field.type === "amount" ? "text" : field.type,
          inputmode: field.inputmode || (field.type === "amount" ? "decimal" : null),
          placeholder: field.type === "amount" ? "0,00" : field.placeholder || null,
          value: field.type === "amount" && value !== "" && value != null ? amountToInput(value) : value || "",
          autocomplete: "off",
        });
  return h("label", { class: "field" }, [field.label, control, field.hint ? h("span", { class: "hint" }, field.hint) : null]);
}

function readForm(form, fields) {
  const data = {};
  for (const field of fields) {
    if (field.type === "choice") {
      data[field.key] = form.querySelector(`input[name="${field.key}"]:checked`)?.value || field.options[0].id;
    } else if (field.type === "checkbox") {
      data[field.key] = Boolean(form.elements[field.key]?.checked);
    } else if (field.type === "amount") {
      data[field.key] = parseAmount(form.elements[field.key]?.value);
    } else {
      data[field.key] = (form.elements[field.key]?.value || "").trim();
    }
  }
  return data;
}

function confirmDelete(onDelete) {
  confirmDialog({
    title: "Verwijderen?",
    body: "Dit haal je uit je kasboek op dit apparaat.",
    confirmLabel: "Ja, verwijder",
    danger: true,
    onConfirm: () => {
      closeModal();
      onDelete();
    },
  });
}

function confirmDialog({ title, body, confirmLabel, danger, onConfirm }) {
  const dialog = h("dialog", { class: "modal" });
  const closeThis = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    h("div", { class: "sheet" }, [
      h("h2", {}, title),
      h("p", { class: "help" }, body),
      h("div", { class: "sheet-actions" }, [
        h("span", {}),
        h("div", { class: "row-actions" }, [
          h("button", { class: "btn secondary", type: "button", onClick: closeThis }, "Annuleren"),
          h("button", { class: danger ? "btn danger" : "btn", type: "button", onClick: onConfirm }, confirmLabel),
        ]),
      ]),
    ])
  );
  showDialog(dialog, { stack: true });
}

function showDialog(dialog, options = {}) {
  if (!options.stack) closeModal();
  document.getElementById("modal").append(dialog);
  dialog.showModal();
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    dialog.close();
    dialog.remove();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
      dialog.remove();
    }
  });
}

function closeModal() {
  const root = document.getElementById("modal");
  root.querySelectorAll("dialog").forEach((dialog) => dialog.close());
  root.replaceChildren();
}

function toast(message) {
  const node = document.getElementById("toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 3200);
}

function loadDemo() {
  const run = () => {
    const month = thisMonth();
    const today = isoToday();
    state = {
      version: 1,
      month,
      incomes: [
        { id: uid(), name: "Salaris", amount: 2850, kind: "monthly", start: "", date: "", category: "salaris" },
        { id: uid(), name: "Zorgtoeslag", amount: 123, kind: "monthly", start: "", date: "", category: "toeslag" },
      ],
      fixed: [
        { id: uid(), name: "Huur", amount: 950, category: "wonen", start: "", active: true },
        { id: uid(), name: "Zorgverzekering", amount: 148.5, category: "verzekering", start: "", active: true },
        { id: uid(), name: "Energie", amount: 140, category: "energie", start: "", active: true },
        { id: uid(), name: "Internet en tv", amount: 55, category: "abonnement", start: "", active: true },
        { id: uid(), name: "Telefoon", amount: 22, category: "abonnement", start: "", active: true },
        { id: uid(), name: "OV-chipkaart", amount: 98, category: "vervoer", start: "", active: true },
      ],
      expenses: [
        { id: uid(), name: "Albert Heijn", amount: 64.2, date: `${month}-01`, category: "boodschappen", covered: false, source: "manual" },
        { id: uid(), name: "NS", amount: 12.4, date: `${month}-01`, category: "vervoer", covered: false, source: "manual" },
        { id: uid(), name: "Koffie to go", amount: 3.5, date: today.startsWith(month) ? today : `${month}-02`, category: "eten", covered: false, source: "manual" },
      ],
      shifts: [{ id: uid(), date: today.startsWith(month) ? today : `${month}-02`, hours: 4, note: "" }],
      settings: { wage: 15, dayHours: 3.5, overtimePercent: 130, payDay: 23 },
    };
    ui.query = "";
    closeModal();
    commit();
    toast("Voorbeeld staat klaar. Vervang het door je eigen cijfers.");
  };
  if (hasData()) {
    confirmDialog({
      title: "Voorbeeld laden?",
      body: "Je huidige cijfers op dit apparaat worden vervangen door het voorbeeld.",
      confirmLabel: "Laad voorbeeld",
      danger: true,
      onConfirm: run,
    });
    return;
  }
  run();
}

function clearAll() {
  confirmDialog({
    title: "Alles wissen?",
    body: "Je inkomsten, vaste lasten en uitgaven worden van dit apparaat verwijderd.",
    confirmLabel: "Wis alles",
    danger: true,
    onConfirm: () => {
      state = blank();
      ui.query = "";
      trusted = true;
      closeModal();
      commit({ wipe: true });
      toast("Kasboek is leeg.");
    },
  });
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `kasboek-${isoToday()}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
  toast("Backup gedownload.");
}

function restoreBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = sanitize(JSON.parse(String(reader.result)));
      if (!data) {
        toast("Dit is geen Kasboek-backup.");
        return;
      }
      state = data;
      commit();
      toast("Backup teruggezet.");
    } catch {
      toast("Dit bestand kon ik niet lezen.");
    }
  };
  reader.readAsText(file);
}

function parseCsv(text) {
  const cleaned = String(text || "").replace(/^\uFEFF/, "");
  const delim = detectDelim(cleaned);
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < cleaned.length; i += 1) {
    const char = cleaned[i];
    if (quoted) {
      if (char === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delim) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((line) => line.some((value) => String(value).trim() !== ""));
}

function detectDelim(text) {
  const line = text.split(/\n/, 1)[0] || "";
  const semi = (line.match(/;/g) || []).length;
  const comma = (line.match(/,/g) || []).length;
  const tab = (line.match(/\t/g) || []).length;
  if (tab > semi && tab > comma) return "\t";
  return semi > comma ? ";" : ",";
}

function headerName(value) {
  return String(value || "").toLowerCase().trim().replace(/\s+/g, " ");
}

function pickDateColumn(headers) {
  let best = -1;
  let score = 0;
  headers.forEach((header, index) => {
    if (/rentedatum|valuedate/.test(header)) return;
    let next = 0;
    if (/boekdatum|transactiedatum/.test(header)) next = 3;
    else if (header === "datum" || header === "date") next = 2;
    else if (/datum|date/.test(header)) next = 1;
    if (next > score) {
      score = next;
      best = index;
    }
  });
  return best;
}

function parseDate(raw) {
  const value = String(raw || "").trim();
  let match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  match = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return "";
}

function parseStatement(text) {
  const table = parseCsv(text);
  if (table.length < 2) return { error: "Ik vond geen regels in dit bestand." };
  const headers = table[0].map(headerName);
  const dateIdx = pickDateColumn(headers);
  const amountIdx = headers.findIndex((header) => /bedrag|amount/.test(header) && !/saldo/.test(header));
  const debitIdx = headers.findIndex((header) => /^debet$|^debit$/.test(header));
  const creditIdx = headers.findIndex((header) => /^credit$/.test(header));
  const signIdx = headers.findIndex((header) => /af bij|af\/bij|debit\/credit|debet\/credit/.test(header));
  const currencyIdx = headers.findIndex((header) => /^munt$|^valuta$|^currency$/.test(header));
  const descIdx = headers
    .map((header, index) => ({ header, index }))
    .filter((column) => /omschrijving|^naam$|^name$|naam \/ omschrijving|naam tegenpartij|mededeling|description/.test(column.header) && !/bic|iban|kenmerk|code/.test(column.header));

  if (dateIdx < 0 || (amountIdx < 0 && debitIdx < 0 && creditIdx < 0)) {
    return { error: "Ik herken dit bestand niet. Gebruik een CSV met datum, naam en bedrag uit je bank." };
  }

  const skipped = [];
  const rows = [];
  for (const line of table.slice(1)) {
    const date = parseDate(line[dateIdx]);
    let amount = amountIdx >= 0 ? parseAmount(line[amountIdx]) : NaN;
    if (!Number.isFinite(amount)) {
      const credit = creditIdx >= 0 ? parseAmount(line[creditIdx]) : NaN;
      const debit = debitIdx >= 0 ? parseAmount(line[debitIdx]) : NaN;
      if (Number.isFinite(credit) && credit > 0) amount = Math.abs(credit);
      else if (Number.isFinite(debit) && debit !== 0) amount = -Math.abs(debit);
    }
    const sign = signIdx >= 0 ? String(line[signIdx] || "").toLowerCase().trim() : "";
    if (/^af|debet|debit|afschrijving/.test(sign)) amount = -Math.abs(amount);
    else if (/^bij|credit|bijschrijving/.test(sign)) amount = Math.abs(amount);
    const name = transactionName(line, descIdx);
    if (!date || !Number.isFinite(amount) || amount === 0) {
      skipped.push(name);
      continue;
    }
    const currency = currencyIdx >= 0 ? String(line[currencyIdx] || "").trim() : "";
    rows.push({ date, name: name.slice(0, 140), amount, currency });
  }
  if (!rows.length) return { error: "Geen transacties met een datum en een bedrag gevonden." };
  return { rows, skipped: skipped.length };
}

function transactionName(line, columns) {
  const textOf = (column) => String(line[column.index] || "").trim();
  const primary = columns.filter((column) => !/mededeling/.test(column.header));
  const notes = columns.filter((column) => /mededeling/.test(column.header));
  const main = uniqueParts(primary.map(textOf));
  const extra = uniqueParts(notes.map(textOf)).filter((part) => part.length > 8 && !main.some((item) => item.toLowerCase().includes(part.toLowerCase())));
  return [...main, ...extra].join(" · ").slice(0, 140) || "Transactie";
}

function uniqueParts(parts) {
  const seen = new Set();
  const result = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!part || seen.has(key)) continue;
    seen.add(key);
    result.push(part);
  }
  return result;
}

function matchByNameAndAmount(list, amount, description) {
  const text = description.toLowerCase();
  const named = list.find((item) => text.includes(item.name.toLowerCase()));
  const sameAmount = list.filter((item) => Math.abs(toCents(item.amount) - toCents(amount)) <= 1);
  if (named && sameAmount.some((item) => item.id === named.id)) return { item: named, strong: true };
  if (sameAmount.length === 1) return { item: sameAmount[0], strong: false };
  if (named) return { item: named, strong: false };
  return null;
}

function matchFixed(amount, description, ym) {
  return matchByNameAndAmount(
    state.fixed.filter((item) => fixedActiveInMonth(item, ym)),
    amount,
    description
  );
}

function matchMonthlyIncome(amount, description, ym) {
  return matchByNameAndAmount(
    state.incomes.filter((item) => item.kind !== "once" && incomeInMonth(item, ym)),
    amount,
    description
  );
}

function duplicateOf(date, name, amount, list) {
  const cents = toCents(Math.abs(amount));
  return list.some((item) => item.date === date && item.name === name && toCents(item.amount) === cents);
}

function choiceForMatch(match, amount, kind) {
  if (!match) return null;
  const sameAmount = Math.abs(toCents(match.item.amount) - toCents(amount)) <= 1;
  if (match.strong) {
    const label = kind === "inkomen" ? "inkomen" : "vaste last";
    return { action: "skip", hint: `Lijkt op ${label} “${match.item.name}”` };
  }
  if (sameAmount) {
    const instead = kind === "inkomen" ? "inkomen" : "uitgave";
    return { action: "skip", hint: `Zelfde bedrag als “${match.item.name}”. Zet op ${instead} als dit iets anders is.` };
  }
  return { action: null, hint: `Naam lijkt op “${match.item.name}”, het bedrag wijkt af.` };
}

function prepareImport(parsed) {
  return parsed.rows.map((row) => {
    const ym = row.date.slice(0, 7);
    const income = row.amount > 0;
    const abs = Math.abs(row.amount);
    let action = income ? "income" : "expense";
    let hint = row.currency && !/^eur$/i.test(row.currency) ? `Valuta ${row.currency}. Het bedrag blijft zoals in het bestand.` : "";
    const duplicate = duplicateOf(row.date, row.name, abs, income ? state.incomes : state.expenses);
    if (duplicate) {
      action = "skip";
      hint = "Staat al in je kasboek";
    } else if (income) {
      const known = matchMonthlyIncome(abs, row.name, ym);
      const choice = choiceForMatch(known, abs, "inkomen");
      if (choice) {
        if (choice.action) action = choice.action;
        hint = choice.hint;
      }
    } else {
      const fixed = matchFixed(abs, row.name, ym);
      const choice = choiceForMatch(fixed, abs, "vaste last");
      if (choice) {
        if (choice.action) action = choice.action;
        hint = choice.hint;
      }
    }
    return {
      ...row,
      action,
      hint,
      category: income ? guessIncomeCategory(row.name) : guessSpendCategory(row.name),
    };
  });
}

function openImport() {
  const dialog = h("dialog", { class: "modal wide", "aria-labelledby": "import-title" });
  const error = h("p", { class: "form-error" });
  const preview = h("div", {});
  const paste = h("textarea", { rows: "5", placeholder: "Of plak hier de CSV uit je bank…" });
  let prepared = [];

  function showParsed(text) {
    const parsed = parseStatement(text);
    if (parsed.error) {
      prepared = [];
      error.textContent = parsed.error;
      preview.replaceChildren();
      return;
    }
    prepared = prepareImport(parsed);
    error.textContent = parsed.skipped ? `${parsed.skipped} regel${parsed.skipped === 1 ? "" : "s"} zonder datum of bedrag overgeslagen.` : "";
    paintPreview();
  }

  function paintPreview() {
    const scroller = preview.querySelector(".preview");
    const scrollTop = scroller ? scroller.scrollTop : 0;
    const counts = countActions(prepared);
    preview.replaceChildren(
      h("p", { class: "summary-line" }, [
          `${counts.expense} ${counts.expense === 1 ? "uitgave" : "uitgaven"}`,
          `${counts.income} ${counts.income === 1 ? "inkomen" : "inkomsten"}`,
          `${counts.skip} overgeslagen`,
        ].join(" · ")),
      h("div", { class: "preview" }, [
        h("table", {}, [
          h("thead", {}, h("tr", {}, ["Datum", "Naam", "Bedrag", "Doen"].map((label) => h("th", {}, label)))),
          h(
            "tbody",
            {},
            prepared.map((row, index) =>
              h("tr", {}, [
                h("td", {}, formatDay(row.date)),
                h("td", {}, [row.name, row.hint ? h("span", { class: "hint" }, row.hint) : null]),
                h("td", { class: row.amount < 0 ? "amount out" : "amount in" }, money(row.amount)),
                h("td", {}, h("select", {
                  class: "inline-select",
                  "aria-label": `Actie voor ${row.name}`,
                  onChange: (event) => {
                    prepared[index].action = event.target.value;
                    paintPreview();
                  },
                }, [
                  h("option", { value: "expense", selected: row.action === "expense" }, "Uitgave"),
                  h("option", { value: "income", selected: row.action === "income" }, "Inkomen"),
                  h("option", { value: "skip", selected: row.action === "skip" }, "Overslaan"),
                ])),
              ])
            )
          ),
        ]),
      ])
    );
    const nextScroller = preview.querySelector(".preview");
    if (nextScroller) nextScroller.scrollTop = scrollTop;
  }

  const file = h("input", {
    type: "file",
    accept: ".csv,text/csv,text/plain",
    onChange: async (event) => {
      const picked = event.target.files?.[0];
      if (!picked) return;
      showParsed(await readBankFile(picked));
    },
  });

  const drop = h("div", { class: "drop" }, [
    h("strong", {}, "Sleep je CSV hierheen"),
    h("span", {}, "ING, Rabobank en ABN AMRO werken meestal. Het bestand blijft in deze browser."),
    file,
  ]);
  drop.addEventListener("dragover", (event) => event.preventDefault());
  drop.addEventListener("drop", async (event) => {
    event.preventDefault();
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) showParsed(await readBankFile(dropped));
  });

  dialog.append(
    h("form", { class: "sheet" }, [
      h("h2", { id: "import-title" }, "Bankbestand importeren"),
      h("p", { class: "help" }, "Download in je bank een CSV van je bij- en afschrijvingen. Een betaling die al als salaris of vaste last meetelt, stellen we in op overslaan. Je wachtwoord komt hier niet in."),
      drop,
      paste,
      error,
      preview,
      h("div", { class: "sheet-actions" }, [
        h("button", { class: "btn secondary", type: "button", onClick: () => showParsed(paste.value) }, "Bekijk geplakte tekst"),
        h("div", { class: "row-actions" }, [
          h("button", { class: "btn secondary", type: "button", onClick: closeModal }, "Annuleren"),
          h("button", {
            class: "btn",
            type: "submit",
          }, "Zet in kasboek"),
        ]),
      ]),
    ])
  );

  dialog.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!prepared.length) {
      if (paste.value.trim()) showParsed(paste.value);
      if (!prepared.length) {
        error.textContent = error.textContent || "Kies eerst een CSV of plak de tekst uit je bank.";
        return;
      }
    }
    const added = applyImport(prepared);
    if (added.month) state.month = added.month;
    closeModal();
    commit();
    toast(added.message);
  });

  showDialog(dialog);
}

function countActions(rows) {
  return rows.reduce(
    (counts, row) => {
      counts[row.action] += 1;
      return counts;
    },
    { expense: 0, income: 0, skip: 0 }
  );
}

function applyImport(rows) {
  let expenses = 0;
  let incomes = 0;
  let latest = "";
  for (const row of rows) {
    if (row.action === "skip") continue;
    const amount = roundMoney(Math.abs(row.amount));
    if (row.action === "income") {
      if (duplicateOf(row.date, row.name, amount, state.incomes)) continue;
      state.incomes.push({
        id: uid(),
        name: row.name,
        amount,
        kind: "once",
        date: row.date,
        start: "",
        category: row.category || guessIncomeCategory(row.name),
      });
      incomes += 1;
    } else {
      if (duplicateOf(row.date, row.name, amount, state.expenses)) continue;
      state.expenses.push({
        id: uid(),
        name: row.name,
        amount,
        date: row.date,
        category: row.category || guessSpendCategory(row.name),
        covered: false,
        source: "import",
      });
      expenses += 1;
    }
    if (row.date > latest) latest = row.date;
  }
  const bits = [];
  if (expenses) bits.push(`${expenses} uitgave${expenses === 1 ? "" : "n"}`);
  if (incomes) bits.push(`${incomes} inkomen${incomes === 1 ? "" : "s"}`);
  return {
    month: latest ? latest.slice(0, 7) : "",
    message: bits.length ? `${bits.join(" en ")} toegevoegd.` : "Niets toegevoegd. Alles was overgeslagen.",
  };
}

async function readBankFile(file) {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(buffer);
  if (!utf8.includes("\uFFFD")) return utf8;
  return new TextDecoder("windows-1252").decode(buffer);
}

document.addEventListener("DOMContentLoaded", () => {
  boot();
});

async function boot() {
  const best = richest([readLocal(), await idbGet(), await cacheGet()]);
  if (best) {
    state = best;
    if (!state.month) state.month = thisMonth();
    if (hasSavedWork(best)) {
      trusted = true;
      remember();
    }
  } else if (!state.month) {
    state.month = thisMonth();
  }
  render();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
