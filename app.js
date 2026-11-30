import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

/* ---------------- constants ---------------- */
const LEVELS = {
  head:    { label: "Head of Amazon", plural: "Head of Amazon" },
  pm:      { label: "Product Manager", plural: "All product managers" },
  ppc:     { label: "PPC Manager", plural: "All PPC managers" },
  ppcexec: { label: "PPC Executive", plural: "All PPC executives" },
  exec:    { label: "Sales Executive", plural: "All sales executives" }
};
const CATS = ["Sales target","Listing ranking","Catalog / listings","Account health","PPC / TACoS","Inventory / FBA","Margin / pricing","Deals / events","Reporting / meetings","Product research","Launch / new channel","Other"];
/* Sales, margin and TACoS metrics are filled automatically from Whatsales (see autoMetrics); these are the ones people enter. */
const METRIC_TEMPLATES = {
  head: ["Account health across accounts"],
  pm: ["Stock-outs / inventory health"],
  ppc: ["ACoS %","Ad-attributed sales"],
  ppcexec: ["ACoS %","Campaigns optimised","Wasted spend cut"],
  exec: ["Account health (LDR, TDR, overdue orders)","FBA reimbursements recovered"]
};
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DAYS_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

/* ---------------- firebase ---------------- */
let app, auth, db;
try {
  app = initializeApp(firebaseConfig); auth = getAuth(app);
  // Keep a copy of the data in the browser, so reopening the site re-reads only what changed (saves the free daily read quota).
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = getFirestore(app); }
}
catch (e) { document.body.innerHTML = `<p style="padding:24px;font-family:sans-serif">The site isn't configured yet. Paste your Firebase settings into config.js (see the setup guide).</p>`; throw e; }

/* ---------------- helpers ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const todayISO = () => iso(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const weekStart = s => addDays(s, -((parse(s).getDay() + 6) % 7));
const monthLen = m => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
const nextMonth = m => { const [y, mm] = m.split("-").map(Number); return mm === 12 ? (y + 1) + "-01" : y + "-" + pad(mm + 1); };
const qOf = s => s.slice(0, 4) + "-Q" + (Math.floor((+s.slice(5, 7) - 1) / 3) + 1);
const qMonths = q => { const y = q.slice(0, 4), n = +q.slice(-1); return [1, 2, 3].map(i => y + "-" + pad((n - 1) * 3 + i)); };
const fmtDate = s => parse(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const monthName = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const ordinal = n => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const now = () => new Date().toISOString();
const nowLocal = () => { const d = new Date(); return iso(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const fmtTime = t => { if (!t) return ""; let [h, m] = t.split(":").map(Number); const ap = h >= 12 ? "pm" : "am"; h = h % 12 || 12; return h + ":" + pad(m) + " " + ap; };
const lateText = mins => mins < 60 ? Math.max(1, mins) + "m" : mins < 1440 ? Math.round(mins / 60) + "h" : Math.ceil(mins / 1440) + "d";
const AV = ["#5B5BF0","#0E8F6A","#C2531E","#2D6FD6","#A43FC1","#B0841A","#D2386C","#3B8299"];
const initials = n => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
const avatar = (n, cls = "") => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `<span class="avatar ${cls}" style="background:${AV[h % AV.length]}" aria-hidden="true">${esc(initials(n))}</span>`; };
const personCell = (name, sub) => `<div class="person">${avatar(name)}<div><div class="mname">${esc(name)}</div>${sub ? `<div class="mrole">${esc(sub)}</div>` : ""}</div></div>`;
const cleanRating = x => { const n = Number(x); return isFinite(n) && x !== "" ? Math.min(10, Math.max(1, Math.round(n * 10) / 10)) : null; };
let tt; function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 3500); }
function banner(m) {
  const b = $("#banner"); b.hidden = !m; m = m || "";
  const url = (m.match(/https:\/\/console\.firebase\.google\.com\/\S+/) || [])[0];
  if (url) { b.innerHTML = (S.isAdmin ? "The database needs a one-time index for team views. " : "Your admin needs to create a one-time database index. ") + `<a href="${esc(url.replace(/[.,)]+$/, ""))}" target="_blank" rel="noopener">Create index</a>` + " — it takes a few minutes, then refresh."; }
  else b.textContent = m;
}
async function guard(p) { if (S.preview) { toast("Preview is read-only. Exit preview to make changes."); throw new Error("preview"); } try { return await p; } catch (e) { toast(e && e.code === "permission-denied" ? "You don't have permission to change that." : "Couldn't save: " + (e && e.message || "try again")); throw e; } }

let LS = {}; try { LS = JSON.parse(localStorage.getItem("tdt") || "{}"); } catch (e) {}
const saveLS = () => { try { localStorage.setItem("tdt", JSON.stringify(LS)); } catch (e) {} };

/* ---------------- state ---------------- */
const S = {
  email: null, me: null, people: new Map(), isAdmin: false,
  tab: "tasks", date: todayISO(), range: LS.range || "day", member: "all", status: "all",
  tasks: new Map(), reviews: new Map(), metrics: new Map(), recurring: new Map(), gen: new Map(), settings: {},
  summaries: new Map(), sumSubs: new Map(), taskSubs: new Map(), rSubs: new Map(), mSubs: new Map(), openSubs: new Map(), openTasks: new Map(), staticUnsubs: [],
  realMe: null, preview: false, sMonth: todayISO().slice(0, 7), sChannels: new Set(LS.sChannels || []), sales: new Map(), targets: {}, prevTargets: {}, owners: {}, proofOpen: null, collapsed: new Set(LS.collapsed || []),
  loaded: { people: false, recurring: false, gen: false, settings: false },
  mMember: null, mMonth: todayISO().slice(0, 7), qSel: qOf(todayISO()), qMember: null, rFilter: "all", confirmDel: null
};
const P = k => S.people.get(k) || { name: k, type: "", manager: null };
const shortName = k => { const w = P(k).name.split(" "); return /^(abdul|muhammad|mohammad|syed|noor|qurrat)$/i.test(w[0]) && w[1] ? w[0] + " " + w[1] : w[0]; };
const managersOf = k => { const p = P(k); return Array.isArray(p.managers) && p.managers.length ? p.managers : (p.manager ? [p.manager] : []); };
const reportsOf = k => [...S.people.entries()].filter(([key, p]) => p.active !== false && managersOf(key).includes(k)).map(([key]) => key);
/* Everyone below k, through team leads. */
function descendantsOf(k) { const out = new Set(), q = [k]; while (q.length) { const x = q.shift(); for (const r of reportsOf(x)) if (!out.has(r) && r !== k) { out.add(r); q.push(r); } } return out; }
/* The chain of people above a manager (max 3 levels: team lead, product manager, head). */
const chainOf = m => { const out = []; let x = m; while (x && out.length < 3 && !out.includes(x)) { out.push(x); x = P(x).manager || null; } return out; };
/* Which of k's managers this task belongs to, from my point of view. */
const ctxManager = k => { const ms = managersOf(k); if (S.isAdmin) return ms[0] ?? null; return ms.find(m => chainOf(m).includes(S.me)) ?? ms[0] ?? null; };
/* Everyone above k, across all of k's managers (what the security rules allow in "chain"). */
const uplineOf = k => [...new Set(managersOf(k).flatMap(chainOf))];
/* Shared records (recurring tasks, metrics, monthly and quarterly reviews) are visible to every manager k has. */
const shared = k => ({ manager: managersOf(k)[0] ?? null, chain: uplineOf(k) });
const link = (k, m) => { const mg = m === undefined ? ctxManager(k) : m; return { manager: mg ?? null, chain: mg ? chainOf(mg) : [] }; };
const visibleKeys = () => S.isAdmin
  ? sortedKeys([...S.people.keys()].filter(k => P(k).active !== false))
  : sortedKeys([S.me, ...descendantsOf(S.me)]);
const sortedKeys = keys => keys.sort((a, b) => (P(a).order ?? 99) - (P(b).order ?? 99) || P(a).name.localeCompare(P(b).name));
const canManage = k => S.isAdmin || (k !== S.me && descendantsOf(S.me).has(k));   // full edit + review
const canManageTask = t => S.isAdmin || (Array.isArray(t.chain) ? t.chain.includes(S.me) : canManage(t.member));
const canUpdate = k => canManage(k) || k === S.me;                       // status, reason, metrics
const taskKeys = () => visibleKeys().filter(k => P(k).type !== "head" || k === S.me);

/* ---------------- auth flow ---------------- */
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault(); $("#lMsg").textContent = ""; $("#lSubmit").disabled = true;
  try { await signInWithEmailAndPassword(auth, $("#lEmail").value.trim(), $("#lPass").value); }
  catch (err) {
    const c = (err && err.code) || "unknown";
    const why = {
      "auth/invalid-credential": "The email or password is wrong, or this email has no login yet (Firebase → Authentication → Users).",
      "auth/wrong-password": "The password is wrong.",
      "auth/user-not-found": "This email has no login yet. Add it in Firebase → Authentication → Users.",
      "auth/invalid-email": "That email address isn't valid.",
      "auth/operation-not-allowed": "Email/Password sign-in is switched off. Turn it on in Firebase → Authentication → Sign-in method.",
      "auth/unauthorized-domain": "This website address isn't allowed yet. Add it in Firebase → Authentication → Settings → Authorized domains.",
      "auth/network-request-failed": "Couldn't reach Firebase. Check your internet connection.",
      "auth/too-many-requests": "Too many attempts. Wait a few minutes or use “Forgot password?”."
    }[c] || (c.includes("api-key") ? "The settings in config.js are wrong. Copy them again from Firebase → Project settings → Your apps." : "Sign-in failed.");
    $("#lMsg").textContent = why + " (code: " + c + ")";
  }
  $("#lSubmit").disabled = false;
});
$("#lForgot").addEventListener("click", async () => {
  const em = $("#lEmail").value.trim(); if (!em) { $("#lMsg").textContent = "Enter your email first."; return; }
  try { await sendPasswordResetEmail(auth, em); } catch (e) {}
  $("#lMsg").textContent = "If that email has a login, a reset link is on its way. Check spam too.";
});
$("#signOut").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async user => {
  stopAll();
  if (!user) { show("login"); return; }
  S.email = (user.email || "").toLowerCase();
  let key = null;
  try { const l = await getDoc(doc(db, "logins", S.email)); if (l.exists()) key = l.data().key; } catch (e) {}
  if (!key) { await setupOrBlock(); return; }
  S.me = key; startApp();
});

function show(which) {
  $("#loginView").hidden = which !== "login";
  $("#appView").hidden = which !== "app";
  $("#setupView").hidden = which !== "setup";
}

/* First sign-in by the owner (no login link yet): link the account, or import first. */
async function setupOrBlock() {
  show("setup"); const card = $("#setupCard");
  let people = null;
  try { const snap = await getDocs(collection(db, "people")); people = snap.docs.map(d => ({ key: d.id, ...d.data() })); } catch (e) { people = null; }
  if (people === null) {
    card.innerHTML = `<h1>Account not linked</h1><p class="hint">You're signed in as <b>${esc(S.email)}</b>, but this login isn't linked to a team member yet. Ask Fakhar to add your email in Team &amp; logins.</p><button class="btn" id="soBtn">Sign out</button>`;
    $("#soBtn").onclick = () => signOut(auth); return;
  }
  if (!people.length) {
    card.innerHTML = `<h1>Welcome</h1><p class="hint">The database is empty. Import <b>import-data.json</b> to load the team, recurring tasks and task history.</p>
      <input type="file" id="sFile" accept=".json"><button class="btn primary" id="sImport">Import</button><p class="hint" id="sMsg"></p>`;
    $("#sImport").onclick = async () => { const f = $("#sFile").files[0]; if (!f) return; await runImport(f, m => $("#sMsg").textContent = m); setupOrBlock(); };
    return;
  }
  card.innerHTML = `<h1>Who are you?</h1><p class="hint">Link <b>${esc(S.email)}</b> to your name. You only do this once.</p>
    <select id="sWho">${people.sort((a,b)=>(a.order??99)-(b.order??99)).map(p => `<option value="${esc(p.key)}">${esc(p.name)}</option>`).join("")}</select>
    <button class="btn primary" id="sLink">Link my account</button><p class="hint" id="sMsg"></p>`;
  $("#sLink").onclick = async () => {
    const key = $("#sWho").value;
    try {
      await setDoc(doc(db, "logins", S.email), { key });
      await updateDoc(doc(db, "people", key), { email: S.email, admin: true });
      S.me = key; startApp();
    } catch (e) { $("#sMsg").textContent = "Couldn't link. Check that your email is in ownerEmails() in the security rules."; }
  };
}

function stopAll() {
  S.staticUnsubs.forEach(u => u()); S.staticUnsubs = [];
  S.taskSubs.forEach(s => s.unsub()); S.taskSubs.clear();
  S.rSubs.forEach(s => s.unsub()); S.rSubs.clear(); S.mSubs.forEach(s => s.unsub()); S.mSubs.clear();
  S.openSubs.forEach(s => s.unsub()); S.openSubs.clear(); S.openTasks.clear(); S.preview = false; S.realMe = null; document.body.classList.remove("previewing");
  S.sumSubs.forEach(s => s.unsub()); S.sumSubs.clear(); S.summaries.clear(); summaryRun = false;
  [S.rankTSubs, S.rankDSubs].forEach(m => { if (m) { m.forEach(s => s.unsub()); m.clear(); } }); if (S.rankT) { S.rankT.clear(); S.ranks.clear(); bsrChecked.clear(); }
  (S.aUnsubs || []).forEach(u => u()); S.aUnsubs = []; S.aMember = null; S.aKras = null; S.aDoc = null; if (S.aCache) S.aCache.clear();
  S.tasks.clear(); S.reviews.clear(); S.metrics.clear(); S.gen.clear(); S.recurring.clear(); S.people.clear();
  Object.keys(S.loaded).forEach(k => S.loaded[k] = false);
}

/* ---------------- data subscriptions ---------------- */
function startApp() {
  show("app");
  S.staticUnsubs.push(onSnapshot(collection(db, "people"), snap => {
    S.people.clear(); snap.docs.forEach(d => S.people.set(d.id, d.data()));
    S.isAdmin = !!P(S.me).admin;
    S.loaded.people = true; $("#teamTab").hidden = !S.isAdmin; if (S.tab === "team" && !S.isAdmin) S.tab = "tasks";
    if (!S.mMember || !visibleKeys().includes(S.mMember)) S.mMember = S.me;
    fillSelects(); syncSubs(); subscribeGen(); maybeGenerate(); maybeSyncLines(); maybeBuildSummaries(); render();
  }, err => banner("Couldn't load the team: " + err.message)));
  S.staticUnsubs.push(onSnapshot(collection(db, "recurring"), snap => {
    S.recurring.clear(); snap.docs.forEach(d => S.recurring.set(d.id, d.data())); S.loaded.recurring = true; maybeGenerate(); render();
  }, () => {}));
  S.staticUnsubs.push(onSnapshot(doc(db, "catalog", "owners"), snap => { S.owners = snap.exists() ? (snap.data().map || {}) : {}; render(); }, () => {}));
  syncSales(); S.staticUnsubs.push(() => { salesUnsubs.forEach(u => u()); salesUnsubs = []; });
  watchUploadStatus(); S.staticUnsubs.push(() => { if (upUnsub) upUnsub(); upUnsub = null; upMonth = null; });
  S.staticUnsubs.push(onSnapshot(doc(db, "settings", "main"), snap => {
    S.settings = snap.exists() ? snap.data() : {}; S.loaded.settings = true; maybeGenerate(); maybeSyncLines(); maybeBuildSummaries(); watchUploadStatus(); syncSubs(); render();
  }, () => { S.loaded.settings = true; }));
  const t = setInterval(() => { if (document.visibilityState === "visible") { maybeGenerate(); watchUploadStatus(); renderUploadStatus(); } }, 15 * 60 * 1000);
  S.staticUnsubs.push(() => clearInterval(t));
}

/* Queries are scoped so each person only asks for what the rules let them read. */
/* filters: [[field, value], ...] (all equality). */
function scopedQueries(coll, field, value) {
  const c = collection(db, coll), fs = Array.isArray(field) ? field : [[field, value]], w = fs.map(([f, v]) => where(f, "==", v));
  if (S.isAdmin) return [query(c, ...w)];
  return [query(c, where("member", "==", S.me), ...w), query(c, where("chain", "array-contains", S.me), ...w)];
}
/* specs: [{ key, f: [[field, value], ...] }] — one live query (pair) per spec; unchanged specs are kept, so moving between days doesn't re-read. */
function subscribeSet(store, subs, coll, field, values) {
  const specs = Array.isArray(field) ? field : values.map(v => ({ key: field + "=" + v, f: [[field, v]] }));
  const want = new Set(specs.map(sp => coll + "|" + sp.key));
  for (const [k, s] of subs) if (!want.has(k)) { s.unsub(); subs.delete(k); }
  for (const sp of specs) {
    const k = coll + "|" + sp.key; if (subs.has(k)) continue;
    const parts = []; const entry = { parts, unsub: () => parts.forEach(p => p.u()) };
    scopedQueries(coll, sp.f).forEach(q => {
      const part = { docs: new Map(), u: null }; parts.push(part);
      part.u = onSnapshot(q, snap => { part.docs.clear(); snap.docs.forEach(d => part.docs.set(d.id, d.data())); rebuild(store, subs); render(); },
        err => banner("Couldn't load data: " + err.message));
    });
    subs.set(k, entry);
  }
  rebuild(store, subs);
}
function rebuild(store, subs) {
  store.clear();
  for (const s of subs.values()) for (const p of s.parts) for (const [id, d] of p.docs) store.set(id, d);
}
/* Load as little as possible: one day, a week of days, or a whole month only when the Month view asks for it.
   The quarter and year pages read the monthly summaries instead of every task. */
function taskSpecs() {
  const today = todayISO(), out = [{ key: "date=" + today, f: [["date", today]] }];
  const add = (f, v) => { if (!out.some(x => x.key === f + "=" + v)) out.push({ key: f + "=" + v, f: [[f, v]] }); };
  if (S.tab === "quarter") { for (const m of periodMonths()) if (m <= today.slice(0, 7) && !hasSummaryMonth(m)) add("month", m); return out; }
  if (S.tab !== "tasks") return out;
  const [a, b] = rangeBounds();
  if (S.range === "month") add("month", a.slice(0, 7));
  else for (let d = a; d <= b; d = addDays(d, 1)) add("date", d);
  return out;
}
function syncSubs() {
  if (!S.me || !S.loaded.people) return;
  const ts = taskSpecs();
  subscribeSet(S.tasks, S.taskSubs, "tasks", ts);
  subscribeSet(S.openTasks, S.openSubs, "tasks", "open", [true]);
  // task ratings follow the same days/months as the tasks; month and quarter ratings by quarter
  const qs = [...new Set([qOf(S.date), qOf(S.mMonth + "-01"), ...periodQuarters()])];
  subscribeSet(S.reviews, S.rSubs, "reviews", [
    ...ts.map(sp => ({ key: "task:" + sp.key, f: [["kind", "task"], ...sp.f] })),
    ...qs.flatMap(q => [{ key: "month:" + q, f: [["kind", "month"], ["q", q]] }, { key: "quarter:" + q, f: [["kind", "quarter"], ["q", q]] }])
  ]);
  subscribeSet(S.metrics, S.mSubs, "metrics", "q", qs);
  subscribeSet(S.summaries, S.sumSubs, "summary", S.tab === "quarter" ? periodYears().map(y => ({ key: "year=" + y, f: [["year", y]] })) : []);
  syncRankSubs();
}
function subscribeGen() {
  if (S._genSub) return;
  const parts = [];
  scopedQueries("gen", "kind", "r").forEach(q => {
    const part = { docs: new Map() }; parts.push(part);
    part.u = onSnapshot(q, snap => { part.docs.clear(); snap.docs.forEach(d => part.docs.set(d.id, d.data()));
      S.gen.clear(); parts.forEach(p => p.docs.forEach((v, k) => S.gen.set(k, v))); S.loaded.gen = true; maybeGenerate(); }, () => { S.loaded.gen = true; });
  });
  S._genSub = true; S.staticUnsubs.push(() => { parts.forEach(p => p.u && p.u()); S._genSub = false; });
}

/* ---------------- recurring generation ---------------- */
const workdays = () => Array.isArray(S.settings.workdays) && S.settings.workdays.length ? S.settings.workdays : [1, 2, 3, 4, 5];
function lastWorkdayOfWeek(ws) { const wd = workdays(); for (let i = 6; i >= 0; i--) { const d = addDays(ws, i); if (wd.includes(parse(d).getDay())) return d; } return addDays(ws, 6); }
function occurrences(r, from, to) {
  const out = [], start = r.start || from;
  if (r.freq === "daily") { const wd = workdays(); for (let d = from < start ? start : from; d <= to; d = addDays(d, 1)) if (wd.includes(parse(d).getDay())) out.push({ key: d, date: d, due: d }); }
  else if (r.freq === "weekly") {
    for (let ws = weekStart(from); ws <= to; ws = addDays(ws, 7)) {
      let date = addDays(ws, ((r.weekday ?? 1) + 6) % 7); const due = lastWorkdayOfWeek(ws);
      if (due < start) continue; if (date < start) date = start; if (date > to) continue; out.push({ key: ws, date, due: due < date ? date : due });
    }
  } else {
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonth(m)) {
      const len = monthLen(m); let date = m + "-" + pad(Math.min(r.dom || 1, len)); const due = m + "-" + pad(len);
      if (due < start) continue; if (date < start) date = start; if (date <= to) out.push({ key: m, date, due });
    }
  }
  return out;
}
function membersFor(r) {
  if (r.scope === "person") return P(r.member).active === false ? [] : [r.member];
  return [...S.people.entries()].filter(([, p]) => p.type === r.role && p.active !== false).map(([k]) => k);
}
let genBusy = false, genAgain = false;
async function maybeGenerate() {
  if (!S.me || S.preview || !Object.values(S.loaded).every(Boolean)) return;
  if (genBusy) { genAgain = true; return; } genBusy = true;
  const today = todayISO(), floor = addDays(today, -31); let made = 0;
  try {
    const mine = new Set(S.isAdmin ? [...S.people.keys()] : [S.me, ...descendantsOf(S.me)]);
    for (const [tid, r] of S.recurring) {
      if (r.active === false || !r.title) continue;
      for (const m of membersFor(r)) {
        if (!mine.has(m)) continue;
        const gid = tid + "__" + m, g = S.gen.get(gid);
        const pStart = P(m).start || null;
        let from = [r.start || today, floor, pStart || "0000"].sort().pop(); if (from > today) continue;
        const occ = occurrences(r, from, today).filter(o => !g || o.key > g.last);
        if (!occ.length) continue;
        const lk = r.scope === "person" && r.manager !== undefined && managersOf(m).includes(r.manager) ? link(m, r.manager) : shared(m), mgr = lk.manager;
        for (const o of occ) {
          const id = "r_" + tid + "_" + m + "_" + o.key;
          try {
            const ref = doc(db, "tasks", id); const snap = await getDoc(ref);
            if (!snap.exists()) {
              await setDoc(ref, { date: o.date, due: o.due, month: o.date.slice(0, 7), q: qOf(o.date), member: m, ...lk, title: r.title, category: r.category || "Other",
                freq: r.freq, recId: tid, status: "pending", reason: "", delayDays: null, createdBy: "recurring", createdAt: now(), updatedAt: now(),
                proof: tplProof(r).on, proofPrompt: tplProof(r).on ? tplProof(r).prompt : null });
              made++;
            }
          } catch (e) { console.warn("generate task", id, e.code || e); }
        }
        const last = occ[occ.length - 1].key;
        try { await setDoc(doc(db, "gen", gid), { kind: "r", tpl: tid, member: m, ...lk, last, updatedAt: now() }); } catch (e) { console.warn("generate gen", gid, e.code || e); }
      }
    }
  } catch (e) { console.warn("generate", e); }
  genBusy = false; if (genAgain) { genAgain = false; maybeGenerate(); }
}

/* ---------------- tasks view ---------------- */
function rangeBounds() {
  const d = parse(S.date);
  if (S.range === "day") return [S.date, S.date];
  if (S.range === "week") { const a = weekStart(S.date); return [a, addDays(a, 6)]; }
  return [S.date.slice(0, 7) + "-01", S.date.slice(0, 7) + "-" + pad(monthLen(S.date.slice(0, 7)))];
}
const isDone = t => t.status === "ontime" || t.status === "delayed";
const dueAt = t => (t.due || t.date) + "T" + (t.dueTime || "23:59");
const isOverdue = t => !isDone(t) && dueAt(t) < nowLocal();
function dueLabel(t) {
  const d = t.due || t.date, tm = t.dueTime ? ", " + fmtTime(t.dueTime) : "";
  const day = d === todayISO() ? "today" : d === addDays(todayISO(), 1) ? "tomorrow" : fmtDate(d);
  return (isOverdue(t) ? "Was due " : "Due ") + day + tm;
}
const rev = id => S.reviews.get(id) || {};
/* Proof of work: monitoring and analysis tasks ask for what was found before they can be completed. */
const PROOF_PROMPTS = {
  "Sales target": "Sales, ad spend and margin you saw, and anything unusual",
  "Inventory / FBA": "Stock left on key SKUs, and any reorder or shipment issue",
  "Listing ranking": "BSR / rank of key listings today (ASIN and rank)",
  "Margin / pricing": "Competitor prices checked (ASIN or seller, and price)",
  "Catalog / listings": "Listings checked and issues found (ASINs), or “none”",
  "Account health": "ODR, LDR, TDR and overdue orders figures",
  "PPC / TACoS": "TACoS / ACoS figures and changes made",
  "Deals / events": "Events found and actions taken",
  _: "What you checked and what you found"
};
const PROOF_WORDS = /(track|check|monitor|analy[sz]|review|competitor|price|bsr|rank|inventory|stock|account health|audit)/i;
function tplProof(r) {
  if (!r) return { on: false, prompt: PROOF_PROMPTS._ };
  const prompt = r.proofPrompt || PROOF_PROMPTS[r.category] || PROOF_PROMPTS._;
  return { on: typeof r.proof === "boolean" ? r.proof : PROOF_WORDS.test(r.title || ""), prompt };
}
function taskProof(t) {
  if (typeof t.proof === "boolean") return { on: t.proof, prompt: t.proofPrompt || PROOF_PROMPTS[t.category] || PROOF_PROMPTS._ };
  if (t.recId) return tplProof(S.recurring.get(t.recId));
  return { on: false, prompt: PROOF_PROMPTS._ };
}
const safeUrl = u => /^https?:\/\/\S+$/i.test(u || "") ? u : "";
/* Flags lots of tasks ticked within a few minutes of each other: a sign of box-ticking. */
function quickTicks(tasks) {
  const ts = tasks.filter(t => isDone(t) && t.completedAt).map(t => new Date(t.completedAt).getTime()).sort((a, b) => a - b);
  let best = 0; for (let i = 0, j = 0; j < ts.length; j++) { while (ts[j] - ts[i] > 3 * 60000) i++; best = Math.max(best, j - i + 1); }
  return best >= 4 ? best : 0;
}
function treeOrder(root, vis) {
  const out = []; const walk = k => { if (out.includes(k)) return; if (vis.has(k)) out.push(k); sortedKeys(reportsOf(k)).forEach(walk); };
  walk(root); sortedKeys([...vis]).forEach(k => { if (!out.includes(k)) out.push(k); }); return out;
}
const needsReview = t => (isDone(t) || isOverdue(t)) && !rev(t.id).comment && typeof rev(t.id).rating !== "number";
function inFilter(k) {
  if (S.member === "all") return true;
  if (S.member === "team") return descendantsOf(S.me).has(k);
  if (S.member.startsWith("lvl:")) return P(k).type === S.member.slice(4);
  return k === S.member;
}
function taskList() {
  const [a, b] = rangeBounds(), today = todayISO(), all = new Map();
  for (const [id, t] of S.tasks) if (t.date >= a && t.date <= b) all.set(id, { id, ...t });
  // Assigned tasks stay on the list from the day they were given until they're completed.
  if (b >= today) for (const [id, t] of S.openTasks) if (t.open && t.date <= b && !isDone(t)) all.set(id, { id, ...t, carried: t.date < a });
  return [...all.values()]
    .filter(t => inFilter(t.member) && S.people.has(t.member))
    .sort((x, y) => x.date === y.date ? ((P(x.member).order ?? 99) - (P(y.member).order ?? 99)) || String(x.createdAt).localeCompare(String(y.createdAt)) : y.date.localeCompare(x.date));
}
function renderKpis(list) {
  const on = list.filter(t => t.status === "ontime").length, del = list.filter(t => t.status === "delayed").length;
  const pend = list.length - on - del, over = list.filter(isOverdue).length;
  const rated = list.map(t => rev(t.id).rating).filter(r => typeof r === "number");
  const avg = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : "–";
  const rate = (on + del) ? Math.round(on / (on + del) * 100) + "%" : "–";
  const awaiting = list.filter(t => canManageTask(t) && t.member !== S.me && needsReview(t)).length;
  $("#kpis").innerHTML = `<div class="kpi"><b>${list.length}</b><span>Tasks</span></div>
    <div class="kpi"><b>${pend - over}</b><span>Pending</span></div><div class="kpi ${over ? "warn" : ""}"><b>${over}</b><span>Overdue</span></div>
    <div class="kpi good"><b>${on}</b><span>Completed on time</span></div><div class="kpi bad"><b>${del}</b><span>Completed late</span></div>
    <div class="kpi"><b>${rate}</b><span>On-time rate</span></div><div class="kpi"><b>${avg}</b><span>Avg rating</span></div>
    ${S.isAdmin || reportsOf(S.me).length ? `<div class="kpi ${awaiting ? "warn" : ""}"><b>${awaiting}</b><span>Awaiting your review</span></div>` : ""}`;
}
function statusCell(t, can) {
  const late = t.status === "delayed" ? ` · ${t.lateMins != null ? lateText(t.lateMins) : (t.delayDays ? t.delayDays + "d" : "")} late` : "";
  const chip = t.status === "ontime" ? `<span class="chip ontime">Completed on time</span>`
    : t.status === "delayed" ? `<span class="chip delayed">Completed${late}</span>`
    : isOverdue(t) ? `<span class="chip overdue">Overdue</span>` : `<span class="chip pending">Pending</span>`;
  const when = isDone(t) ? (t.completedAt ? `<span class="due">Done ${fmtDate(iso(new Date(t.completedAt)))}, ${fmtTime(new Date(t.completedAt).toTimeString().slice(0, 5))}</span>` : "")
    : `<span class="due ${isOverdue(t) ? "late" : ""}">${dueLabel(t)}</span>`;
  if (can && t.kind === "bsr" && S.bsrOpen === t.id) return bsrPanel(t);
  if (can && S.proofOpen === t.id) {
    const pr = taskProof(t);
    return `<div class="status proofBox"><span class="due">${esc(pr.prompt)}</span>
      <textarea id="pf-note" rows="3" maxlength="1000" placeholder="Write what you found. Figures, ASINs, prices…"></textarea>
      <input type="url" id="pf-link" placeholder="Evidence link (optional): screenshot, sheet or report">
      <div class="row"><button class="btn primary sm" data-act="proofSubmit" data-id="${t.id}">Submit &amp; complete</button><button class="btn link sm" data-act="proofCancel" data-id="${t.id}">Cancel</button></div></div>`;
  }
  const btn = !can ? "" : isDone(t)
    ? `<button class="btn link sm" data-act="reopen" data-id="${t.id}">Undo · mark as pending</button>`
    : `<button class="btn primary sm done-btn" data-act="complete" data-id="${t.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Mark complete</button>`;
  return `<div class="status">${chip}${when}${btn}</div>`;
}
function taskRow(t) {
  const upd = canUpdate(t.member), mng = canManageTask(t) && t.member !== S.me, r = rev(t.id), pr = taskProof(t);
  const freq = t.freq ? `<span class="cat">${t.recId ? "↻ " : ""}${t.freq === "daily" ? "Daily" : t.freq === "weekly" ? "Weekly" : "Monthly"}${t.due && t.due !== t.date ? ` · due ${fmtDate(t.due)}` : ""}</span>` : "";
  const canDel = canManageTask(t) && (t.member !== S.me || S.isAdmin) || (t.member === S.me && t.createdBy === S.me);
  const del = canDel ? `<button class="btn ghost sm" data-act="del" data-id="${t.id}">${S.confirmDel === t.id ? "Confirm" : "Delete"}</button>` : "";
  const from = t.kind === "assigned" ? `<span class="cat assigned">Assigned${t.createdBy && t.createdBy !== t.member ? " by " + esc(P(t.createdBy).name.split(" ")[0]) : ""}</span>` : "";
  const proofTag = pr.on ? `<span class="cat proofTag">Proof required</span>` : "";
  const pri = t.priority === "urgent" || t.priority === "high" ? t.priority : "";
  const priBadge = pri ? `<span class="pri ${pri}">${pri === "urgent" ? "Urgent" : "High priority"}</span>` : "";
  const priSel = mng && t.kind === "assigned" && !isDone(t) ? `<select class="priSel" data-f="priority" data-id="${t.id}" aria-label="Urgency">${[["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]].map(([v, l]) => `<option value="${v}" ${(t.priority || "normal") === v ? "selected" : ""}>${l}</option>`).join("")}</select>` : "";
  const ver = t.verified === "ok" ? `<span class="chip ontime">Verified${t.verifiedBy ? " by " + esc(P(t.verifiedBy).name.split(" ")[0]) : ""}</span>`
    : t.verified === "issue" ? `<span class="chip delayed">Flagged${t.verifiedBy ? " by " + esc(P(t.verifiedBy).name.split(" ")[0]) : ""}</span>` : "";
  const link = safeUrl(t.proofLink);
  const finding = t.proofNote ? `<div class="proof"><span class="lbl">Finding</span><div class="ro">${esc(t.proofNote)}</div>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open evidence ↗</a>` : ""}</div>`
    : (pr.on && isDone(t) ? `<div class="proof missing"><span class="lbl">Finding</span><div class="ro empty">Completed without a finding</div></div>` : "");
  const verifyBtns = mng && isDone(t) ? `<div class="vbtns"><button class="sbtn ${t.verified === "ok" ? "on-ontime" : ""}" data-act="verify" data-v="ok" data-id="${t.id}">✓ Verified</button><button class="sbtn ${t.verified === "issue" ? "on-delayed" : ""}" data-act="verify" data-v="issue" data-id="${t.id}">Flag issue</button></div>` : "";
  return `<tr class="${isDone(t) ? "is-done" : ""} ${pri}">
    <td>${mng ? `<textarea class="titleEdit" data-f="title" data-id="${t.id}" rows="2" maxlength="300">${esc(t.title)}</textarea>` : `<div class="ttl">${esc(t.title)}</div>`}
      <div class="meta">${priBadge}<span class="cat when">${fmtDate(t.date)}</span>${from}<span class="cat">${esc(t.category || "Other")}</span>${freq}${proofTag}${priSel}${del}</div></td>
    <td>${statusCell(t, upd)}</td>
    <td>${finding}${upd ? `<textarea data-f="reason" data-id="${t.id}" rows="2" maxlength="800" placeholder="${t.status === "delayed" || isOverdue(t) ? "Why was it late? (required for late tasks)" : "Notes or blockers"}">${esc(t.reason || "")}</textarea>` : (t.reason ? `<div class="ro">${esc(t.reason)}</div>` : (finding ? "" : `<div class="ro empty">No note</div>`))}</td>
    <td><div class="review">${ver}${verifyBtns}${mng ? `<label class="rate"><input type="number" min="1" max="10" step="0.5" data-r="rating" data-id="${t.id}" value="${r.rating ?? ""}" placeholder="–"><span>/ 10</span></label><textarea data-r="comment" data-id="${t.id}" rows="2" maxlength="600" placeholder="Your comment">${esc(r.comment || "")}</textarea>`
      : `<div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not reviewed yet"}</div>`}</div></td></tr>`;
}
function renderTasks() {
  const list = taskList(); renderKpis(list);
  const myUrgent = [...new Map([...S.tasks, ...S.openTasks]).entries()].map(([id, t]) => ({ id, ...t })).filter(t => t.member === S.me && !isDone(t) && t.priority === "urgent");
  const ub = $("#urgentBar"); ub.hidden = !myUrgent.length;
  if (myUrgent.length) ub.innerHTML = `<span class="pri urgent">Urgent</span><span class="txt">You have ${myUrgent.length} urgent task${myUrgent.length > 1 ? "s" : ""}: ${myUrgent.slice(0, 3).map(t => esc(t.title)).join(" · ")}${myUrgent.length > 3 ? " …" : ""}. Please do ${myUrgent.length > 1 ? "these" : "this"} first.</span>`;
  let rows = list;
  if (S.status === "pending") rows = list.filter(t => !isDone(t) && !isOverdue(t));
  else if (S.status === "overdue") rows = list.filter(isOverdue);
  else if (S.status === "assigned") rows = list.filter(t => t.kind === "assigned");
  else if (S.status === "ontime" || S.status === "delayed") rows = list.filter(t => t.status === S.status);
  else if (S.status === "unreviewed") rows = list.filter(needsReview);
  else if (S.status === "unverified") rows = list.filter(t => isDone(t) && canManageTask(t) && t.member !== S.me && !t.verified);
  const body = $("#taskBody");
  if (!rows.length) { body.innerHTML = `<tr><td colspan="4"><div class="empty-state"><b>No tasks for this ${S.range}</b>Recurring tasks appear automatically, and assigned tasks show here until they’re completed.</div></td></tr>`; return; }
  const byMember = new Map(); rows.forEach(t => { if (!byMember.has(t.member)) byMember.set(t.member, []); byMember.get(t.member).push(t); });
  const order = treeOrder(S.me, new Set(byMember.keys()));
  body.innerHTML = order.map(k => {
    const rank = t => isDone(t) ? 3 : t.priority === "urgent" ? 0 : t.priority === "high" ? 1 : 2;
    const ts = byMember.get(k).map((t, i) => [t, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]), p = P(k), open = !S.collapsed.has(k);
    const urg = ts.filter(t => !isDone(t) && t.priority === "urgent").length;
    const done = ts.filter(isDone).length, over = ts.filter(isOverdue).length, pend = ts.length - done - over;
    const qt = quickTicks(ts), noProof = ts.filter(t => isDone(t) && taskProof(t).on && !t.proofNote).length;
    const ms = managersOf(k), rel = k === S.me ? (p.role || LEVELS[p.type]?.label || "") : (p.role ? p.role + " · " : "") + (ms.includes(S.me) ? "Reports to you" + (ms.length > 1 ? " and " + ms.filter(x => x !== S.me).map(shortName).join(", ") : "") : "Reports to " + ms.map(shortName).join(" & "));
    const head = `<tr class="groupHead ${k === S.me ? "mine" : ""}"><td colspan="4"><div class="gh">
      <button class="ghToggle" data-act="grp" data-k="${k}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"}">▾</button>
      ${avatar(p.name)}<div class="ghWho"><div class="ghName">${k === S.me ? "My tasks" : esc(p.name)}</div><div class="ghSub">${esc(rel)}</div></div>
      <div class="ghStats">${urg ? `<span class="chip urg">${urg} urgent</span>` : ""}${pend ? `<span class="chip pending">${pend} pending</span>` : ""}${over ? `<span class="chip overdue">${over} overdue</span>` : ""}<span class="chip ontime">${done} of ${ts.length} done</span>
        ${qt ? `<span class="chip flag" title="Many tasks were marked complete within a few minutes of each other">⚑ ${qt} ticked within 3 min</span>` : ""}${noProof ? `<span class="chip flag">⚑ ${noProof} without a finding</span>` : ""}</div>
    </div></td></tr>`;
    return head + (open ? ts.map(taskRow).join("") : "");
  }).join("");
}
async function completeTask(id, t, extra) {
  const lateMs = Date.now() - new Date(dueAt(t)).getTime(), late = lateMs > 60000;
  const upd = { status: late ? "delayed" : "ontime", completedAt: now(), lateMins: late ? Math.round(lateMs / 60000) : null, delayDays: late ? Math.ceil(lateMs / 86400000) : null, updatedAt: now(), ...extra };
  if (t.kind === "assigned") upd.open = false;
  try { await guard(updateDoc(doc(db, "tasks", id), upd)); toast(late ? "Marked complete, " + lateText(upd.lateMins) + " late. Please add the reason." : "Marked complete on time."); } catch (err) {}
}
$("#taskBody").addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  if (b.dataset.act === "grp") { const k = b.dataset.k; S.collapsed.has(k) ? S.collapsed.delete(k) : S.collapsed.add(k); LS.collapsed = [...S.collapsed]; saveLS(); render(); return; }
  const id = b.dataset.id, t = S.tasks.get(id) || S.openTasks.get(id); if (!t) return;
  if (b.dataset.act === "complete" && canUpdate(t.member) && t.kind === "bsr") { S.tab = "ranks"; S.rkDate = t.date; S.rkWho = t.member === S.me ? "me" : t.member; syncSubs(); render(); setTimeout(() => { const f = document.querySelector("#rkDaily input[data-rk]"); f && f.focus(); }, 50); return; }
  if (b.dataset.act === "bsrCancel") { S.bsrOpen = null; render(); return; }
  if (b.dataset.act === "bsrSubmit" && canUpdate(t.member)) { await submitBsr(id, t); return; }
  if (b.dataset.act === "complete" && canUpdate(t.member)) {
    if (taskProof(t).on && !t.proofNote) { S.proofOpen = id; render(); setTimeout(() => $("#pf-note") && $("#pf-note").focus(), 0); return; }
    await completeTask(id, t, {});
  } else if (b.dataset.act === "proofCancel") { S.proofOpen = null; render();
  } else if (b.dataset.act === "proofSubmit" && canUpdate(t.member)) {
    const note = ($("#pf-note")?.value || "").trim(), link = ($("#pf-link")?.value || "").trim();
    if (note.length < 5) { toast("Write what you found before completing."); $("#pf-note")?.focus(); return; }
    if (link && !safeUrl(link)) { toast("The evidence link must start with http:// or https://"); return; }
    S.proofOpen = null; await completeTask(id, t, { proofNote: note, proofLink: link || null });
  } else if (b.dataset.act === "verify" && canManageTask(t) && t.member !== S.me) {
    const v = t.verified === b.dataset.v ? null : b.dataset.v;
    try { await guard(updateDoc(doc(db, "tasks", id), { verified: v, verifiedBy: v ? S.me : null, verifiedAt: v ? now() : null, updatedAt: now() })); } catch (err) {}
  } else if (b.dataset.act === "reopen" && canUpdate(t.member)) {
    const upd = { status: "pending", completedAt: null, lateMins: null, delayDays: null, proofNote: null, proofLink: null, updatedAt: now() };
    if (t.kind === "assigned") upd.open = true;
    try { await guard(updateDoc(doc(db, "tasks", id), upd)); } catch (err) {}
  } else if (b.dataset.act === "del") {
    if (S.confirmDel !== id) { S.confirmDel = id; render(); setTimeout(() => { if (S.confirmDel === id) { S.confirmDel = null; render(); } }, 4000); return; }
    S.confirmDel = null; try { await guard(deleteDoc(doc(db, "tasks", id))); } catch (err) {}
  }
});
$("#taskBody").addEventListener("change", async e => {
  const el = e.target, id = el.dataset.id; if (!id) return; const t = S.tasks.get(id) || S.openTasks.get(id); if (!t) return;
  if (el.dataset.f) {
    const f = el.dataset.f; let v = el.value;
    if (f === "delayDays") v = v === "" ? null : Math.max(0, Math.round(+v)); else v = v.trim();
    if (f === "title" && !v) return; if ((t[f] ?? "") === (v ?? "")) return;
    try { await guard(updateDoc(doc(db, "tasks", id), { [f]: v, updatedAt: now() })); } catch (err) {}
  } else if (el.dataset.r && canManageTask(t)) {
    const f = el.dataset.r, r = rev(id), v = f === "rating" ? cleanRating(el.value) : el.value.trim();
    try { await guard(setDoc(doc(db, "reviews", id), { ...r, kind: "task", [f]: v, member: t.member, manager: t.manager ?? null, chain: Array.isArray(t.chain) ? t.chain : chainOf(t.manager), q: t.q || qOf(t.date), month: t.date.slice(0, 7), date: t.date, by: S.me, updatedAt: now() })); } catch (err) {}
  }
});
$("#addForm").addEventListener("submit", async e => {
  e.preventDefault(); const title = $("#aTitle").value.trim(), due = $("#aDate").value, m = $("#aMember").value, dueTime = $("#aTime").value || null; if (!title || !due || !m) return;
  const today = todayISO(), date = due < today ? due : today;
  $("#aSubmit").disabled = true;
  try { await guard(addDoc(collection(db, "tasks"), { kind: "assigned", open: true, date, due, dueTime, month: date.slice(0, 7), q: qOf(date), member: m, ...link(m), title, category: $("#aCat").value,
      status: "pending", reason: "", delayDays: null, lateMins: null, completedAt: null, createdBy: S.me, createdAt: now(), updatedAt: now(),
      proof: $("#aProof").checked, proofPrompt: $("#aProof").checked ? "What did you do or find?" : null, priority: $("#aPri").value }));
    $("#aPri").value = "normal";
    $("#aTitle").value = ""; $("#aTime").value = ""; toast((m === S.me ? "Task added" : "Task assigned to " + P(m).name) + ", due " + fmtDate(due) + (dueTime ? " at " + fmtTime(dueTime) : "") + "."); } catch (err) {}
  $("#aSubmit").disabled = false;
});

/* ---------------- recurring view ---------------- */
function repeatsLabel(r) { return r.freq === "daily" ? "Every working day" : r.freq === "weekly" ? `Weekly on ${DAYS_LONG[r.weekday ?? 1]}` : `Monthly on the ${ordinal(r.dom || 1)}`; }
const canEditTpl = r => S.isAdmin || (r.scope === "person" && (Array.isArray(r.chain) ? r.chain.includes(S.me) : canManage(r.member)));
function renderRecurring() {
  const targets = [];
  if (S.isAdmin) Object.entries(LEVELS).filter(([k]) => k !== "head").forEach(([k, l]) => targets.push([`role:${k}`, l.plural]));
  const persons = S.isAdmin ? visibleKeys().filter(k => P(k).type !== "head") : reportsOf(S.me);
  persons.forEach(k => targets.push([`person:${k}`, P(k).name]));
  $("#rFormCard").hidden = !targets.length;
  const cur = $("#rTarget").value; $("#rTarget").innerHTML = targets.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join(""); if (targets.some(t => t[0] === cur)) $("#rTarget").value = cur;
  const fcur = S.rFilter;
  $("#rFilter").innerHTML = `<option value="all">Everything I can see</option>` + Object.entries(LEVELS).filter(([k]) => k !== "head").map(([k, l]) => `<option value="role:${k}">${esc(l.plural)}</option>`).join("") + visibleKeys().filter(k => P(k).type !== "head").map(k => `<option value="person:${k}">${esc(P(k).name)}</option>`).join("");
  $("#rFilter").value = fcur;
  const wd = workdays();
  $("#workdays").innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" data-wd="${d}" aria-pressed="${wd.includes(d)}" ${S.isAdmin ? "" : "disabled"}>${DAYS[d]}</button>`).join("");
  const vis = new Set(visibleKeys());
  const rows = [...S.recurring.entries()].map(([id, r]) => ({ id, ...r }))
    .filter(r => r.scope === "role" ? (S.isAdmin || membersFor(r).some(m => vis.has(m))) : vis.has(r.member))
    .filter(r => S.rFilter === "all" || (S.rFilter.startsWith("role:") ? (r.scope === "role" && r.role === S.rFilter.slice(5)) || (r.scope === "person" && P(r.member).type === S.rFilter.slice(5)) : (r.scope === "person" && r.member === S.rFilter.slice(7)) || (r.scope === "role" && P(S.rFilter.slice(7)).type === r.role)))
    .sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "role" ? -1 : 1) || String(a.role || a.member).localeCompare(String(b.role || b.member)) || ["daily", "weekly", "monthly"].indexOf(a.freq) - ["daily", "weekly", "monthly"].indexOf(b.freq) || String(a.title).localeCompare(String(b.title)));
  $("#rBody").innerHTML = rows.length ? rows.map(r => {
    const can = canEditTpl(r), on = r.active !== false;
    const who = r.scope === "role" ? `<div class="mname">${esc(LEVELS[r.role]?.plural || r.role)}</div><div class="mrole">${membersFor(r).length} people</div>` : personCell(P(r.member).name, "Just this person");
    return `<tr><td>${who}</td>
      <td>${can ? `<textarea class="titleEdit" data-tid="${r.id}" rows="1" maxlength="300">${esc(r.title)}</textarea>` : `<div class="ttl">${esc(r.title)}</div>`}<span class="cat">${esc(r.category || "Other")}</span></td>
      <td>${repeatsLabel(r)}</td><td class="date">${r.start ? fmtDate(r.start) : "–"}</td>
      <td>${(() => { const p = tplProof(r); return `<button class="toggle ${p.on ? "on" : ""}" data-tproof="${r.id}" ${can ? "" : "disabled"}>${p.on ? "Required" : "Off"}</button>${p.on ? (can ? `<textarea class="titleEdit small" data-tprompt="${r.id}" rows="1" maxlength="200">${esc(p.prompt)}</textarea>` : `<div class="hint">${esc(p.prompt)}</div>`) : ""}`; })()}</td>
      <td><button class="toggle ${on ? "on" : ""}" data-ttoggle="${r.id}" ${can ? "" : "disabled"}>${on ? "Active" : "Paused"}</button></td>
      <td>${can ? `<button class="btn ghost sm" data-tdel="${r.id}">${S.confirmDel === "r:" + r.id ? "Confirm" : "Delete"}</button>` : ""}</td></tr>`;
  }).join("") : `<tr><td colspan="7"><div class="empty-state"><b>No recurring tasks here yet</b></div></td></tr>`;
}
function syncRForm() { const f = $("#rFreq").value; $("#rWeekdayWrap").hidden = f !== "weekly"; $("#rDomWrap").hidden = f !== "monthly"; }
$("#rFreq").addEventListener("change", syncRForm);
$("#rFilter").addEventListener("change", e => { S.rFilter = e.target.value; render(); });
$("#rForm").addEventListener("submit", async e => {
  e.preventDefault(); const title = $("#rTitle").value.trim(), tgt = $("#rTarget").value; if (!title || !tgt) return;
  const [scope, val] = tgt.split(":");
  const d = { scope, title, category: $("#rCat").value, freq: $("#rFreq").value, weekday: +$("#rWeekday").value, dom: Math.min(31, Math.max(1, Math.round(+$("#rDom").value || 1))), start: $("#rStart").value || todayISO(), active: true, createdBy: S.me, createdAt: now(), updatedAt: now() };
  if (scope === "role") Object.assign(d, { role: val, member: null, manager: null }); else Object.assign(d, { role: null, member: val, ...link(val) });
  $("#rSubmit").disabled = true;
  try { await guard(addDoc(collection(db, "recurring"), d)); $("#rTitle").value = ""; toast("Recurring task added. It appears on the daily list from " + fmtDate(d.start) + "."); } catch (err) {}
  $("#rSubmit").disabled = false;
});
$("#rBody").addEventListener("change", async e => {
  const pid = e.target.dataset.tprompt;
  if (pid) { const r = S.recurring.get(pid), v = e.target.value.trim(); if (r && v && v !== r.proofPrompt) { try { await guard(updateDoc(doc(db, "recurring", pid), { proof: true, proofPrompt: v, updatedAt: now() })); toast("Proof question updated."); } catch (err) {} } return; }
  const id = e.target.dataset.tid; if (!id) return; const r = S.recurring.get(id), v = e.target.value.trim(); if (!r || !v || v === r.title) return;
  try { await guard(updateDoc(doc(db, "recurring", id), { title: v, updatedAt: now() })); toast("Updated. New tasks use this wording."); } catch (err) {}
});
$("#rBody").addEventListener("click", async e => {
  const tp = e.target.closest("[data-tproof]"); if (tp) { const id = tp.dataset.tproof, r = S.recurring.get(id), p = tplProof(r); try { await guard(updateDoc(doc(db, "recurring", id), { proof: !p.on, proofPrompt: p.prompt, updatedAt: now() })); } catch (err) {} return; }
  const tg = e.target.closest("[data-ttoggle]"); if (tg) { const id = tg.dataset.ttoggle, r = S.recurring.get(id); try { await guard(updateDoc(doc(db, "recurring", id), { active: r.active === false, updatedAt: now() })); } catch (err) {} return; }
  const d = e.target.closest("[data-tdel]"); if (!d) return; const id = d.dataset.tdel, key = "r:" + id;
  if (S.confirmDel !== key) { S.confirmDel = key; render(); setTimeout(() => { if (S.confirmDel === key) { S.confirmDel = null; render(); } }, 4000); return; }
  S.confirmDel = null; try { await guard(deleteDoc(doc(db, "recurring", id))); toast("Deleted. Tasks already on the list stay."); } catch (err) {}
});
$("#workdays").addEventListener("click", async e => {
  const b = e.target.closest("[data-wd]"); if (!b || !S.isAdmin) return; const d = +b.dataset.wd; let wd = [...workdays()];
  wd = wd.includes(d) ? wd.filter(x => x !== d) : [...wd, d]; if (!wd.length) return;
  try { await guard(setDoc(doc(db, "settings", "main"), { ...S.settings, workdays: wd.sort(), updatedAt: now() })); } catch (err) {}
});

/* ---------------- metrics view ---------------- */
const mId = (m, mo) => m + "_" + mo;
function metricItems() {
  const d = S.metrics.get(mId(S.mMember, S.mMonth));
  if (d && Array.isArray(d.items)) return { items: d.items, saved: true };
  return { items: (METRIC_TEMPLATES[P(S.mMember).type] || METRIC_TEMPLATES.pm).map(n => ({ name: n, target: "", actual: "", note: "" })), saved: false };
}
function renderMetrics() {
  const p = P(S.mMember), can = canUpdate(S.mMember), { items, saved } = metricItems();
  $("#mTitle").textContent = `${p.name} · ${monthName(S.mMonth)}`; $("#mAdd").hidden = !can;
  const auto = autoMetricsLive(S.mMember, S.mMonth), autoNames = new Set((auto || []).map(a => a.name.toLowerCase()));
  const autoHtml = auto === null ? `<tr class="autoRow"><td colspan="5" class="hint">Loading sales from Whatsales…</td></tr>`
    : auto.length ? auto.map(a => `<tr class="autoRow"><td><b>${esc(a.name)}</b> <span class="chip auto">Auto · Whatsales</span></td><td>${esc(a.target || "–")}</td><td><b class="${a.cls || ""}">${esc(a.actual || "–")}</b></td><td class="hint">${esc(a.note || "")}</td><td></td></tr>`).join("")
    : `<tr class="autoRow"><td colspan="5" class="hint">No Whatsales sales uploaded for ${esc(monthName(S.mMonth))} yet. Sales, margin and TACoS fill in here automatically once they are.</td></tr>`;
  $("#mBody").innerHTML = autoHtml + items.map((it, i) => autoNames.has(String(it.name || "").toLowerCase()) ? "" : `<tr>${["name", "target", "actual", "note"].map(f => `<td>${can ? `<input type="text" data-mi="${i}" data-mf="${f}" value="${esc(it[f])}" maxlength="${f === "note" ? 300 : 80}">` : esc(it[f] || "–")}</td>`).join("")}
    <td>${can ? `<button class="btn ghost sm" data-mdel="${i}" aria-label="Remove">✕</button>` : ""}</td></tr>`).join("") + (!saved ? `<tr><td colspan="5" class="hint">Suggested metrics for this role. They save as soon as someone enters a value.</td></tr>` : "");
  const rid = "m_" + mId(S.mMember, S.mMonth), r = S.reviews.get(rid) || {}, rv = canManage(S.mMember) && S.mMember !== S.me;
  $("#mReview").innerHTML = `<h2>Month review</h2>` + (rv
    ? `<label class="field"><span>Rating (out of 10)</span><input type="number" min="1" max="10" step="0.5" data-rf="rating" value="${r.rating ?? ""}"></label><label class="field"><span>Comment</span><textarea data-rf="comment" rows="4" maxlength="800">${esc(r.comment || "")}</textarea></label>`
    : `<div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not reviewed yet"}</div>`);
}
/* ---------- automatic metrics from Whatsales ---------- */
const metricSales = new Map(); // month -> { agg, targets } | "loading"
function monthSalesData(m) {
  const v = metricSales.get(m); if (v && v !== "loading") return v; if (v === "loading") return null;
  metricSales.set(m, "loading");
  Promise.all([getDocs(query(collection(db, "sales"), where("month", "==", m))), getDocs(query(collection(db, "targets"), where("month", "==", m)))])
    .then(([sd, td]) => { metricSales.set(m, { agg: monthAgg(sd.docs.map(d => ({ id: d.id, ...d.data() })), m), targets: mergeTargets(td.docs, m) }); render(); })
    .catch(() => { metricSales.delete(m); });
  return null;
}
function autoMetrics(k, m, data) {
  const t = P(k).type, c = apprCfg(), x = salesFor(k, { sales: { [m]: data.agg }, targets: { [m]: data.targets } }, [m]);
  if (!x.rev && !x.t) return [];
  const len = monthLen(m), closed = m < todayISO().slice(0, 7), days = closed ? (data.agg.covered || 0) : (data.agg.to ? +data.agg.to.slice(8) : 0);
  const cover = days < len ? `Sales uploaded for ${days} of ${len} days${x.t ? "; target pro-rated to match" : ""}` : "Full month";
  const p = v => v == null ? "–" : (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, "") + "%";
  const tacos = x.rev ? x.ad / x.rev * 100 : null, margin = x.rev ? x.profit / x.rev * 100 : null, ach = x.t ? x.rev / x.t * 100 : null;
  const out = [];
  if (t !== "ppc" && t !== "ppcexec") out.push({ name: t === "head" ? "Total sales vs target" : "Sales vs target", target: x.t ? gbp(x.t) : "No target set", actual: gbp(x.rev), note: (ach != null ? p(ach) + " of target · " : "") + cover, cls: ach == null ? "" : ach >= 100 ? "pos" : ach >= 90 ? "" : "neg" });
  if (t !== "ppc" && t !== "ppcexec") out.push({ name: t === "head" ? "Net margin %" : "Margin %", target: "≥ " + c.marginMin + "%", actual: p(margin), note: "Est. profit after VAT ÷ sales", cls: margin == null ? "" : margin >= c.marginMin ? "pos" : "neg" });
  out.push({ name: "TACoS %", target: c.tacosMin + "–" + c.tacosMax + "%", actual: p(tacos), note: "Ad spend " + gbp(x.ad) + " ÷ sales " + gbp(x.rev), cls: tacos == null ? "" : tacos <= c.tacosMax ? "pos" : "neg" });
  if (t === "ppc" || t === "ppcexec") for (const [ch] of CHANNELS) { const v = x.ch[ch]; if (v && v.rev) out.push({ name: "TACoS % – " + chLabel(ch), target: "≤ " + c.tacosMax + "%", actual: p(v.ad / v.rev * 100), note: "Ad spend " + gbp(v.ad) + " on sales " + gbp(v.rev), cls: v.ad / v.rev * 100 <= c.tacosMax ? "pos" : "neg" }); }
  if (t === "ppc") out.push({ name: "Ad spend", target: "", actual: gbp(x.ad), note: cover });
  return out;
}
function autoMetricsLive(k, m) { const d = monthSalesData(m); return d ? autoMetrics(k, m, d) : null; }
/* The admin's screen also stores them with each month's metrics (daily, alongside the summaries), for the quarter view and exports. */
async function saveAutoMetrics(m) {
  const [sd, td] = await Promise.all([getDocs(query(collection(db, "sales"), where("month", "==", m))), getDocs(query(collection(db, "targets"), where("month", "==", m)))]);
  const data = { agg: monthAgg(sd.docs.map(d => ({ id: d.id, ...d.data() })), m), targets: mergeTargets(td.docs, m) }; metricSales.set(m, data);
  let batch = writeBatch(db), n = 0;
  for (const [k, pp] of S.people) { if (pp.active === false) continue; const auto = autoMetrics(k, m, data); if (!auto.length) continue;
    batch.set(doc(db, "metrics", mId(k, m)), { member: k, ...shared(k), month: m, q: qOf(m + "-01"), auto: auto.map(({ cls, ...a }) => a), autoAt: now() }, { merge: true });
    if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); } }
  if (n % 400) await batch.commit();
}
async function saveMetrics(items) {
  try { await guard(setDoc(doc(db, "metrics", mId(S.mMember, S.mMonth)), { member: S.mMember, ...shared(S.mMember), month: S.mMonth, q: qOf(S.mMonth + "-01"), items, updatedAt: now() })); } catch (e) {}
}
$("#mMember").addEventListener("change", e => { S.mMember = e.target.value; render(); });
$("#mMonth").addEventListener("change", e => { if (e.target.value) { S.mMonth = e.target.value; syncSubs(); render(); } });
$("#mBody").addEventListener("change", e => { const el = e.target; if (el.dataset.mi == null) return; const copy = metricItems().items.map(i => ({ ...i })); const i = +el.dataset.mi; if ((copy[i][el.dataset.mf] || "") === el.value.trim()) return; copy[i][el.dataset.mf] = el.value.trim(); saveMetrics(copy); });
$("#mBody").addEventListener("click", e => { const b = e.target.closest("[data-mdel]"); if (b) saveMetrics(metricItems().items.filter((_, i) => i !== +b.dataset.mdel)); });
$("#mAdd").addEventListener("click", () => saveMetrics([...metricItems().items, { name: "New metric", target: "", actual: "", note: "" }]));
$("#mReview").addEventListener("change", async e => {
  const f = e.target.dataset.rf; if (!f) return; const rid = "m_" + mId(S.mMember, S.mMonth), r = S.reviews.get(rid) || {};
  const v = f === "rating" ? cleanRating(e.target.value) : e.target.value.trim();
  try { await guard(setDoc(doc(db, "reviews", rid), { ...r, kind: "month", [f]: v, member: S.mMember, ...shared(S.mMember), month: S.mMonth, q: qOf(S.mMonth + "-01"), by: S.me, updatedAt: now() })); } catch (err) {}
});

/* ---------------- monthly summaries (one small record per person per month) ---------------- */
const localDay = ts => iso(new Date(ts));
const isYear = p => /^\d{4}$/.test(p);
const periodMonths = () => isYear(S.qSel) ? Array.from({ length: 12 }, (_, i) => S.qSel + "-" + pad(i + 1)) : qMonths(S.qSel);
const periodQuarters = () => S.tab !== "quarter" ? [] : isYear(S.qSel) ? [1, 2, 3, 4].map(n => S.qSel + "-Q" + n) : [S.qSel];
const periodYears = () => [S.qSel.slice(0, 4)];
const DATA_START = "2026-11";
/* A month's summary is used when it exists, except the current month, whose summary must be from today. */
function hasSummaryMonth(m) {
  const b = (S.settings.summarized || {})[m]; if (!b) return false;
  return m < todayISO().slice(0, 7) || localDay(b) === todayISO();
}
function summarizeMonth(m, tasks, taskRevs, monthRevs) {
  const today = todayISO(), by = new Map(), get = k => { if (!by.has(k)) by.set(k, { tasks: 0, ontime: 0, delayed: 0, overdue: 0, pending: 0, assigned: 0, own: 0, rated: 0, ratingSum: 0, lateMins: 0, proofMissing: 0, issues: 0, missed: [], byCat: {} }); return by.get(k); };
  for (const t of tasks) {
    if (!t.member || !t.date || t.date > today) continue; const x = get(t.member);
    const cat = t.category || "Other", c = x.byCat[cat] || (x.byCat[cat] = { tasks: 0, ontime: 0, delayed: 0, overdue: 0, rated: 0, ratingSum: 0, proofMissing: 0, issues: 0 });
    x.tasks++; c.tasks++; if (t.kind === "assigned") x.assigned++; if (!t.recId && t.kind !== "assigned" && t.createdBy === t.member) x.own++;
    if (t.status === "ontime") { x.ontime++; c.ontime++; } else if (t.status === "delayed") { x.delayed++; c.delayed++; x.lateMins += +t.lateMins || 0; } else if (isOverdue(t)) { x.overdue++; c.overdue++; } else x.pending++;
    const r = taskRevs.get(t.id); if (r && typeof r.rating === "number") { x.rated++; x.ratingSum += r.rating; c.rated++; c.ratingSum += r.rating; }
    if (isDone(t) && t.proof && !t.proofNote) { x.proofMissing++; c.proofMissing++; }
    if (t.verified === "issue") { x.issues++; c.issues++; }
    if ((t.status === "delayed" || isOverdue(t)) && x.missed.length < 80) x.missed.push({ t: String(t.title || "").slice(0, 100), d: t.date, s: t.status === "delayed" ? "delayed" : "overdue", r: String(t.reason || "").slice(0, 140) });
  }
  for (const r of monthRevs) if (r.member) { const x = get(r.member); if (typeof r.rating === "number") x.monthRating = r.rating; if (r.comment) x.monthComment = String(r.comment).slice(0, 400); }
  return by;
}
let summaryRun = false; const SUMMARY_VER = 2;
async function maybeBuildSummaries(force) {
  if (!S.isAdmin || S.preview || !S.loaded.people || !S.loaded.settings || (summaryRun && !force)) return; summaryRun = true;
  const cur = todayISO().slice(0, 7), done = S.settings.summarized || {}, todo = [], old = (S.settings.summaryVer || 0) < SUMMARY_VER;
  for (let m = DATA_START; m <= cur; m = nextMonth(m)) {
    const b = done[m], settle = addDays(nextMonth(m) + "-01", 10); // closed months keep refreshing for 10 days, for late ratings
    if (old || force === m || !b || (localDay(b) < todayISO() && (m === cur || localDay(b) <= settle))) todo.push(m);
  }
  let ok = true;
  for (const m of todo) { try { await buildSummary(m); } catch (e) { ok = false; console.warn("summary", m, e); banner("Couldn't build the " + monthName(m) + " summary: " + e.message); break; } }
  if (ok && old) { try { await setDoc(doc(db, "settings", "main"), { summaryVer: SUMMARY_VER }, { merge: true }); } catch (e) {} }
}
async function buildSummary(m) {
  const [ts, tr, mr] = await Promise.all([
    getDocs(query(collection(db, "tasks"), where("month", "==", m))),
    getDocs(query(collection(db, "reviews"), where("kind", "==", "task"), where("month", "==", m))),
    getDocs(query(collection(db, "reviews"), where("kind", "==", "month"), where("month", "==", m)))]);
  const by = summarizeMonth(m, ts.docs.map(d => ({ id: d.id, ...d.data() })), new Map(tr.docs.map(d => [d.id, d.data()])), mr.docs.map(d => d.data()));
  let batch = writeBatch(db), n = 0;
  for (const [k, x] of by) {
    if (!S.people.has(k)) continue;
    batch.set(doc(db, "summary", m + "__" + k), { member: k, ...shared(k), month: m, year: m.slice(0, 4), q: qOf(m + "-01"), ...x, builtAt: now() });
    if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
  }
  if (n % 400) await batch.commit();
  try { await saveAutoMetrics(m); } catch (e) { console.warn("auto metrics", m, e); }
  await setDoc(doc(db, "settings", "main"), { summarized: { [m]: now() } }, { merge: true });
}
/* Stats for one person over the selected quarter or year: summaries for finished months, live tasks otherwise. */
function periodStats(k) {
  const out = { n: 0, on: 0, del: 0, over: 0, rated: 0, rsum: 0, missed: [], months: [] }, today = todayISO();
  for (const m of periodMonths()) {
    if (m > today.slice(0, 7) || m < DATA_START) { out.months.push({ m, empty: true }); continue; }
    let x;
    if (hasSummaryMonth(m)) { x = S.summaries.get(m + "__" + k) || { tasks: 0, ontime: 0, delayed: 0, overdue: 0, rated: 0, ratingSum: 0, missed: [] }; }
    else {
      const ts = [...S.tasks.entries()].map(([id, t]) => ({ id, ...t })).filter(t => t.member === k && t.date.slice(0, 7) === m);
      const mr = S.reviews.get("m_" + k + "_" + m) || {};
      x = summarizeMonth(m, ts, new Map(ts.map(t => [t.id, rev(t.id)])), [{ member: k, ...mr }]).get(k) || { tasks: 0, ontime: 0, delayed: 0, overdue: 0, rated: 0, ratingSum: 0, missed: [] };
    }
    const mrv = S.reviews.get("m_" + k + "_" + m); const monthRating = mrv && typeof mrv.rating === "number" ? mrv.rating : x.monthRating;
    out.n += x.tasks; out.on += x.ontime; out.del += x.delayed; out.over += x.overdue; out.rated += x.rated; out.rsum += x.ratingSum; out.missed.push(...(x.missed || []));
    out.months.push({ m, tasks: x.tasks, on: x.ontime, del: x.delayed, over: x.overdue, avg: x.rated ? x.ratingSum / x.rated : null, mr: monthRating ?? null, live: !hasSummaryMonth(m) });
  }
  const mrs = out.months.map(x => x.mr).filter(v => typeof v === "number");
  out.avg = out.rated ? out.rsum / out.rated : null; out.mavg = mrs.length ? mrs.reduce((a, b) => a + b, 0) / mrs.length : null;
  out.missed.sort((a, b) => a.d.localeCompare(b.d));
  return out;
}
const pctTxt = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
function renderQuarter() {
  const cur = qOf(todayISO()), opts = []; let [y, n] = [+cur.slice(0, 4), +cur.slice(-1)];
  for (let i = 0; i < 6; i++) { opts.push(y + "-Q" + n); n--; if (!n) { n = 4; y--; } }
  const years = [...new Set([todayISO().slice(0, 4), DATA_START.slice(0, 4)])].sort().reverse();
  $("#qSel").innerHTML = `<optgroup label="Quarter">${opts.map(q => `<option value="${q}" ${q === S.qSel ? "selected" : ""}>${q.replace("-", " ")}</option>`).join("")}</optgroup>`
    + `<optgroup label="Full year">${years.map(yr => `<option value="${yr}" ${yr === S.qSel ? "selected" : ""}>${yr} (full year)</option>`).join("")}</optgroup>`;
  const yearMode = isYear(S.qSel), label = yearMode ? S.qSel : S.qSel.replace("-", " ");
  $("#qExport").hidden = !(S.isAdmin && !S.preview);
  const keys = taskKeys().filter(k => P(k).type !== "head");
  $("#qCards").innerHTML = keys.map(k => { const s = periodStats(k), done = s.on + s.del, p = P(k);
    return `<button class="qcard" data-q="${k}" aria-pressed="${S.qMember === k}">${personCell(p.name, p.role || LEVELS[p.type]?.label || "")}
      <div class="bar">${done ? `<i class="g" style="width:${s.on / done * 100}%"></i><i class="r" style="width:${s.del / done * 100}%"></i>` : ""}</div>
      <div class="qstats"><div><b>${s.n}</b><span>Tasks</span></div><div><b>${pctTxt(s.on, done)}</b><span>On time</span></div><div><b>${s.del}</b><span>Delayed</span></div>
      <div><b>${s.over}</b><span>Missed</span></div><div><b>${s.avg != null ? s.avg.toFixed(1) : "–"}</b><span>Task avg</span></div><div><b>${s.mavg != null ? s.mavg.toFixed(1) : "–"}</b><span>Month avg</span></div></div></button>`; }).join("");
  const d = $("#qDetail"); if (!S.qMember || !keys.includes(S.qMember)) { d.innerHTML = ""; return; }
  const k = S.qMember, p = P(k), s = periodStats(k), rv = canManage(k) && k !== S.me;
  const rows = s.months.filter(x => !x.empty);
  const trend = `<h3>Month by month</h3><div class="scrollx"><table class="trend" style="min-width:620px"><thead><tr><th>Month</th><th class="num">Tasks</th><th>On time</th><th class="num">Delayed</th><th class="num">Missed</th><th class="num">Task avg</th><th class="num">Month rating</th></tr></thead><tbody>${rows.length ? rows.map(x => { const dn = x.on + x.del, pc = dn ? Math.round(x.on / dn * 100) : null;
      return `<tr><td>${monthName(x.m)}${x.live ? ` <span class="hint">· live</span>` : ""}</td><td class="num">${x.tasks}</td><td><div class="ach"><div class="track"><div class="fill ${pc == null ? "" : pc >= 90 ? "good" : pc >= 75 ? "warn" : "bad"}" style="width:${pc ?? 0}%"></div></div><b>${pc == null ? "–" : pc + "%"}</b></div></td><td class="num">${x.del}</td><td class="num">${x.over}</td><td class="num">${x.avg != null ? x.avg.toFixed(1) : "–"}</td><td class="num">${x.mr != null ? x.mr : "–"}</td></tr>`; }).join("") : `<tr><td colspan="7" class="hint">No data for this period yet.</td></tr>`}</tbody></table></div>`;
  const missed = `<h3>Delayed or missed tasks (${s.missed.length})</h3>${s.missed.length ? `<ul class="list">${s.missed.slice(0, 200).map(t => `<li>${esc(t.t)}<small>${fmtDate(t.d)} · ${t.s === "delayed" ? "Delayed" : "Missed"}${t.r ? " · " + esc(t.r) : " · no reason given"}</small></li>`).join("")}</ul>` : `<span class="hint">None in this period.</span>`}`;
  const metricsHtml = yearMode ? "" : qMonths(S.qSel).map(mo => { const m = S.metrics.get(mId(k, mo)), mr = S.reviews.get("m_" + k + "_" + mo) || {}; const an = new Set(((m && m.auto) || []).map(a => a.name.toLowerCase())); const items = [...((m && m.auto) || []), ...(m && m.items || []).filter(i => !an.has(String(i.name || "").toLowerCase()))].filter(i => i.target || i.actual);
    return `<h3>${monthName(mo)}${typeof mr.rating === "number" ? ` <span class="hint">· rated ${mr.rating}/10</span>` : ""}</h3>${items.length ? `<div class="scrollx"><table style="min-width:520px"><thead><tr><th>Metric</th><th>Target</th><th>Actual</th><th>Note</th></tr></thead><tbody>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.target)}</td><td>${esc(i.actual)}</td><td>${esc(i.note)}</td></tr>`).join("")}</tbody></table></div>` : `<span class="hint">No metrics entered.</span>`}${mr.comment ? `<div class="ro">${esc(mr.comment)}</div>` : ""}`; }).join("");
  let side;
  if (yearMode) {
    const qr = [1, 2, 3, 4].map(n => ({ q: S.qSel + "-Q" + n, r: S.reviews.get("q_" + k + "_" + S.qSel + "-Q" + n) || {} }));
    side = `<div class="card"><h2>Quarter ratings ${S.qSel}</h2>${qr.map(x => `<div class="qrow"><b>${x.q.slice(-2)}</b> <span class="rbig sm">${typeof x.r.rating === "number" ? x.r.rating : "–"}</span><span class="hint"> / 10</span>${x.r.comment ? `<div class="ro">${esc(x.r.comment)}</div>` : ""}</div>`).join("")}</div>`;
  } else {
    const rid = "q_" + k + "_" + S.qSel, r = S.reviews.get(rid) || {};
    side = `<div class="card live"><h2>Quarter appraisal note</h2>${rv
      ? `<label class="field"><span>Overall rating</span><input type="number" min="1" max="10" step="0.1" data-qf="rating" value="${r.rating ?? ""}"></label><label class="field"><span>Appraisal comment</span><textarea data-qf="comment" rows="6" maxlength="1500">${esc(r.comment || "")}</textarea></label><button class="btn" id="qCopy">Copy comment</button>`
      : `<div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not written yet"}</div>`}</div>`;
  }
  d.innerHTML = `<div class="grid2"><div class="card"><h2>${esc(p.name)} · ${esc(label)}</h2>${trend}${missed}${metricsHtml}</div>${side}</div>`;
}
/* ---------------- Excel export / backup (admin) ---------------- */
async function exportRange(from, to) {
  if (!S.isAdmin) return; if (from > to) [from, to] = [to, from];
  const months = []; for (let m = from; m <= to; m = nextMonth(m)) months.push(m);
  if (months.length > 24) { toast("Pick 24 months or fewer."); return; }
  toast("Preparing the Excel file… this reads every record in the range once.");
  const XLSX = await loadXLSX(), qs = [...new Set(months.map(m => qOf(m + "-01")))];
  const all = async (coll, ...w) => (await getDocs(query(collection(db, coll), ...w))).docs.map(d => ({ id: d.id, ...d.data() }));
  const tasks = [], trevs = new Map(), mrevs = [], qrevs = [], metrics = [], sales = [], targets = {};
  for (const m of months) {
    tasks.push(...await all("tasks", where("month", "==", m)));
    (await all("reviews", where("kind", "==", "task"), where("month", "==", m))).forEach(r => trevs.set(r.id, r));
    mrevs.push(...await all("reviews", where("kind", "==", "month"), where("month", "==", m)));
    sales.push(...await all("sales", where("month", "==", m)));
    targets[m] = mergeTargets((await getDocs(query(collection(db, "targets"), where("month", "==", m)))).docs, m);
  }
  for (const q of qs) { qrevs.push(...await all("reviews", where("kind", "==", "quarter"), where("q", "==", q))); metrics.push(...await all("metrics", where("q", "==", q))); }
  const name = k => P(k).name, role = k => P(k).role || LEVELS[P(k).type]?.label || "";
  const stat = t => t.status === "ontime" ? "On time" : t.status === "delayed" ? "Delayed" : isOverdue(t) ? "Missed" : "Pending";
  const sumRows = [];
  for (const m of months) {
    const by = summarizeMonth(m, tasks.filter(t => t.month === m), trevs, mrevs.filter(r => r.month === m));
    for (const [k, x] of by) { const dn = x.ontime + x.delayed;
      sumRows.push({ Month: m, Person: name(k), Role: role(k), Manager: managersOf(k).map(name).join(" & "), Tasks: x.tasks, "On time": x.ontime, Delayed: x.delayed, Missed: x.overdue, Pending: x.pending,
        "On-time %": dn ? Math.round(x.ontime / dn * 100) : "", "Assigned tasks": x.assigned, "Avg task rating": x.rated ? +(x.ratingSum / x.rated).toFixed(2) : "", "Tasks rated": x.rated,
        "Total minutes late": x.lateMins, "Done without proof": x.proofMissing, "Verified with issue": x.issues, "Month rating": x.monthRating ?? "", "Month comment": x.monthComment || "" }); }
  }
  sumRows.sort((a, b) => a.Month.localeCompare(b.Month) || a.Person.localeCompare(b.Person));
  const taskRows = tasks.sort((a, b) => a.date.localeCompare(b.date) || (P(a.member).order ?? 99) - (P(b.member).order ?? 99)).map(t => { const r = trevs.get(t.id) || {};
    return { Date: t.date, Due: t.due || t.date, "Due time": t.dueTime || "", Person: name(t.member), Role: role(t.member), Manager: t.manager ? name(t.manager) : "", Task: t.title, Category: t.category || "",
      Type: t.kind === "assigned" ? "Assigned" + (t.createdBy && t.createdBy !== t.member ? " by " + name(t.createdBy) : "") : t.recId ? "Recurring" : "Own", Frequency: t.freq || "", Priority: t.priority || "normal",
      Status: stat(t), "Completed at": t.completedAt || "", "Minutes late": t.lateMins ?? "", "Delay days": t.delayDays ?? "", Reason: t.reason || "", "Proof note": t.proofNote || "", "Proof link": t.proofLink || "",
      Verified: t.verified === "ok" ? "OK" : t.verified === "issue" ? "Issue" : "", "Verified by": t.verifiedBy ? name(t.verifiedBy) : "", "Task rating": typeof r.rating === "number" ? r.rating : "", "Task comment": r.comment || "", "Reviewed by": r.by ? name(r.by) : "" }; });
  const wb = XLSX.utils.book_new(), add = (rows, title, widths) => { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ "(no data)": "" }]); if (widths) ws["!cols"] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, title); };
  add(sumRows, "Monthly summary", [9, 22, 22, 22, 7, 8, 8, 8, 8, 10, 10, 12, 10, 12, 12, 12, 11, 50]);
  add(taskRows, "Tasks", [11, 11, 8, 22, 20, 18, 60, 18, 18, 9, 8, 9, 20, 10, 9, 30, 40, 30, 8, 16, 9, 40, 16]);
  add(mrevs.map(r => ({ Month: r.month, Person: name(r.member), Rating: r.rating ?? "", Comment: r.comment || "", By: r.by ? name(r.by) : "" })), "Month reviews", [9, 22, 8, 80, 18]);
  add(qrevs.map(r => ({ Quarter: r.q, Person: name(r.member), Rating: r.rating ?? "", Comment: r.comment || "", By: r.by ? name(r.by) : "" })), "Quarter reviews", [9, 22, 8, 80, 18]);
  add(metrics.filter(x => months.includes(x.month)).flatMap(x => [...(x.auto || []).map(i => ({ ...i, src: "Whatsales (auto)" })), ...(x.items || []).map(i => ({ ...i, src: "Entered" }))].map(i => ({ Month: x.month, Person: name(x.member), Metric: i.name, Target: i.target, Actual: i.actual, Note: i.note, Source: i.src }))), "Metrics", [9, 22, 30, 14, 14, 44, 16]);
  add(sales.flatMap(d => Object.entries(d.lines || {}).map(([k, v]) => ({ From: d.from, To: d.to, "Product line": k.split("|")[0], Channel: chLabel(k.split("|")[1]), Owner: ownerOf(k.split("|")[0]) ? name(ownerOf(k.split("|")[0])) : "", Revenue: v.rev, Units: v.units, "Ad spend": v.ad, "Profit after VAT": v.profit }))), "Sales uploads", [11, 11, 26, 10, 20, 11, 8, 10, 14]);
  add(Object.entries(targets).flatMap(([m, cells]) => Object.entries(cells).map(([k, v]) => ({ Month: m, "Product line": k.split("|")[0], Channel: chLabel(k.split("|")[1]), Owner: ownerOf(k.split("|")[0]) ? name(ownerOf(k.split("|")[0])) : "", "Target (£)": v }))), "Targets", [9, 26, 10, 20, 11]);
  add(sortedKeys([...S.people.keys()]).map(k => ({ Person: name(k), Role: role(k), "Reports to": managersOf(k).map(name).join(" & "), Email: P(k).email || "", Active: P(k).active === false ? "No" : "Yes" })), "Team", [22, 24, 26, 30, 7]);
  XLSX.writeFile(wb, `Team-Tracker-${from}${to !== from ? "-to-" + to : ""}.xlsx`);
  toast(`Exported ${taskRows.length} tasks, ${sumRows.length} monthly summaries and all reviews.`);
}
$("#qExport").addEventListener("click", async () => { const ms = periodMonths().filter(m => m >= DATA_START && m <= todayISO().slice(0, 7)); if (!ms.length) { toast("No data in this period yet."); return; } try { await exportRange(ms[0], ms[ms.length - 1]); } catch (e) { toast("Export failed: " + e.message); } });
$("#bExport").addEventListener("click", async () => { const a = $("#bFrom").value, b = $("#bTo").value; if (!a || !b) { toast("Choose both months."); return; } try { await exportRange(a, b); } catch (e) { toast("Export failed: " + e.message); } });
$("#bRebuild").addEventListener("click", async () => { const m = $("#bTo").value || todayISO().slice(0, 7); try { await buildSummary(m); toast(monthName(m) + " summary rebuilt."); } catch (e) { toast(e.message); } });
$("#qSel").addEventListener("change", e => { S.qSel = e.target.value; syncSubs(); render(); });
$("#qCards").addEventListener("click", e => { const c = e.target.closest(".qcard"); if (c) { S.qMember = S.qMember === c.dataset.q ? null : c.dataset.q; render(); } });
$("#qDetail").addEventListener("change", async e => {
  const f = e.target.dataset.qf; if (!f) return; const k = S.qMember, rid = "q_" + k + "_" + S.qSel, r = S.reviews.get(rid) || {};
  const v = f === "rating" ? cleanRating(e.target.value) : e.target.value.trim();
  try { await guard(setDoc(doc(db, "reviews", rid), { ...r, kind: "quarter", [f]: v, member: k, ...shared(k), q: S.qSel, by: S.me, updatedAt: now() })); } catch (err) {}
});
$("#qDetail").addEventListener("click", async e => { if (!e.target.closest("#qCopy")) return; const ta = $("#qDetail textarea"); try { await navigator.clipboard.writeText(ta.value); toast("Copied."); } catch (err) { ta.select(); } });

/* ---------------- team view (admin) ---------------- */
function renderTeam() {
  if (!$("#bFrom").value) $("#bFrom").value = [DATA_START, prevMonth(todayISO().slice(0, 7))].sort().pop();
  if (!$("#bTo").value) $("#bTo").value = todayISO().slice(0, 7);
  const keys = sortedKeys([...S.people.keys()]);
  const mgrOpts = sel => `<option value="">— nobody —</option>` + keys.map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(P(k).name)}</option>`).join("");
  $("#pBody").innerHTML = keys.map(k => { const p = P(k);
    return `<tr><td>${personCell(p.name, p.active === false ? "Inactive" : "")}</td>
      <td><select data-pk="${k}" data-pf="type">${Object.entries(LEVELS).map(([v, l]) => `<option value="${v}" ${v === p.type ? "selected" : ""}>${esc(l.label)}</option>`).join("")}</select></td>
      <td><select data-pk="${k}" data-pf="manager">${mgrOpts(p.manager)}</select></td>
      <td><select data-pk="${k}" data-pf="manager2">${mgrOpts(managersOf(k).find(x => x !== p.manager) || "")}</select></td>
      <td><input type="text" data-pk="${k}" data-pf="email" value="${esc(p.email || "")}" placeholder="name@company.com" maxlength="120"></td>
      <td><div class="row" style="flex-wrap:wrap;gap:6px">${p.email ? `<button class="btn sm" data-login="${k}">Create login / resend</button>` : ""}<button class="btn ghost sm" data-active="${k}">${p.active === false ? "Reactivate" : "Deactivate"}</button></div></td></tr>`; }).join("");
  $("#pType").innerHTML = Object.entries(LEVELS).filter(([k]) => k !== "head").map(([v, l]) => `<option value="${v}">${esc(l.label)}</option>`).join("");
  $("#pMgr").innerHTML = mgrOpts(S.me);
}
$("#pBody").addEventListener("change", async e => {
  const k = e.target.dataset.pk, f = e.target.dataset.pf; if (!k || !f || !S.isAdmin) return; const p = P(k); let v = e.target.value.trim();
  try {
    if (f === "email") {
      v = v.toLowerCase(); if (v === (p.email || "")) return;
      if (p.email) await deleteDoc(doc(db, "logins", p.email));
      if (v) await setDoc(doc(db, "logins", v), { key: k });
      await updateDoc(doc(db, "people", k), { email: v }); toast("Email saved. Use “Create login” to send their password email.");
    } else if (f === "manager" || f === "manager2") {
      const first = f === "manager" ? (v || null) : (p.manager || null);
      const second = f === "manager2" ? (v || null) : (managersOf(k).find(x => x !== p.manager) || null);
      if (first && second === first) { toast("Pick a different person for “Also reports to”."); renderTeam(); return; }
      if ([first, second].includes(k)) { toast("Someone can't report to themselves."); renderTeam(); return; }
      await updateDoc(doc(db, "people", k), { manager: first, managers: [first, second].filter(Boolean) });
      toast("Reporting line updated. Their tasks move across in a moment.");
    } else { await updateDoc(doc(db, "people", k), { [f]: v, role: LEVELS[v]?.label || v }); }
  } catch (err) { toast("Couldn't save: " + err.message); }
});
/* When reporting lines change, existing records follow so the right team lead and product manager can see them.
   Runs on the admin's screen only, and only for people whose line actually changed. */
const lineSig = k => managersOf(k).map(m => chainOf(m).join(">")).join("|");
const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
let syncingLines = false;
async function maybeSyncLines() {
  if (!S.isAdmin || S.preview || syncingLines || !S.loaded.people || !S.loaded.settings) return;
  const stored = S.settings.lines || {}, now_ = {}, changed = [];
  for (const k of S.people.keys()) { now_[k] = lineSig(k); if (stored[k] !== now_[k]) changed.push(k); }
  const stale = [...S.people.keys()].filter(k => !sameList(P(k).upline, uplineOf(k)) || !Array.isArray(P(k).managers));
  if (!changed.length && !stale.length) return;
  syncingLines = true;
  try {
    for (const k of stale) await updateDoc(doc(db, "people", k), { upline: uplineOf(k), managers: managersOf(k) });
    let n = 0;
    for (const k of changed) n += await relinkMember(k);
    await setDoc(doc(db, "settings", "main"), { lines: now_ }, { merge: true });
    if (n) toast(`Reporting lines updated on ${n} record${n > 1 ? "s" : ""}.`);
  } catch (e) { banner("Couldn't update reporting lines: " + e.message); }
  finally { syncingLines = false; }
}
async function relinkMember(k) {
  const ms = managersOf(k); let total = 0;
  for (const coll of ["tasks", "reviews", "metrics", "gen", "recurring", "summary", "kras", "appraisal", "rankTargets", "ranks"]) {
    const snap = await getDocs(query(collection(db, coll), where("member", "==", k)));
    let batch = writeBatch(db), n = 0;
    for (const d of snap.docs) {
      const x = d.data(); if (coll === "recurring" && x.scope !== "person") continue;
      const specific = (coll === "tasks" && (x.kind === "assigned" || S.recurring.get(x.recId)?.scope === "person")) || coll === "recurring"
        || (coll === "gen" && S.recurring.get(x.tpl)?.scope === "person");
      const m = ms.includes(x.manager) ? x.manager : (ms[0] ?? null), chain = specific ? (m ? chainOf(m) : []) : uplineOf(k);
      if (x.manager === m && JSON.stringify(x.chain || null) === JSON.stringify(chain)) continue;
      batch.update(d.ref, { manager: m, chain }); total++;
      if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
    }
    if (n % 400) await batch.commit();
  }
  return total;
}
$("#pBody").addEventListener("click", async e => {
  const lk = e.target.closest("[data-login]"); const ak = e.target.closest("[data-active]");
  if (lk) { const p = P(lk.dataset.login); await createLogin(p.email); }
  if (ak) { const k = ak.dataset.active; try { await updateDoc(doc(db, "people", k), { active: P(k).active === false }); } catch (err) { toast(err.message); } }
});
async function createLogin(email) {
  if (!email) return;
  const temp = crypto.getRandomValues(new Uint32Array(4)).join("-") + "Aa!";
  const second = initializeApp(firebaseConfig, "creator-" + Date.now());
  try { await createUserWithEmailAndPassword(getAuth(second), email, temp); }
  catch (e) { if (e.code !== "auth/email-already-in-use") { toast("Couldn't create login: " + e.message); await deleteApp(second); return; } }
  await deleteApp(second);
  try { await sendPasswordResetEmail(auth, email); toast("Login ready. " + email + " has been emailed a link to set their password."); }
  catch (e) { toast("Login created, but the email failed: " + e.message); }
}
$("#pAdd").addEventListener("submit", async e => {
  e.preventDefault(); const name = $("#pName").value.trim(); if (!name) return;
  let key = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "person"; while (S.people.has(key)) key += "1";
  const type = $("#pType").value;
  try { await setDoc(doc(db, "people", key), { name, type, role: LEVELS[type].label, manager: $("#pMgr").value || null, managers: $("#pMgr").value ? [$("#pMgr").value] : [], start: todayISO(), email: "", admin: false, active: true, order: S.people.size + 1 }); $("#pName").value = ""; toast(name + " added. Now enter their email."); }
  catch (err) { toast(err.message); }
});

/* ---------------- import ---------------- */
$("#importBtn").addEventListener("click", async () => { const f = $("#importFile").files[0]; if (!f) { $("#importMsg").textContent = "Choose import-data.json first."; return; } await runImport(f, m => $("#importMsg").textContent = m); });
async function runImport(file, say) {
  let data; try { data = JSON.parse(await file.text()); } catch (e) { say("That file isn't valid JSON."); return; }
  const order = ["people", "settings", "recurring", "gen", "metrics", "reviews", "tasks"];
  let total = 0;
  try {
    for (const coll of order) {
      const docs = data[coll] || {}; const ids = Object.keys(docs);
      for (let i = 0; i < ids.length; i += 100) {
        const batch = writeBatch(db);
        ids.slice(i, i + 100).forEach(id => batch.set(doc(db, coll, id), docs[id], { merge: true }));
        await batch.commit(); total += Math.min(100, ids.length - i); say(`Importing… ${total} records`);
      }
    }
    say(`Done. Imported ${total} records.`);
  } catch (e) { say("Import stopped: " + e.message + ". Check that your email is in ownerEmails() in the security rules."); }
}

/* ---------------- sales vs target (Whatsales uploads) ---------------- */
const CHANNELS = [["amazon", "Amazon"], ["ebay", "eBay"], ["tiktok", "TikTok"], ["temu", "Temu"], ["bnq", "B&Q"], ["shopify", "Shopify"], ["wayfair", "Wayfair"], ["avasam", "Avasam"]];
const chLabel = c => (CHANNELS.find(x => x[0] === c) || [c, c])[1];
const DEFAULT_OWNERS = {
  "DM-Barrier Mat": "sana", "DM-Arran Mat": "sana", "DM-Coir Mat": "sana", "DM-Wash & Clean Mat": "sana", "Clocks": "sana", "Laundry Basket": "sana", "Laundry Handle Bags": "sana",
  "Airers & Rotary": "ali", "Fences - Fabric Fence": "ali", "Fences - Slatted": "ali", "Fences - High Quality": "ali", "Prop Line": "ali", "Post Pole": "ali", "Washing Line": "ali",
  "Christmas Bags": "ali", "Christmas Tree": "ali", "Fireplace Accessories": "ali",
  "Pets Care": "majid", "Knife Holders": "majid", "Toys & Games": "majid", "Eva Mat": "majid",
  "Window Cleaner": "majid", "Clearance item": "majid", "Fraday box": "majid"
};
const brandOf = t => { t = String(t || ""); if (/^\s*blado/i.test(t)) return "BLADO"; if (/funky\s*buys/i.test(t)) return "FB FunkyBuys"; if (/lexell/i.test(t)) return "Lexell"; if (/bio\s*kitty/i.test(t)) return "Biokitty"; if (/trend\s*makers/i.test(t)) return "TrendMakers"; return "Unbranded"; };
const money = n => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n || 0)).toLocaleString("en-GB");
const pct = (a, b) => b ? Math.round(a / b * 100) : null;
const prevMonth = m => { const [y, mm] = m.split("-").map(Number); return mm === 1 ? (y - 1) + "-12" : y + "-" + pad(mm - 1); };
const ownerOf = cat => { const v = S.owners[cat]; if (v === "none") return null; return v || DEFAULT_OWNERS[cat] || null; };
const canUploadSales = () => !S.preview && (S.isAdmin || P(S.me).type === "pm");
let salesUnsubs = [];
function syncSales() {
  salesUnsubs.forEach(u => u()); salesUnsubs = []; const m = S.sMonth;
  salesUnsubs.push(onSnapshot(query(collection(db, "sales"), where("month", "==", m)), snap => { S.sales = new Map(snap.docs.map(d => [d.id, d.data()])); render(); }, e => banner("Couldn't load sales: " + e.message)));
  salesUnsubs.push(onSnapshot(query(collection(db, "targets"), where("month", "==", m)), snap => { S.targets = mergeTargets(snap.docs, m); render(); }, e => banner("Couldn't load targets: " + e.message)));
  salesUnsubs.push(onSnapshot(query(collection(db, "targets"), where("month", "==", prevMonth(m))), snap => { S.prevTargets = mergeTargets(snap.docs, prevMonth(m)); }, () => {}));
}
/* Targets live in one shared doc per month ("2026-12", set by the admin) plus one doc per product manager ("2026-12__sana", from their uploads).
   A product manager's doc only counts for the product lines they own. */
function mergeTargets(docs, m) {
  const out = {}, apply = cells => { for (const [k, v] of Object.entries(cells || {})) { if (v === null || v === undefined || v === "") delete out[k]; else out[k] = +v; } };
  const base = docs.find(d => d.id === m); if (base) apply(base.data().cells);
  for (const d of docs) { const x = d.data(); if (d.id === m || !x.pm) continue; const own = {}; for (const [k, v] of Object.entries(x.cells || {})) if (ownerOf(k.split("|")[0]) === x.pm) own[k] = v; apply(own); }
  return out;
}
const canEditTargets = () => !S.preview && (S.isAdmin || P(S.me).type === "pm");
const canEditLine = c => S.isAdmin || ownerOf(c) === S.me;
/* Save target cells, each into its product manager's doc for the month. */
async function saveTargets(m, cells) {
  const byDoc = new Map();
  for (const [k, v] of Object.entries(cells)) {
    const o = ownerOf(k.split("|")[0]); if (!S.isAdmin && o !== S.me) continue;
    const id = o ? m + "__" + o : m; if (!byDoc.has(id)) byDoc.set(id, { o, cells: {} }); byDoc.get(id).cells[k] = v;
  }
  for (const [id, { o, cells: c }] of byDoc) await guard(setDoc(doc(db, "targets", id), o ? { month: m, pm: o, cells: c, updatedAt: now(), by: S.me } : { month: m, cells: c, updatedAt: now(), by: S.me }, { merge: true }));
  return [...byDoc.values()].reduce((a, x) => a + Object.keys(x.cells).length, 0);
}
/* ---------- Whatsales upload status: green when the expected day's sales are in, red when they aren't ----------
   Whatsales data settles after a couple of days, so the team uploads with a lag: on the 30th they upload the 27th (lag 3). */
const salesLag = () => { const v = +((S.settings || {}).salesLag); return v >= 1 && v <= 7 ? v : 3; };
const expectedDay = () => addDays(todayISO(), -salesLag());
let upUnsub = null, upMonth = null, upDocs = [];
function watchUploadStatus() {
  const m = expectedDay().slice(0, 7); if (m === upMonth) return;
  if (upUnsub) upUnsub(); upMonth = m; upDocs = [];
  upUnsub = onSnapshot(query(collection(db, "sales"), where("month", "==", m)), snap => { metricSales.clear(); upDocs = snap.docs.map(d => ({ id: d.id, from: d.data().from, to: d.data().to, uploadedBy: d.data().uploadedBy, uploadedAt: d.data().uploadedAt })); renderUploadStatus(); }, () => {});
}
/* Which days of a month have sales uploaded: single-day files, plus 1st-to-X files. */
function coveredDays(docs, m) {
  const out = new Map();
  for (const d of docs) { if (!d.from || d.from.slice(0, 7) !== m) continue;
    for (let x = d.from; x <= d.to; x = addDays(x, 1)) { const prev = out.get(x); if (!prev || (d.uploadedAt || "") > (prev.uploadedAt || "")) out.set(x, d); } }
  return out;
}
function uploadState() {
  const y = expectedDay(), cov = coveredDays(upDocs, y.slice(0, 7)), hit = cov.get(y);
  return { y, ok: !!hit, by: hit && hit.uploadedBy, at: hit && hit.uploadedAt, cov };
}
const timeOf = ts => { try { const d = new Date(ts); return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + (iso(d) === todayISO() ? "" : " on " + fmtDate(iso(d))); } catch (e) { return ""; } };
function renderUploadStatus() {
  if (!S.loaded.people || !upMonth) return;
  const st = uploadState(), dot = $("#upDot");
  dot.hidden = false; dot.className = "upDot " + (st.ok ? "ok" : "bad"); dot.title = "Whatsales sales for " + fmtDate(st.y) + (st.ok ? " are uploaded" : " are not uploaded yet");
  const msg = st.ok
    ? `<span class="light ok"></span><div><b>Whatsales uploaded for ${esc(fmtDate(st.y))}</b><span>${st.by ? "By " + esc(P(st.by).name) : ""}${st.at ? " at " + esc(timeOf(st.at)) : ""}. Sales vs target is up to date.</span></div>`
    : `<span class="light bad"></span><div><b>Whatsales not uploaded for ${esc(fmtDate(st.y))}</b><span>${canUploadSales() ? "Export Product Performance for " + esc(fmtDate(st.y)) + " from Whatsales and upload it on Sales vs target." : "Sales vs target isn't up to date yet. A product manager needs to upload the " + esc(fmtDate(st.y)) + " file."}</span></div>${canUploadSales() ? `<button class="btn sm primary" data-goupload="1" type="button">Upload now</button>` : ""}`;
  // day strip for the month on the Sales page
  const m = st.y.slice(0, 7), len = monthLen(m), last = +st.y.slice(8);
  let strip = ""; for (let i = 1; i <= len; i++) { const d = m + "-" + pad(i), hit = st.cov.get(d), fut = i > last;
    strip += `<i class="day ${fut ? "fut" : hit ? "ok" : "bad"}" title="${esc(fmtDate(d))}: ${fut ? "not yet" : hit ? "uploaded" + (hit.uploadedBy ? " by " + P(hit.uploadedBy).name : "") : "missing"}">${i}</i>`; }
  const missing = [...Array(last).keys()].map(i => m + "-" + pad(i + 1)).filter(d => !st.cov.has(d)).length;
  const sEl = $("#upSales"); sEl.hidden = false; sEl.className = "uploadStatus " + (st.ok ? "ok" : "bad");
  const lagCtl = S.isAdmin && !S.preview ? ` · <label>Upload lag <select id="lagSel">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === salesLag() ? "selected" : ""}>${n} day${n > 1 ? "s" : ""}</option>`).join("")}</select></label>` : "";
  sEl.innerHTML = msg + `<div class="days"><span class="hint">${esc(monthName(m))}: ${missing ? missing + " day" + (missing > 1 ? "s" : "") + " missing" : "every day uploaded"} · today the team uploads ${esc(fmtDate(st.y))} (${salesLag()}-day lag)${lagCtl}</span><div class="strip">${strip}</div></div>`;
  const tEl = $("#upTasks"); tEl.hidden = st.ok || !canUploadSales(); tEl.className = "uploadStatus bad compact"; tEl.innerHTML = st.ok ? "" : msg;
}
document.addEventListener("change", async e => { if (e.target.id !== "lagSel" || !S.isAdmin) return; try { await guard(setDoc(doc(db, "settings", "main"), { salesLag: +e.target.value }, { merge: true })); toast("Upload lag set to " + e.target.value + " days."); } catch (err) {} });
document.addEventListener("click", e => { if (e.target.closest("[data-goupload]")) { S.tab = "sales"; S.sMonth = expectedDay().slice(0, 7); syncSales(); render(); setTimeout(() => $("#sFile").click(), 50); } });

/* Month-to-date = the latest "1st of month to X" upload plus any single days after it; otherwise all single-day uploads. */
function monthAgg(src, month) {
  const sm = month || S.sMonth, docs = src || [...S.sales.entries()].map(([id, d]) => ({ id, ...d }));
  const mtd = docs.filter(d => d.from === sm + "-01").sort((a, b) => b.to.localeCompare(a.to))[0];
  const use = new Map(); if (mtd) use.set(mtd.id, mtd);
  docs.filter(d => d.from === d.to && (!mtd || d.from > mtd.to)).forEach(d => use.set(d.id, d));
  const lines = new Map(), products = new Map(); let to = null, last = null;
  for (const d of use.values()) {
    if (!to || d.to > to) to = d.to;
    if (!last || (d.uploadedAt || "") > (last.uploadedAt || "")) last = d;
    for (const [k, v] of Object.entries(d.lines || {})) { const a = lines.get(k) || { rev: 0, units: 0, ad: 0, profit: 0 }; a.rev += v.rev || 0; a.units += v.units || 0; a.ad += v.ad || 0; a.profit += v.profit || 0; lines.set(k, a); }
    for (const p of d.products || []) { const k = p.ch + "|" + p.parent + "|" + p.sku; const a = products.get(k) || { ...p, rev: 0, units: 0, ad: 0, profit: 0 }; a.rev += p.rev || 0; a.units += p.units || 0; a.ad += p.ad || 0; a.profit += p.profit || 0; products.set(k, a); }
  }
  const covered = mtd ? +mtd.to.slice(8) + [...use.values()].filter(d => d !== mtd).length : use.size;
  return { lines, products, to, last, uploads: use.size, covered };
}
function visibleOwners(me = S.me, adminView = S.isAdmin) {
  const t = P(me).type;
  if (adminView || t === "head" || t === "ppc" || t === "ppcexec") return null; // all
  if (t === "pm") return new Set([me]);
  const out = new Set(); for (const it of salesScopeItems(me)) out.add(it.pm);
  if (!out.size) { let x = me, i = 0; while (x && i < 4) { if (P(x).type === "pm") { out.add(x); break; } x = P(x).manager; i++; } }
  return out;
}
/* Sales executives and team leads see only the channels and product lines they handle (their own + their team's). */
function salesScopeItems(me = S.me, withTeam = true) {
  const ks = withTeam ? [me, ...descendantsOf(me)] : [me], out = [];
  for (const k of ks) for (const it of (P(k).scope || [])) out.push(it);
  return out;
}
function salesFilter(me = S.me, adminView = S.isAdmin, withTeam = true) {
  const t = P(me).type;
  if (adminView || t === "head" || t === "ppc" || t === "ppcexec") return null;
  if (t === "pm") return (c) => ownerOf(c) === me;
  const items = salesScopeItems(me, withTeam);
  if (!items.length) { const vis = visibleOwners(me, false); return c => vis.has(ownerOf(c)); }
  return (c, ch) => items.some(it => (!ch || it.ch === ch) && ownerOf(c) === it.pm && (it.lines === "all" || (Array.isArray(it.lines) && it.lines.includes(c))));
}
function allCategories(agg) {
  const s = new Set([...Object.keys(DEFAULT_OWNERS), ...Object.keys(S.owners)]);
  for (const k of agg.lines.keys()) s.add(k.split("|")[0]);
  for (const k of Object.keys(S.targets)) s.add(k.split("|")[0]);
  return [...s].filter(Boolean).sort();
}
function statusFor(sales, target, expected) {
  if (!target) return ["nt", "No target", "none"];
  const r = expected ? sales / expected : 0;
  return r >= 1 ? ["ok", "On track", "good"] : r >= 0.9 ? ["slip", "Slightly behind", "warn"] : ["behind", "Behind", "bad"];
}
function renderSales() {
  const m = S.sMonth, agg = monthAgg(), vis = visibleOwners(), allCh = !S.sChannels.size;
  $("#sUploadBtn").hidden = !canUploadSales();
  const len = monthLen(m), cur = todayISO().slice(0, 7);
  // Progress is measured up to the day the team should have uploaded by now (today minus the upload lag).
  const ed = expectedDay(), daysDone = ed.slice(0, 7) > m ? len : ed.slice(0, 7) < m ? 0 : +ed.slice(8), paceFrac = daysDone / len;
  $("#sNote").innerHTML = agg.uploads
    ? `Data up to <b>${fmtDate(agg.to)}</b> · ${agg.uploads} upload${agg.uploads > 1 ? "s" : ""} this month${agg.last && agg.last.uploadedBy ? " · last by " + esc(P(agg.last.uploadedBy).name) : ""} · progress is compared with ${daysDone} of ${len} days`
    + (agg.covered < daysDone ? ` <span class="chip flag">⚑ Only ${agg.covered} of ${daysDone} days uploaded. Upload a 1st–${daysDone}${["th","st","nd","rd"][(daysDone % 10 > 3 || [11,12,13].includes(daysDone)) ? 0 : daysDone % 10]} ${monthName(m).split(" ")[0]} export for the full picture.</span>` : "")
    : `No sales uploaded for ${monthName(m)} yet.${canUploadSales() ? " In Whatsales, export <b>Product Performance</b> for one day, or from the 1st of the month to yesterday, and upload it here." : ""}`;
  const sf = salesFilter(), okCell = (c, ch) => !sf || sf(c, ch);
  const cats = allCategories(agg).filter(c => !sf || sf(c));
  const lineFor = (c, ch) => agg.lines.get(c + "|" + ch) || { rev: 0, units: 0, ad: 0, profit: 0 };
  const chans = allCh ? CHANNELS.map(x => x[0]) : CHANNELS.map(x => x[0]).filter(c => S.sChannels.has(c));
  $("#sChannels").innerHTML = `<button type="button" data-ch="all" aria-pressed="${allCh}">All</button>` + CHANNELS.map(([v, l]) => `<button type="button" data-ch="${v}" aria-pressed="${S.sChannels.has(v)}">${esc(l)}</button>`).join("");
  // group categories by owner
  const groups = new Map();
  const weight = c => chans.reduce((a, ch) => a + (+S.targets[c + "|" + ch] || 0) + lineFor(c, ch).rev, 0);
  for (const c of [...cats].sort((a, b) => weight(b) - weight(a))) { const o = ownerOf(c) || "none"; if (!groups.has(o)) groups.set(o, []); groups.get(o).push(c); }
  const order = [...groups.keys()].sort((a, b) => a === S.me ? -1 : b === S.me ? 1 : a === "none" ? 1 : b === "none" ? -1 : (P(a).order ?? 99) - (P(b).order ?? 99));
  const tot = { t: 0, rev: 0, units: 0, ad: 0, profit: 0 };
  const cell = (t, r) => {
    const exp = t * paceFrac, [cls, label, col] = statusFor(r.rev, t, exp), a = pct(r.rev, t);
    const bar = t ? `<div class="ach"><div class="track"><div class="fill ${col}" style="width:${Math.min(100, a)}%"></div><div class="pace" style="left:${Math.min(100, paceFrac * 100)}%" title="Where you should be by now"></div></div><b>${a}%</b></div>` : `<span class="hint">–</span>`;
    return `<td class="num">${t ? money(t) : "–"}</td><td class="num">${money(r.rev)}</td><td>${bar}</td><td class="num">${r.units || 0}</td>
      <td class="num ${r.profit < 0 ? "neg" : ""}">${r.rev ? pct(r.profit, r.rev) + "%" : "–"}</td><td class="num">${r.rev ? pct(Math.abs(r.ad), r.rev) + "%" : "–"}</td><td><span class="chip ${cls}">${label}</span></td>`;
  };
  let html = "";
  for (const o of order) {
    const g = { t: 0, rev: 0, units: 0, ad: 0, profit: 0 }; let body = ""; let shown = 0;
    for (const c of groups.get(o)) {
      const rows = chans.filter(ch => okCell(c, ch)).map(ch => ({ ch, t: +S.targets[c + "|" + ch] || 0, r: lineFor(c, ch) })).filter(x => x.t || x.r.rev);
      if (!rows.length) continue;
      const sum = rows.reduce((a, x) => ({ t: a.t + x.t, rev: a.rev + x.r.rev, units: a.units + x.r.units, ad: a.ad + x.r.ad, profit: a.profit + x.r.profit }), { t: 0, rev: 0, units: 0, ad: 0, profit: 0 });
      Object.keys(g).forEach(k => g[k] += sum[k]); shown++;
      body += `<tr class="lineRow"><td>${esc(c)}</td>${cell(sum.t, sum)}</tr>`;
      if (rows.length > 1 || chans.length > 1) body += rows.map(x => `<tr class="chanRow"><td>${esc(chLabel(x.ch))}</td>${cell(x.t, x.r)}</tr>`).join("");
    }
    if (!body) continue;
    Object.keys(tot).forEach(k => tot[k] += g[k]);
    const name = o === "none" ? "Unassigned product lines" : o === S.me ? "My product lines" : P(o).name;
    html += `<tr class="groupHead ${o === S.me ? "mine" : ""}"><td colspan="8"><div class="gh">${o === "none" ? "" : avatar(P(o).name)}<div class="ghWho"><div class="ghName">${esc(name)}</div><div class="ghSub">${shown} product line${shown > 1 ? "s" : ""}</div></div></div></td></tr>` + body
      + `<tr class="ownerTotal"><td>Total</td>${cell(g.t, g)}</tr>`;
  }
  $("#sBody").innerHTML = html || `<tr><td colspan="8"><div class="empty-state"><b>Nothing to show for ${monthName(m)}</b>${S.isAdmin ? "Upload a Whatsales export and set targets below." : "Sales appear here once they're uploaded."}</div></td></tr>`;
  const exp = tot.t * paceFrac, [cls, label] = statusFor(tot.rev, tot.t, exp);
  $("#sKpis").innerHTML = `<div class="kpi"><b>${money(tot.t)}</b><span>Target</span></div><div class="kpi"><b>${money(tot.rev)}</b><span>Sales so far</span></div>
    <div class="kpi ${cls === "ok" ? "good" : cls === "behind" ? "bad" : cls === "slip" ? "warn" : ""}"><b>${tot.t ? pct(tot.rev, tot.t) + "%" : "–"}</b><span>Of target · ${esc(label)}</span></div>
    <div class="kpi"><b>${tot.t ? Math.round(paceFrac * 100) + "%" : "–"}</b><span>Expected by now</span></div>
    <div class="kpi ${tot.profit < 0 ? "bad" : ""}"><b>${tot.rev ? pct(tot.profit, tot.rev) + "%" : "–"}</b><span>Margin after VAT</span></div>
    <div class="kpi"><b>${tot.rev ? pct(Math.abs(tot.ad), tot.rev) + "%" : "–"}</b><span>TACoS</span></div>`;
  const top = [...agg.products.values()].filter(p => okCell(p.cat, p.ch) && chans.includes(p.ch)).sort((a, b) => b.rev - a.rev).slice(0, 20);
  $("#sTop").innerHTML = top.length ? top.map(p => `<tr><td><div class="ttl">${esc(p.title || p.sku)}</div><span class="cat">${esc(p.sku || "")}</span> <span class="cat">${esc(p.parent || "")}</span></td><td>${esc(brandOf(p.title))}</td><td>${esc(chLabel(p.ch))}</td><td>${esc(p.cat)}</td>
    <td class="num">${money(p.rev)}</td><td class="num">${p.units}</td><td class="num ${p.profit < 0 ? "neg" : ""}">${p.rev ? pct(p.profit, p.rev) + "%" : "–"}</td><td class="num">${p.rev ? pct(Math.abs(p.ad), p.rev) + "%" : "–"}</td></tr>`).join("") : `<tr><td colspan="8" class="hint">No products yet.</td></tr>`;
  // admin editors
  const admin = S.isAdmin && !S.preview, tEdit = canEditTargets();
  $("#sTargetsCard").hidden = !tEdit; $("#sOwnersCard").hidden = !admin; $("#sCopyPrev").hidden = !tEdit;
  if (tEdit) {
    $("#sTargetsMonth").textContent = monthName(m);
    const all = allCategories(agg).filter(canEditLine);
    $("#sTHead").innerHTML = `<tr><th>Product line</th>${CHANNELS.map(([, l]) => `<th class="num">${esc(l)}</th>`).join("")}<th class="num">Total</th></tr>`;
    $("#sTBody").innerHTML = (all.length ? "" : `<tr><td colspan="10" class="hint">No product lines are assigned to you yet. Ask Fakhar to set the owners.</td></tr>`) + all.map(c => `<tr><td>${esc(c)}</td>${CHANNELS.map(([ch]) => `<td><input type="number" min="0" step="100" data-tk="${esc(c + "|" + ch)}" value="${S.targets[c + "|" + ch] ?? ""}" placeholder="–"></td>`).join("")}<td class="num">${money(CHANNELS.reduce((a, [ch]) => a + (+S.targets[c + "|" + ch] || 0), 0))}</td></tr>`).join("");
  }
  if (admin) {
    const all = allCategories(agg);
    const pms = sortedKeys([...S.people.keys()].filter(k => ["pm", "head"].includes(P(k).type) && P(k).active !== false));
    $("#sOwners").innerHTML = all.map(c => `<label>${esc(c)}<select data-own="${esc(c)}"><option value="none">Unassigned</option>${pms.map(k => `<option value="${k}" ${ownerOf(c) === k ? "selected" : ""}>${esc(P(k).name)}</option>`).join("")}</select></label>`).join("");
  }
}
async function loadXLSX() {
  if (window.XLSX) return window.XLSX;
  await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = res; s.onerror = () => rej(new Error("Couldn't load the Excel reader. Check your internet connection.")); document.head.appendChild(s); });
  return window.XLSX;
}
const num = v => typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[£,%\s]/g, "")) || 0;
function parseWhatsalesDate(s) { const d = new Date(String(s).trim()); return isNaN(d) ? null : iso(d); }
async function uploadSales(file) {
  if (!canUploadSales()) return;
  const XLSX = await loadXLSX();
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" }); const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const hi = rows.findIndex(r => r && r.includes("Platform") && r.includes("Total Revenue"));
  if (hi < 0) throw new Error("This doesn't look like a Whatsales Product Performance export (no Platform / Total Revenue columns).");
  let from = null, to = null;
  for (const r of rows.slice(0, hi)) { const t = String((r || [])[0] || ""); const mm = t.match(/Report Date Range:\s*(.+?)\s+to\s+(.+)$/i); if (mm) { from = parseWhatsalesDate(mm[1]); to = parseWhatsalesDate(mm[2]); } }
  if (!from || !to) throw new Error("Couldn't find the report date range at the top of the file.");
  if (from.slice(0, 7) !== to.slice(0, 7)) throw new Error("The file covers more than one month. Export one day, or the 1st of the month to a single day.");
  if (from !== to && !from.endsWith("-01")) throw new Error("Export either a single day, or from the 1st of the month. This file covers " + fmtDate(from) + " to " + fmtDate(to) + ".");
  const h = rows[hi], col = n => h.indexOf(n);
  const ci = { ch: col("Platform"), sku: col("Linnworks SKU"), parent: col("Parent"), cat: col("Category"), title: col("Title"), rev: col("Total Revenue"), units: col("Total Units Sold"), ad: col("Ad Spend"), profit: col("Est Profit After VAT") };
  if (ci.profit < 0) ci.profit = col("Est Profit");
  const lines = {}, products = [];
  for (const r of rows.slice(hi + 1)) {
    if (!r || !r[ci.ch]) continue;
    const ch = String(r[ci.ch]).trim().toLowerCase().replace(/[^a-z]/g, ""), cat = String(r[ci.cat] || "Uncategorised").trim();
    const p = { ch, cat, sku: String(r[ci.sku] || ""), parent: String(r[ci.parent] || ""), title: String(r[ci.title] || "").slice(0, 90), rev: num(r[ci.rev]), units: num(r[ci.units]), ad: num(r[ci.ad]), profit: num(r[ci.profit]) };
    const k = cat + "|" + ch, a = lines[k] || { rev: 0, units: 0, ad: 0, profit: 0 };
    a.rev += p.rev; a.units += p.units; a.ad += p.ad; a.profit += p.profit; lines[k] = a;
    if (p.rev || p.units) products.push(p);
  }
  Object.values(lines).forEach(a => { a.rev = Math.round(a.rev * 100) / 100; a.ad = Math.round(a.ad * 100) / 100; a.profit = Math.round(a.profit * 100) / 100; });
  await guard(setDoc(doc(db, "sales", from + "_" + to), { from, to, month: from.slice(0, 7), lines, products, file: file.name.slice(0, 120), uploadedBy: S.me, uploadedAt: now() }));
  const total = Object.values(lines).reduce((a, x) => a + x.rev, 0);
  metricSales.clear(); if (S.aCache) S.aCache.clear();
  if (S.sMonth !== from.slice(0, 7)) { S.sMonth = from.slice(0, 7); syncSales(); }
  toast(`Uploaded ${fmtDate(from)}${from !== to ? " to " + fmtDate(to) : ""}: ${money(total)} across ${products.length} products.`);
}
$("#sFile").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { await uploadSales(f); } catch (err) { if (err.message !== "preview") toast(err.message); } });
$("#sMonth").addEventListener("change", e => { if (e.target.value) { S.sMonth = e.target.value; syncSales(); render(); } });
$("#sChannels").addEventListener("click", e => {
  const b = e.target.closest("[data-ch]"); if (!b) return; const c = b.dataset.ch;
  if (c === "all") S.sChannels.clear(); else { S.sChannels.has(c) ? S.sChannels.delete(c) : S.sChannels.add(c); if (S.sChannels.size === CHANNELS.length) S.sChannels.clear(); }
  LS.sChannels = [...S.sChannels]; saveLS(); render();
});
$("#sTBody").addEventListener("change", async e => {
  const k = e.target.dataset.tk; if (!k || !canEditTargets() || !canEditLine(k.split("|")[0])) return; const v = e.target.value === "" ? null : Math.max(0, Math.round(+e.target.value));
  try { await saveTargets(S.sMonth, { [k]: v }); } catch (err) {}
});
$("#sCopyPrev").addEventListener("click", async () => {
  const prev = S.prevTargets || {}; if (!Object.keys(prev).length) { toast("No targets saved for " + monthName(prevMonth(S.sMonth)) + "."); return; }
  try { const n = await saveTargets(S.sMonth, prev); toast(n ? "Copied " + n + " targets from " + monthName(prevMonth(S.sMonth)) + ". Adjust any that change." : "None of last month's targets are for your product lines."); } catch (err) {}
});

/* ---------- targets template: download pre-filled, fill in Excel, upload ---------- */
const CH_ALIASES = { amazon: "amazon", amazonuk: "amazon", ebay: "ebay", tiktok: "tiktok", tiktokshop: "tiktok", temu: "temu", bq: "bnq", bnq: "bnq", bandq: "bnq", shopify: "shopify", wayfair: "wayfair", avasam: "avasam" };
const chFrom = v => CH_ALIASES[String(v || "").toLowerCase().replace(/[^a-z]/g, "")] || null;
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
function monthFrom(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" && v > 30000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1); }
  const t = String(v).trim().toLowerCase();
  let m = t.match(/^(\d{4})[-\/.](\d{1,2})/); if (m) return m[1] + "-" + pad(+m[2]);
  m = t.match(/^(\d{1,2})[-\/.](\d{4})$/); if (m) return m[2] + "-" + pad(+m[1]);
  m = t.match(/([a-z]{3})[a-z]*[\s\-']*(\d{2,4})/); if (m && MONTHS.includes(m[1])) return (m[2].length === 2 ? "20" + m[2] : m[2]) + "-" + pad(MONTHS.indexOf(m[1]) + 1);
  return null;
}
$("#sTplBtn").addEventListener("click", async () => {
  try {
    const XLSX = await loadXLSX(), m = S.sMonth, agg = monthAgg();
    const lines = allCategories(agg).filter(canEditLine).sort((a, b) => (P(ownerOf(a)).order ?? 99) - (P(ownerOf(b)).order ?? 99) || a.localeCompare(b));
    const aoa = [["Sales targets"], ["Month", m], ["Fill in column D only: the monthly sales target in £ for each product line and channel. Leave it blank if there's no target. Don't change the other columns."], [],
      ["Product manager", "Product line", "Channel", "Monthly target (£)"]];
    for (const c of lines) for (const [ch, l] of CHANNELS) aoa.push([ownerOf(c) ? P(ownerOf(c)).name : "Unassigned", c, l, S.targets[c + "|" + ch] ?? ""]);
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 22 }, { wch: 28 }, { wch: 12 }, { wch: 20 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Targets");
    XLSX.writeFile(wb, `Targets-${m}${S.isAdmin ? "" : "-" + P(S.me).name.split(" ")[0]}.xlsx`);
  } catch (e) { toast(e.message); }
});
$("#sTFile").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { await uploadTargets(f); } catch (err) { if (err.message !== "preview") toast(err.message); } });
async function uploadTargets(file) {
  if (!canEditTargets()) return;
  const XLSX = await loadXLSX();
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" }); const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const low = r => (r || []).map(x => String(x ?? "").trim().toLowerCase());
  const hi = rows.findIndex(r => { const l = low(r); return l.some(x => x.startsWith("product line")) && l.some(x => x.startsWith("channel")) && l.some(x => x.includes("target")); });
  if (hi < 0) throw new Error("This isn't the targets template. Use “Download template” and fill in that file.");
  const h = low(rows[hi]), ci = { line: h.findIndex(x => x.startsWith("product line")), ch: h.findIndex(x => x.startsWith("channel")), t: h.findIndex(x => x.includes("target")), month: h.findIndex(x => x === "month") };
  let fileMonth = null;
  for (const r of rows.slice(0, hi)) { const l = low(r), i = l.indexOf("month"); if (i >= 0) { fileMonth = monthFrom((r.slice(i + 1).find(x => x != null && String(x).trim() !== ""))); if (fileMonth) break; } }
  const known = new Map(allCategories(monthAgg()).map(c => [c.toLowerCase(), c]));
  const byMonth = new Map(), skipped = new Set(), badCh = new Set(); let blanks = 0;
  for (const r of rows.slice(hi + 1)) {
    if (!r || r[ci.line] == null || String(r[ci.line]).trim() === "") continue;
    const raw = String(r[ci.line]).trim(), c = known.get(raw.toLowerCase()) || raw, ch = chFrom(r[ci.ch]);
    if (!ch) { badCh.add(String(r[ci.ch] ?? "(blank)")); continue; }
    const tv = r[ci.t]; if (tv == null || String(tv).trim() === "") { blanks++; continue; }
    const v = Math.max(0, Math.round(num(tv)));
    if (!canEditLine(c)) { skipped.add(c); continue; }
    const m = (ci.month >= 0 && monthFrom(r[ci.month])) || fileMonth || S.sMonth;
    if (!byMonth.has(m)) byMonth.set(m, {}); byMonth.get(m)[c + "|" + ch] = v;
  }
  if (!byMonth.size) throw new Error("No targets found in the file. Fill in the “Monthly target (£)” column and upload again." + (skipped.size ? " (Skipped lines you don't own: " + [...skipped].join(", ") + ")" : ""));
  let n = 0; for (const [m, cells] of byMonth) n += await saveTargets(m, cells);
  const months = [...byMonth.keys()].sort();
  metricSales.clear(); if (S.aCache) S.aCache.clear();
  if (!months.includes(S.sMonth)) { S.sMonth = months[0]; syncSales(); }
  toast(`Saved ${n} target${n > 1 ? "s" : ""} for ${months.map(monthName).join(", ")}.` + (skipped.size ? ` Skipped ${skipped.size} product line${skipped.size > 1 ? "s" : ""} you don't own: ${[...skipped].slice(0, 4).join(", ")}${skipped.size > 4 ? "…" : ""}.` : "") + (badCh.size ? ` Unknown channel: ${[...badCh].slice(0, 3).join(", ")}.` : ""));
}
$("#sOwners").addEventListener("change", async e => {
  const c = e.target.dataset.own; if (!c || !S.isAdmin) return;
  try { await guard(setDoc(doc(db, "catalog", "owners"), { map: { [c]: e.target.value }, updatedAt: now() }, { merge: true })); toast(c + " → " + (e.target.value === "none" ? "Unassigned" : P(e.target.value).name)); } catch (err) {}
});

/* ---------------- preview as another person (admin only) ---------------- */
function resetDataSubs() {
  [S.taskSubs, S.rSubs, S.mSubs, S.openSubs, S.sumSubs, S.rankTSubs, S.rankDSubs].forEach(m => { m.forEach(s => s.unsub()); m.clear(); });
  S.tasks.clear(); S.reviews.clear(); S.metrics.clear(); S.openTasks.clear(); S.summaries.clear(); S.rankT.clear(); S.ranks.clear(); bsrChecked.clear();
}
function setPreview(k) {
  const real = S.realMe || S.me;
  S.realMe = real; S.me = k; S.preview = k !== real;
  if (!S.preview) S.realMe = null;
  S.isAdmin = !!P(S.me).admin; $("#teamTab").hidden = !S.isAdmin; if (S.tab === "team" && !S.isAdmin) S.tab = "tasks";
  S.member = "all"; S.mMember = S.me; S.qMember = null; S.aMember = null;
  document.body.classList.toggle("previewing", S.preview);
  const bar = $("#previewBar"); bar.hidden = !S.preview;
  if (S.preview) { const p = P(k); bar.innerHTML = `<span>Previewing as ${esc(p.name)} (${esc(p.role || LEVELS[p.type]?.label || "")}). This is exactly what they see. Read-only.</span><button class="btn sm" id="exitPreview">Exit preview</button>`; }
  resetDataSubs(); fillSelects(); syncSubs(); render();
}
$("#viewAs").addEventListener("change", e => setPreview(e.target.value));
$("#previewBar").addEventListener("click", e => { if (e.target.closest("#exitPreview")) setPreview(S.realMe || S.me); });

/* ---------------- shared controls ---------------- */
function fillSelects() {
  const vis = taskKeys();
  const filt = [`<option value="all">${S.isAdmin ? "Everyone" : reportsOf(S.me).length ? "Me and my team" : "My tasks"}</option>`];
  if (!S.isAdmin && reportsOf(S.me).length) filt.push(`<option value="team">My team only</option>`);
  if (S.isAdmin) Object.entries(LEVELS).filter(([k]) => k !== "head").forEach(([k, l]) => filt.push(`<option value="lvl:${k}">${esc(l.plural)}</option>`));
  vis.forEach(k => filt.push(`<option value="${k}">${esc(P(k).name)}</option>`));
  const keep = S.member; $("#memberFilter").innerHTML = filt.join(""); $("#memberFilter").value = keep; if ($("#memberFilter").value !== keep) { S.member = "all"; $("#memberFilter").value = "all"; }
  const addable = S.isAdmin ? vis.filter(k => k !== S.me) : sortedKeys([...descendantsOf(S.me)]);
  addable.push(S.me);
  $("#aMember").innerHTML = addable.map(k => `<option value="${k}">${esc(P(k).name)}${k === S.me ? " (myself)" : ""}</option>`).join("");
  $("#addTitle").textContent = addable.length > 1 ? "Assign a task" : "Add a task for myself"; $("#aSubmit").textContent = addable.length > 1 ? "Assign task" : "Add task";
  const realK = S.realMe || S.me, realAdmin = !!P(realK).admin;
  $("#viewAsWrap").hidden = !realAdmin;
  if (realAdmin) $("#viewAs").innerHTML = `<option value="${realK}">Myself (admin)</option>` + sortedKeys([...S.people.keys()].filter(k => k !== realK && P(k).active !== false)).map(k => `<option value="${k}" ${k === S.me ? "selected" : ""}>${esc(P(k).name)} · ${esc(P(k).role || LEVELS[P(k).type]?.label || "")}</option>`).join("");
  $("#mMember").innerHTML = visibleKeys().map(k => `<option value="${k}">${esc(P(k).name)}</option>`).join(""); $("#mMember").value = S.mMember;
  $("#aCat").innerHTML = CATS.map(c => `<option>${c}</option>`).join(""); $("#rCat").innerHTML = $("#aCat").innerHTML;
  $("#rWeekday").innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<option value="${d}">${DAYS_LONG[d]}</option>`).join("");
  if (!$("#rStart").value) $("#rStart").value = todayISO(); if (!$("#aDate").value) $("#aDate").value = todayISO();
  const p = P(S.me); $("#whoName").innerHTML = `${avatar(p.name)}<div class="txt" style="min-width:0"><div class="nm">${esc(p.name)}</div><div class="rl">${esc(S.isAdmin ? "Admin" : (p.role || LEVELS[p.type]?.label || ""))}</div></div>`;
  syncRForm();
}
document.querySelector("#tabs").addEventListener("click", e => { const b = e.target.closest(".tab"); if (!b) return; S.tab = b.dataset.tab; syncSubs(); render(); });
function setDate(d) { S.date = d; $("#aDate").value = d; syncSubs(); render(); }
$("#dateIn").addEventListener("change", e => { if (e.target.value) setDate(e.target.value); });
$("#prevDay").onclick = () => shift(-1); $("#nextDay").onclick = () => shift(1); $("#todayBtn").onclick = () => setDate(todayISO());
function shift(dir) { const d = parse(S.date); if (S.range === "day") d.setDate(d.getDate() + dir); else if (S.range === "week") d.setDate(d.getDate() + 7 * dir); else { d.setDate(1); d.setMonth(d.getMonth() + dir); } setDate(iso(d)); }
$("#rangeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; S.range = b.dataset.range; LS.range = S.range; saveLS(); syncSubs(); render(); });
$("#memberFilter").addEventListener("change", e => { S.member = e.target.value; render(); });
$("#statusFilter").addEventListener("change", e => { S.status = e.target.value; render(); });

/* Don't redraw a table while someone is typing in it. */
let pending = false;
const editing = () => { const a = document.activeElement; return a && a.matches && a.matches("textarea,input[type=text],input[type=number]") && a.closest(".live,#taskBody,#mBody,#rBody,#pBody,#qDetail,#mReview,#aOut,#aKraBody,#rkDaily"); };
document.addEventListener("focusout", () => setTimeout(() => { if (pending && !editing()) { pending = false; render(); } }, 0));
function render() {
  if (!S.loaded.people) return;
  if (editing()) { pending = true; return; }
  document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  ["tasks", "recurring", "sales", "ranks", "metrics", "quarter", "appraisal", "team"].forEach(t => $("#v-" + t).hidden = S.tab !== t);
  $("#apprTab").hidden = !canAppraise(); if (S.tab === "appraisal" && !canAppraise()) S.tab = "tasks";
  $("#sMonth").value = S.sMonth;
  $("#dateIn").value = S.date; $("#mMonth").value = S.mMonth;
  document.querySelectorAll("#rangeSeg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.range === S.range));
  renderUploadStatus(); maybeGenerateBsr();
  if (S.tab === "metrics") renderRanks();
  renderRankDot(); if (S.tab === "ranks") renderRankTab();
  if (S.tab === "tasks") renderTasks(); else if (S.tab === "recurring") renderRecurring(); else if (S.tab === "sales") renderSales(); else if (S.tab === "metrics") renderMetrics(); else if (S.tab === "quarter") renderQuarter(); else if (S.tab === "appraisal") renderAppraisal(); else if (S.isAdmin) renderTeam();
  if (!S.preview) document.querySelectorAll("#addForm :is(input,select), #rForm :is(input,select), #mAdd").forEach(el => el.disabled = false);
  if (S.preview) document.querySelectorAll("#taskBody :is(input,textarea,button), #rBody :is(input,textarea,button), #mBody :is(input,button), #mReview :is(input,textarea), #qDetail :is(input,textarea), #addForm :is(input,select,button), #rForm :is(input,select,button), #workdays button, #mAdd").forEach(el => el.disabled = true);
}


/* =====================================================================================
   APPRAISALS — data-based KRA and competency ratings, laid out like the Zoho appraisal.
   KRAs per person live in kras/{member}; manager edits for a quarter in appraisal/{q}__{member}.
   ===================================================================================== */
const SOURCES = {
  sales:        { label: "Sales vs target (Whatsales)" },
  sales_plus:   { label: "Sales vs target + margin + TACoS" },
  tacos:        { label: "TACoS (Whatsales)" },
  margin:       { label: "Margin after VAT (Whatsales)" },
  margin_tacos: { label: "Margin and TACoS (Whatsales)" },
  ranking:      { label: "Listing ranking tasks + ranking metrics", cats: ["Listing ranking"] },
  account:      { label: "Catalog, account health and inventory tasks", cats: ["Catalog / listings", "Account health", "Inventory / FBA"] },
  ppc:          { label: "PPC tasks", cats: ["PPC / TACoS"] },
  reporting:    { label: "Reporting and meeting tasks", cats: ["Reporting / meetings"] },
  launch:       { label: "Launch, new channel and research tasks", cats: ["Launch / new channel", "Product research"] },
  deals:        { label: "Deals and events tasks", cats: ["Deals / events"] },
  margin_tasks: { label: "Margin and pricing tasks", cats: ["Margin / pricing"] },
  all_tasks:    { label: "All tasks (on time, quality, ratings)", cats: null },
  manual:       { label: "Manual (manager rates)" }
};
const GOAL_MODES = { monthly: "One goal per month", monthly_q: "One per month + quarter total", single: "One goal for the quarter", none: "No goals (rate the KRA)", custom: "Fixed goals (list below)" };
const COMPETENCIES = [
  { name: "Team Work, Attitude & Relationship Management", w: 20, key: "team", desc: "Teamwork: works for common team objectives, respects and helps others. Attitude: positive towards team members and stakeholders. Relationship management: easy to interact with; builds relationships inside and outside the unit." },
  { name: "Equity, Respect, and Emotional Maturity", w: 20, key: "equity", desc: "Exhibits impartiality in delivering the job. Balanced and mature in outlook and remains cool under pressure in difficult situations." },
  { name: "Initiative, Drive and ownership", w: 20, key: "initiative", desc: "Proactive self-starter. Brings new ideas, takes initiative, takes charge of own assignments to achieve targets, reliable, follows deadlines." },
  { name: "Communication Skills", w: 20, key: "comm", desc: "Good verbal and written communication. Writes emails and reports quickly and simply, focuses on key points, avoids small mistakes, presents well." },
  { name: "Attendance", w: 20, key: "attendance", desc: "Maintain attendance record." }
];
const PM_DESC = {
  sales: "Monitor and ensure that product sales meet or exceed the defined targets, driving revenue growth through strategic optimizations.",
  rank: "Optimize product listings to improve visibility and organic rankings, ensuring listings perform well in search results.",
  acct: "Regularly audit and update listings, manage inventory, handle customer queries, work on new product launches, and ensure account health metrics are maintained.",
  margin: "Focus on maintaining profitability by ensuring good sourcing, improving conversion rates, and coordinating with the PPC team to check the total advertising cost of sales (TACoS).",
  report: "Provide detailed reports on sales performance, ranking improvements, ad spend and key metrics. Weekly meetings with the head, monthly management updates and quarter closing meetings."
};
const kra = (id, name, w, source, goal, extra = {}) => ({ id, name, w, source, goal: goal || name, mode: "monthly", desc: "", ...extra });
/* Taken from the Q3 2026 Zoho appraisals. Edit or replace in the tracker at any time. */
const DEFAULT_KRAS = {
  sana: [kra("k1", "Sales/Revenue Target", 40, "sales", "Sales/Revenue Target", { desc: PM_DESC.sales }), kra("k2", "Listing Rankings", 25, "ranking", "Listing Rankings", { desc: PM_DESC.rank }),
    kra("k3", "Account Maintenance/ Store Handling", 20, "account", "Account Maintenance", { desc: PM_DESC.acct }),
    kra("k5", "Margin and TACoS", 10, "margin_tacos", "Margin and TACoS", { desc: PM_DESC.margin }), kra("k6", "Meetings & Reporting", 5, "reporting", "Meetings & Reporting", { desc: PM_DESC.report })],
  ali: [kra("k1", "Sales/Revenue Target", 40, "sales", "Sales/Revenue Target", { desc: PM_DESC.sales }), kra("k2", "Listing Rankings", 25, "ranking", "Listing Rankings", { desc: PM_DESC.rank }),
    kra("k3", "Account Maintenance/ Store Handling", 20, "account", "Account Maintenance", { desc: PM_DESC.acct }),
    kra("k4", "Margin and TACoS", 10, "margin_tacos", "Margin and TACoS", { desc: PM_DESC.margin }), kra("k5", "Meetings & Reporting", 5, "reporting", "Meetings & Reporting", { desc: PM_DESC.report })],
  majid: [kra("k1", "Amazon Seller-Central & Catalog Management", 40, "account", "Catalog Management", { desc: "Catalog accuracy and optimisation, correct pricing, market analysis, listing issues and FBA concerns, hijacker removal, support tickets, flat files, weekly ranking and stock reports, listing errors no more than 2 a month, no wrong linking, monthly negative-review report." }),
    kra("k2", "Overall Sales Targets & Category-wise", 30, "sales_plus", "Overall & Category Wise Sales", { tacosMin: 15, tacosMax: 17, desc: "Achieve assigned sales and category targets, maintain profit margins (act if margins decline by 10%), and keep TACoS within 15%–17%, informing the Marketing Department if it goes above." }),
    kra("k3", "Listing Rankings", 20, "ranking", "Listing Ranks", { desc: "Improve and maintain listing rankings across platforms by optimising titles, descriptions, images and keywords. Measured by how many listings kept or improved their ranking." }),
    kra("k4", "Reportings & Meetings", 10, "reporting", "Reporting and Meetings", { desc: "Daily and weekly sales performance reports, weekly ranking reviews and meetings, monthly and quarterly sales and target reports, all on time." })],
  waqas: [kra("k1", "TACOS", 80, "tacos", "Maintain TACOS between 10% - 15% on AMAZON and Ebay", { mode: "monthly_q", tacosMin: 10, tacosMax: 15, desc: "Maintain comprehensive TACOS." }),
    kra("k2", "PPC MANAGEMENT", 10, "ppc", "", { mode: "custom", goals: ["Optimize bids by keeping all matrics ( impressions, CTR, CVR, ACOS)", "Create Effective Campaigns with relevant key words to increase sale and to bring relevant traffic and manage existing campaigns"], desc: "Campaigns Management, Bid Optimization." }),
    kra("k3", "Reporting to Sir Fakhar", 10, "reporting", "", { mode: "none", desc: "" })]
};
const STARTER_EXEC = [kra("k1", "Sales/Revenue Target", 40, "sales", "Sales/Revenue Target", { desc: "Achieve the sales targets for my channels and product lines." }),
  kra("k2", "Listing Rankings", 20, "ranking", "Listing Rankings", { desc: "Track and improve organic rankings of my listings." }),
  kra("k3", "Account & Catalog Management", 20, "account", "Account & Catalog Management", { desc: "Listings, account health, stock and customer queries on my channels." }),
  kra("k4", "Daily task discipline", 10, "all_tasks", "Daily tasks", { desc: "Complete daily, weekly and monthly tasks on time with clear findings." }),
  kra("k5", "Reporting", 10, "reporting", "Reporting", { desc: "Daily and weekly reports to my manager, on time." })];
const APPR_DEFAULTS = { kraWeight: 70, compWeight: 30, tacosMin: 10, tacosMax: 15, marginMin: 10, bands: [[9, "Excellent"], [8, "Very Good"], [7, "Good"], [6, "Satisfactory"], [0, "Needs Improvement"]] };
const apprCfg = () => ({ ...APPR_DEFAULTS, ...(S.settings.appraisal || {}) });
const bandOf = sc => { if (sc == null) return "–"; for (const [min, l] of apprCfg().bands) if (sc >= min) return l; return "–"; };
const r1 = x => x == null || isNaN(x) ? null : Math.round(x * 10) / 10;
const clampR = x => r1(Math.max(3, Math.min(10, x)));
const moShort = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString("en-GB", { month: "long" });
const qRange = q => { const ms = qMonths(q); return [ms[0] + "-01", ms[2] + "-" + pad(monthLen(ms[2]))]; };
const fmtD = d => new Date(d + "T00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).replace(/ /g, "-");
const gbp = n => "£" + Math.round(n || 0).toLocaleString("en-GB");

/* ---------- state ---------- */
S.aQ = S.aQ || qOf(todayISO()); S.aMember = S.aMember || null; S.aKras = null; S.aDoc = null; S.aUnsubs = []; S.aCache = new Map();
const canAppraise = () => S.isAdmin || descendantsOf(S.me).size > 0;
const apprKeys = () => (S.isAdmin ? sortedKeys([...S.people.keys()]) : sortedKeys([...descendantsOf(S.me)])).filter(k => P(k).active !== false && P(k).type !== "head");
const krasOf = k => (S.aKras && S.aKras.member === k && Array.isArray(S.aKras.kras)) ? S.aKras.kras : null;
function watchAppraisal() {
  S.aUnsubs.forEach(u => u()); S.aUnsubs = []; S.aKras = null; S.aDoc = null;
  const k = S.aMember; if (!k) return;
  S.aUnsubs.push(onSnapshot(doc(db, "kras", k), snap => { S.aKras = snap.exists() ? snap.data() : { member: k, missing: true }; render(); }, e => { S.aKras = { member: k, missing: true }; banner("Couldn't load KRAs: " + e.message); }));
  S.aUnsubs.push(onSnapshot(doc(db, "appraisal", S.aQ + "__" + k), snap => { S.aDoc = snap.exists() ? snap.data() : {}; render(); }, () => { S.aDoc = {}; }));
}

/* ---------- data for one person and quarter (read once, cached) ---------- */
async function loadApprData(k, q, fresh) {
  const key = k + "|" + q; if (!fresh && S.aCache.has(key)) return S.aCache.get(key);
  const months = qMonths(q).filter(m => m <= todayISO().slice(0, 7));
  const out = { months, sum: {}, sales: {}, targets: {}, metrics: {}, mrev: {}, rankT: {}, ranks: {} };
  const shared = S.aCache.get("sales|" + q) || {};
  await Promise.all(months.map(async m => {
    const [sm, mt, mr] = await Promise.all([getDoc(doc(db, "summary", m + "__" + k)).catch(() => null), getDoc(doc(db, "metrics", mId(k, m))).catch(() => null), getDoc(doc(db, "reviews", "m_" + k + "_" + m)).catch(() => null)]);
    const [rt, rd] = await Promise.all([getDoc(doc(db, "rankTargets", rkId(m, k))).catch(() => null), getDoc(doc(db, "ranks", rkId(m, k))).catch(() => null)]);
    out.rankT[m] = rt && rt.exists() ? rt.data() : null; out.ranks[m] = rd && rd.exists() ? rd.data() : null;
    out.sum[m] = sm && sm.exists() ? sm.data() : null; out.metrics[m] = mt && mt.exists() ? mt.data().items || [] : []; out.mrev[m] = mr && mr.exists() ? mr.data() : {};
    if (!shared[m]) {
      const [sd, td] = await Promise.all([getDocs(query(collection(db, "sales"), where("month", "==", m))), getDocs(query(collection(db, "targets"), where("month", "==", m)))]);
      shared[m] = { agg: monthAgg(sd.docs.map(d => ({ id: d.id, ...d.data() })), m), targets: mergeTargets(td.docs, m) };
    }
    out.sales[m] = shared[m].agg; out.targets[m] = shared[m].targets;
  }));
  S.aCache.set("sales|" + q, shared); S.aCache.set(key, out); return out;
}

/* ---------- scoring ---------- */
function salesFor(k, d, months) {
  const sf = salesFilter(k, false, false), ok = (c, ch) => !sf || sf(c, ch);
  const res = { t: 0, rev: 0, ad: 0, profit: 0, ch: {}, line: {}, brand: {}, partial: [] };
  for (const m of months) {
    const agg = d.sales[m], tg = d.targets[m] || {}; if (!agg) continue;
    const len = monthLen(m), closed = m < todayISO().slice(0, 7), days = closed ? (agg.covered || 0) : (agg.to ? +agg.to.slice(8) : 0);
    const frac = len ? Math.min(1, days / len) : 0; if (agg.uploads && days < len) res.partial.push(moShort(m) + " (" + days + " of " + len + " days)");
    const keys = new Set([...agg.lines.keys(), ...Object.keys(tg)]);
    for (const key of keys) {
      const [c, ch] = key.split("|"); if (!ok(c, ch)) continue;
      const v = agg.lines.get(key) || { rev: 0, ad: 0, profit: 0 }, t = (+tg[key] || 0) * frac;
      for (const [bag, id] of [[res.ch, ch], [res.line, c + "|" + ch]]) { const a = bag[id] || (bag[id] = { t: 0, rev: 0, ad: 0, profit: 0 }); a.t += t; a.rev += v.rev || 0; a.ad += Math.abs(v.ad || 0); a.profit += v.profit || 0; }
      res.t += t; res.rev += v.rev || 0; res.ad += Math.abs(v.ad || 0); res.profit += v.profit || 0;
    }
    for (const p of agg.products.values()) { if (!ok(p.cat, p.ch)) continue; const b = brandOf(p.title) + " · " + chLabel(p.ch), a = res.brand[b] || (res.brand[b] = { rev: 0, ad: 0 }); a.rev += p.rev || 0; a.ad += Math.abs(p.ad || 0); }
  }
  return res;
}
const achPct = (a, t) => t ? a / t * 100 : null;
function scoreSales(x) { const a = achPct(x.rev, x.t); return a == null ? null : clampR(a / 10); }
function scoreTacos(x, K) { if (!x.rev) return null; const c = apprCfg(), mx = K.tacosMax ?? c.tacosMax, t = x.ad / x.rev * 100; return t <= mx ? 10 : clampR(10 - (t - mx) * 0.5); }
function scoreMargin(x, K) { if (!x.rev) return null; const c = apprCfg(), mn = K.marginMin ?? c.marginMin, m = x.profit / x.rev * 100; return m >= mn ? 10 : clampR(10 - (mn - m) * 0.7); }
function taskBucket(d, months, cats) {
  const b = { tasks: 0, ontime: 0, delayed: 0, overdue: 0, rated: 0, ratingSum: 0, proofMissing: 0, issues: 0 };
  for (const m of months) { const s = d.sum[m]; if (!s) continue;
    const parts = cats ? cats.map(c => (s.byCat || {})[c]).filter(Boolean) : [s];
    for (const p of parts) for (const f of Object.keys(b)) b[f] += +p[f] || 0; }
  return b;
}
function scoreTasks(b) {
  const due = b.ontime + b.delayed + b.overdue; if (!due) return null;
  const on = (b.ontime + 0.5 * b.delayed) / due * 10, mg = b.rated ? b.ratingSum / b.rated : null;
  return clampR((mg != null ? 0.6 * on + 0.4 * mg : on) - Math.min(1.5, 0.3 * b.issues) - Math.min(1, 0.1 * b.proofMissing));
}
function rankMetrics(d, months) {
  const out = [];
  for (const m of months) for (const i of d.metrics[m] || []) if (/rank/i.test(i.name || "")) { const t = parseFloat(String(i.target).replace(/[^\d.]/g, "")), a = parseFloat(String(i.actual).replace(/[^\d.]/g, "")); out.push({ m, name: i.name, t: i.target, a: i.actual, met: !isNaN(t) && !isNaN(a) ? a <= t : null }); }
  return out;
}
const pctS = v => v == null ? "–" : (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, "") + "%";
function salesEvidence(x) {
  const L = [`OVERALL: Target ${gbp(x.t)} · Sales ${gbp(x.rev)} · Achieved ${pctS(achPct(x.rev, x.t))}`];
  for (const [ch] of CHANNELS) { const c = x.ch[ch]; if (!c || (!c.t && !c.rev)) continue;
    L.push(`${chLabel(ch)}: Target ${gbp(c.t)} · Sales ${gbp(c.rev)} · Achieved ${pctS(achPct(c.rev, c.t))}`);
    Object.entries(x.line).filter(([k, v]) => k.endsWith("|" + ch) && (v.t || v.rev)).sort((a, b) => b[1].t - a[1].t || b[1].rev - a[1].rev)
      .forEach(([k, v]) => L.push(`   ${k.split("|")[0]}: Target ${gbp(v.t)} · Sales ${gbp(v.rev)} · Achieved ${pctS(achPct(v.rev, v.t))}`)); }
  if (x.partial.length) L.push(`Note: sales uploaded for part of ${x.partial.join(", ")}; targets were pro-rated to those days.`);
  return L;
}
function tacosEvidence(x, K) {
  const c = apprCfg(), L = [`Overall: Sales ${gbp(x.rev)} · Ad spend ${gbp(x.ad)} · TACoS ${pctS(x.rev ? x.ad / x.rev * 100 : null)} (range ${K.tacosMin ?? c.tacosMin}%–${K.tacosMax ?? c.tacosMax}%)`];
  for (const [ch] of CHANNELS) { const v = x.ch[ch]; if (v && v.rev) L.push(`${chLabel(ch)}: Sales ${gbp(v.rev)} · TACoS ${pctS(v.ad / v.rev * 100)}`); }
  const br = Object.entries(x.brand).filter(([, v]) => v.rev > 0).sort((a, b) => b[1].rev - a[1].rev).slice(0, 8);
  if (br.length) { L.push("By brand (from product titles):"); br.forEach(([b, v]) => L.push(`   ${b}: Sales ${gbp(v.rev)} · TACoS ${pctS(v.ad / v.rev * 100)}`)); }
  return L;
}
function marginEvidence(x) {
  const L = [`Overall margin after VAT: ${pctS(x.rev ? x.profit / x.rev * 100 : null)} on sales of ${gbp(x.rev)}`];
  for (const [ch] of CHANNELS) { const v = x.ch[ch]; if (v && v.rev) L.push(`${chLabel(ch)}: Margin ${pctS(v.profit / v.rev * 100)} · TACoS ${pctS(v.ad / v.rev * 100)}`); }
  return L;
}
function taskEvidence(b, label) {
  const due = b.ontime + b.delayed + b.overdue; if (!b.tasks) return [`No ${label} tasks were recorded in the tracker for this period.`];
  const L = [`${label}: ${b.tasks} tasks · on time ${b.ontime} · late ${b.delayed} · missed ${b.overdue}${due ? " · on-time rate " + Math.round(b.ontime / due * 100) + "%" : ""}`];
  if (b.rated) L.push(`Manager rating on these tasks: ${(b.ratingSum / b.rated).toFixed(1)} / 10 across ${b.rated} rated tasks`);
  if (b.proofMissing) L.push(`${b.proofMissing} monitoring tasks completed without a finding`);
  if (b.issues) L.push(`${b.issues} tasks flagged with an issue when verified`);
  return L;
}
/* Short, advice-style comments (no numbers), like the reviewer comments in Zoho. */
function worstLines(x, n = 2) { return Object.entries(x.line).filter(([, v]) => v.t > 0).map(([k, v]) => [k.split("|")[0], v.rev / v.t]).sort((a, b) => a[1] - b[1]).filter(([, r]) => r < 0.9).slice(0, n).map(([c]) => c); }
function bestLine(x) { const b = Object.entries(x.line).filter(([, v]) => v.t > 0).sort((a, b) => b[1].rev / b[1].t - a[1].rev / a[1].t)[0]; return b ? b[0].split("|")[0] : null; }
function worstCh(x, metric) { const c = Object.entries(x.ch).filter(([, v]) => v.rev > 0).map(([k, v]) => [chLabel(k), metric(v)]).sort((a, b) => b[1] - a[1])[0]; return c ? c[0] : null; }
const andJoin = a => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || "";
function commentFor(src, sc, ctx) {
  if (sc == null) return "";
  const hi = sc >= 9, mid = sc >= 7.5;
  switch (src) {
    case "sales": case "sales_plus": {
      const w = worstLines(ctx.x), b = bestLine(ctx.x);
      let c = hi ? `Targets delivered${b ? ", led by " + b : ""}. Keep scaling the strongest lines and protect stock on top sellers.` : mid ? `Close to target. Focus on lifting ${andJoin(w) || "the weaker lines"} to close the gap.` : `Sales behind target, mainly ${andJoin(w) || "across the range"}. Agree a recovery plan with clear weekly actions.`;
      if (src === "sales_plus" && ctx.tacos != null && ctx.tacos < 9) c += " Bring TACoS back into range.";
      if (src === "sales_plus" && ctx.margin != null && ctx.margin < 9) c += " Protect margins on low-profit lines.";
      return c; }
    case "tacos": { const w = worstCh(ctx.x, v => v.ad / v.rev); return hi ? "Good TACoS control across channels. Keep pushing efficient growth." : mid ? `TACoS slightly above range${w ? " on " + w : ""}. Tighten bids and cut wasted spend.` : `TACoS well above range${w ? " on " + w : ""}. Review campaigns and cut non-converting spend urgently.`; }
    case "margin": { const w = worstCh(ctx.x, v => -v.profit / v.rev); return hi ? "Healthy margins. Keep watching costs and pricing." : mid ? `Margins under pressure${w ? " on " + w : ""}. Review pricing and fees.` : `Margins below target${w ? " on " + w : ""}. Fix pricing or costs before scaling.`; }
    case "margin_tacos": { const parts = []; if (ctx.margin != null) parts.push(ctx.margin >= 9.5 ? "Margins are healthy" : "Margins need attention"); if (ctx.tacos != null) parts.push(ctx.tacos >= 9.5 ? "TACoS is under control" : "TACoS is above range");
      return parts.join(" and ") + ". " + (hi ? "Good improvement in profitability." : "Work with PPC and pricing to improve profitability."); }
    default: {
      const b = ctx.b || {}; let c = hi ? "Consistently on time with good quality. Keep it up." : mid ? "Mostly on time. Close the gaps on missed checks." : "Too many late or missed tasks. Plan the week and flag blockers early.";
      if (src === "ranking" && ctx.rank && ctx.rank.length) { const met = ctx.rank.filter(r => r.met).length; c = met === ctx.rank.length ? "Ranking targets met on tracked listings. Keep defending the top positions." : "Some listings missed their ranking targets. Prioritise recovery on those listings."; }
      if (b.proofMissing) c += " Record a finding when completing monitoring tasks.";
      else if (b.issues) c += " Act on the issues raised during verification.";
      return c; }
  }
}
/* One KRA for one set of months -> { rating, evidence[], comment, basis } */
function scoreKra(K, k, d, months) {
  const src = K.source || "manual";
  if (src === "manual") return { rating: null, evidence: ["Rated by the manager. No tracker data is linked to this KRA."], comment: "", basis: "Manual" };
  if (["sales", "sales_plus", "tacos", "margin", "margin_tacos"].includes(src)) {
    const x = salesFor(k, d, months);
    if (!x.rev && !x.t) return { rating: null, evidence: ["No Whatsales data uploaded for this period."], comment: "", basis: SOURCES[src].label };
    const s = scoreSales(x), t = scoreTacos(x, K), m = scoreMargin(x, K);
    let rating, ev;
    if (src === "sales") { rating = s; ev = salesEvidence(x); if (s == null) ev.unshift("No targets set for these product lines, so sales can't be scored."); }
    else if (src === "sales_plus") { const parts = [[s, 0.7], [m, 0.15], [t, 0.15]].filter(p => p[0] != null); const w = parts.reduce((a, p) => a + p[1], 0); rating = w ? clampR(parts.reduce((a, p) => a + p[0] * p[1], 0) / w) : null; ev = [...salesEvidence(x), ...marginEvidence(x).slice(0, 1), tacosEvidence(x, K)[0]]; }
    else if (src === "tacos") { rating = t; ev = tacosEvidence(x, K); }
    else if (src === "margin") { rating = m; ev = marginEvidence(x); }
    else { const p = [m, t].filter(v => v != null); rating = p.length ? clampR(p.reduce((a, b) => a + b, 0) / p.length) : null; ev = marginEvidence(x); }
    return { rating, evidence: ev, comment: commentFor(src, rating, { x, tacos: t, margin: m }), basis: SOURCES[src].label };
  }
  const cats = SOURCES[src] ? SOURCES[src].cats : null, b = taskBucket(d, months, cats);
  let rating = scoreTasks(b); const ev = taskEvidence(b, cats ? cats.join(" / ") : "All");
  let rank = null;
  if (src === "ranking") {
    const rs = months.map(m => d.rankT && d.rankT[m] ? { m, sc: rankScore(d.rankT[m], d.ranks[m], m) } : null).filter(x => x && x.sc);
    if (rs.length) {
      const L = ["Listing ranks (market rank vs daily rank entered):"];
      for (const { m, sc } of rs) { L.push(`${moShort(m)}: ${sc.met} of ${sc.rows.length} listings on target · BSR entered on ${sc.entered} of ${sc.days} working days`);
        sc.rows.forEach(r => L.push(`   ${r.name || r.id} (${r.id}): market rank ${bsrTxt(r.target)} · average ${bsrTxt(r.avg)} · best ${bsrTxt(r.best)}${r.met == null ? "" : r.met ? " ✓" : " ✗"}`)); }
      const vals = rs.map(x => x.sc.rating).filter(v => v != null), rr = vals.length ? vals.reduce((a, c) => a + c, 0) / vals.length : null;
      const final = rr == null ? rating : rating == null ? clampR(rr) : clampR(0.8 * rr + 0.2 * rating);
      const miss = rs.flatMap(x => x.sc.rows.filter(r => r.met === false).map(r => r.name || r.id)).filter((v, i, a) => a.indexOf(v) === i);
      const cov = rs.reduce((a, x) => a + x.sc.entered, 0) / Math.max(1, rs.reduce((a, x) => a + x.sc.days, 0));
      let cm = final == null ? "" : !miss.length ? "Ranking targets met on all tracked listings. Keep defending the top positions." : `Ranks missed target on ${andJoin(miss.slice(0, 2))}${miss.length > 2 ? " and others" : ""}. Prioritise recovery plans for these listings.`;
      if (final != null && cov < 0.9) cm += " Enter BSR every working day.";
      return { rating: final, evidence: [...L, ...ev], comment: cm, basis: "Daily BSR vs monthly rank targets (80%) + ranking tasks (20%)" };
    }
    rank = rankMetrics(d, months);
    if (rank.length) { ev.push("Ranking metrics entered:"); rank.forEach(r => ev.push(`   ${moShort(r.m)} · ${r.name}: target ${r.t || "–"}, achieved ${r.a || "–"}${r.met == null ? "" : r.met ? " ✓" : " ✗"}`));
      const scored = rank.filter(r => r.met != null); if (scored.length) { const rs = scored.filter(r => r.met).length / scored.length * 10; rating = rating == null ? clampR(rs) : clampR((rating + rs) / 2); } } }
  return { rating, evidence: ev, comment: commentFor(src, rating, { b, rank }), basis: SOURCES[src] ? SOURCES[src].label : src };
}
function goalsFor(K, q) {
  const ms = qMonths(q).filter(m => m <= todayISO().slice(0, 7) && m >= DATA_START), qn = q.replace("-", " ").replace(/(\d{4}) (Q\d)/, "$2 $1");
  const g = (key, title, months) => ({ key, title, months });
  switch (K.mode) {
    case "none": return [g("kra", "", ms)];
    case "single": return [g("q", (K.goal || K.name) + " - " + qn, ms)];
    case "custom": return (K.goals || []).filter(Boolean).map((t, i) => g("c" + i, t, ms));
    case "monthly_q": return [...ms.slice().reverse().map(m => g(m, (K.goal || K.name) + " - " + moShort(m) + " " + m.slice(0, 4), [m])), g("q", (K.goal || K.name) + " - " + qn, ms)];
    default: return ms.slice().reverse().map(m => g(m, (K.goal || K.name) + " - " + moShort(m), [m]));
  }
}
const ovr = (key) => ((S.aDoc && S.aDoc.ov) || {})[key] || {};
/* Builds the full appraisal for one person (pure; uses loaded data + saved manager edits). */
function buildAppraisal(k, q, d, kras, docOv) {
  const ovMap = (docOv && docOv.ov) || {}, att = (docOv && docOv.att) || {};
  const ov = key => ovMap[key] || {};
  const blocks = (kras || []).map(K => {
    const goals = goalsFor(K, q).map(G => { const sc = scoreKra(K, k, d, G.months), o = ov("kra:" + K.id + ":" + G.key);
      const rating = typeof o.rating === "number" ? o.rating : sc.rating, comment = o.comment != null && o.comment !== "" ? o.comment : sc.comment;
      return { ...G, ...sc, suggested: sc.rating, suggestedComment: sc.comment, rating, comment, edited: typeof o.rating === "number" || !!o.comment }; });
    const rs = goals.map(g => g.rating).filter(v => typeof v === "number");
    return { K, goals, avg: rs.length ? r1(rs.reduce((a, b) => a + b, 0) / rs.length) : null };
  });
  const wsum = blocks.filter(b => b.avg != null).reduce((a, b) => a + (+b.K.w || 0), 0);
  const kraScore = wsum ? r1(blocks.filter(b => b.avg != null).reduce((a, b) => a + b.avg * (+b.K.w || 0), 0) / wsum) : null;
  // competencies
  const months = d.months, all = taskBucket(d, months, null);
  const mrs = months.map(m => d.mrev[m] && d.mrev[m].rating).filter(v => typeof v === "number");
  const mavg = mrs.length ? mrs.reduce((a, b) => a + b, 0) / mrs.length : null, tavg = all.rated ? all.ratingSum / all.rated : null;
  const behaviour = mavg ?? tavg, due = all.ontime + all.delayed + all.overdue, onRate = due ? (all.ontime + 0.5 * all.delayed) / due : null;
  const own = months.reduce((a, m) => a + ((d.sum[m] && d.sum[m].own) || 0), 0);
  const rep = taskBucket(d, months, SOURCES.reporting.cats), repScore = scoreTasks(rep);
  const absent = +att.absent || 0, late = +att.late || 0, attKnown = att.absent !== undefined && att.absent !== "" || att.late !== undefined && att.late !== "";
  const sug = {
    team: [behaviour != null ? clampR(behaviour) : null, behaviour == null ? "" : behaviour >= 9 ? "Positive and collaborative; a dependable team member." : behaviour >= 7.5 ? "Cooperative overall. Share updates with the team more proactively." : "Needs to work more closely with the team and respond faster to requests.", mavg != null ? "Average of monthly manager ratings" : tavg != null ? "Average manager rating on tasks" : "No ratings yet"],
    equity: [behaviour != null ? clampR(behaviour) : null, behaviour == null ? "" : behaviour >= 9 ? "Professional and composed under pressure." : behaviour >= 7.5 ? "Generally balanced. Stay calm and objective on difficult days." : "Work on staying composed and objective under pressure.", mavg != null ? "Average of monthly manager ratings" : tavg != null ? "Average manager rating on tasks" : "No ratings yet"],
    initiative: [onRate != null ? clampR(onRate * 10 + (own > 0 ? 0.3 : 0) - Math.min(1, 0.1 * all.proofMissing)) : null, onRate == null ? "" : onRate >= 0.9 ? (own > 0 ? "Reliable and proactive; takes on work beyond the routine." : "Reliable on execution. Bring more of your own ideas.") : onRate >= 0.75 ? "Mostly reliable. Own deadlines fully and flag blockers early." : "Needs stronger ownership of deadlines and follow-through.", `On-time rate across all tasks${own ? ", plus " + own + " self-added tasks" : ""}`],
    comm: [repScore ?? (behaviour != null ? clampR(behaviour) : null), (repScore ?? behaviour) == null ? "" : (repScore ?? behaviour) >= 9 ? "Communicates clearly and reports on time." : (repScore ?? behaviour) >= 7.5 ? "Clear communication. Keep reports short, focused and on time." : "Reports are often late or unclear. Keep updates short and on time.", repScore != null ? "Reporting and meeting tasks" : "Monthly manager ratings"],
    attendance: [attKnown ? clampR(10 - 0.5 * absent - 0.2 * late) : null, attKnown ? (absent + late === 0 ? "Punctual with full attendance." : absent <= 2 ? "Good attendance; keep lateness to a minimum." : "Attendance needs to improve.") : "", attKnown ? `${absent} unplanned absences, ${late} late arrivals (entered by manager)` : "Enter absences and late arrivals"]
  };
  const comps = COMPETENCIES.map((C, i) => { const [sr, sc, basis] = sug[C.key], o = ov("comp:" + C.key);
    return { ...C, suggested: sr, suggestedComment: sc, basis, rating: typeof o.rating === "number" ? o.rating : sr, comment: o.comment ? o.comment : sc, edited: typeof o.rating === "number" || !!o.comment }; });
  const cr = comps.filter(c => typeof c.rating === "number"), cw = cr.reduce((a, c) => a + c.w, 0);
  const compScore = cw ? r1(cr.reduce((a, c) => a + c.rating * c.w, 0) / cw) : null;
  const cfg = apprCfg(), fin = kraScore != null && compScore != null ? r1((kraScore * cfg.kraWeight + compScore * cfg.compWeight) / 100) : kraScore ?? compScore;
  const missing = blocks.reduce((a, B) => a + B.goals.filter(G => typeof G.rating !== "number").length, 0) + comps.filter(c => typeof c.rating !== "number").length;
  return { k, q, blocks, comps, missing, kraScore, compScore, final: fin, band: bandOf(fin) + (missing && fin != null ? " (provisional)" : ""), wTotal: (kras || []).reduce((a, K) => a + (+K.w || 0), 0), cfg };
}

/* ---------- render ---------- */
let apprBusy = false;
async function renderAppraisal() {
  const keys = apprKeys();
  if (!S.aMember || !keys.includes(S.aMember)) { S.aMember = keys[0] || null; watchAppraisal(); }
  const cur = qOf(todayISO()), opts = []; let [y, n] = [+cur.slice(0, 4), +cur.slice(-1)];
  for (let i = 0; i < 6; i++) { opts.push(y + "-Q" + n); n--; if (!n) { n = 4; y--; } }
  $("#aQ").innerHTML = opts.map(q => `<option value="${q}" ${q === S.aQ ? "selected" : ""}>${q.replace("-", " ")}</option>`).join("");
  $("#apMember").innerHTML = keys.map(k => `<option value="${k}" ${k === S.aMember ? "selected" : ""}>${esc(P(k).name)}</option>`).join("");
  $("#aRules").hidden = !S.isAdmin || S.preview; if (S.isAdmin) renderApprRules();
  const k = S.aMember; if (!k) { $("#aKraBody").innerHTML = ""; $("#aOut").innerHTML = `<div class="empty-state"><b>Nobody to appraise</b>Appraisals are for managers and team leads.</div>`; return; }
  renderKraEditor(k);
  const kras = krasOf(k);
  if (!kras || !kras.length) { $("#aOut").innerHTML = `<div class="card"><div class="empty-state"><b>No KRAs for ${esc(P(k).name)} yet</b>Add their KRAs and weightages above, exactly as they are in Zoho. Then the suggested ratings appear here.</div></div>`; return; }
  if (S.aDoc === null) return;
  $("#aOut").innerHTML = `<div class="card"><p class="hint">Loading ${esc(P(k).name)}'s data for ${S.aQ.replace("-", " ")}…</p></div>`;
  if (apprBusy) return; apprBusy = true;
  try { const d = await loadApprData(k, S.aQ); const A = buildAppraisal(k, S.aQ, d, kras, S.aDoc); if (S.aMember === k && S.tab === "appraisal" && !editing()) $("#aOut").innerHTML = apprHtml(A, true); }
  catch (e) { $("#aOut").innerHTML = `<div class="card"><p class="hint">Couldn't load the data: ${esc(e.message)}</p></div>`; }
  finally { apprBusy = false; }
}
const rateTxt = v => typeof v === "number" ? v.toFixed(1) : "–";
function apprHtml(A, editable) {
  const p = P(A.k), [a, b] = qRange(A.q), rv = editable && !S.preview && canManage(A.k);
  const goalRow = (K, G) => {
    const key = "kra:" + K.id + ":" + G.key;
    return `<div class="aGoal">${G.title ? `<div class="aGoalHead"><b>${esc(G.title)}</b><span class="chip">${K.mode === "none" ? "" : "High"}</span></div>` : ""}
      <pre class="aEv">${esc(G.evidence.join("\n"))}</pre>
      <div class="aRate"><div class="aSug">Suggested <b>${rateTxt(G.suggested)}</b> / 10 <span class="hint">· ${esc(G.basis)}</span></div>
      ${rv ? `<label class="field inline"><span>Rating</span><input type="number" min="1" max="10" step="0.1" data-ak="${esc(key)}" data-af="rating" value="${G.edited && typeof G.rating === "number" ? G.rating : ""}" placeholder="${typeof G.suggested === "number" ? G.suggested.toFixed(1) : "rate"}"></label>
        <label class="field grow"><span>Comment for Zoho</span><textarea rows="2" data-ak="${esc(key)}" data-af="comment" placeholder="${esc(G.suggestedComment)}">${G.edited ? esc(ovr(key).comment || "") : ""}</textarea></label>`
      : `<div class="aFinal"><b>${rateTxt(G.rating)}</b> / 10 — ${esc(G.comment || "")}</div>`}</div></div>`; };
  const kraHtml = A.blocks.map(B => `<div class="aKra"><div class="aKraHead"><div><h3>${esc(B.K.name)}</h3>${B.K.desc ? `<p class="hint">${esc(B.K.desc)}</p>` : ""}</div><div class="aW">Weightage<b>${+B.K.w || 0}%</b><span>Score ${rateTxt(B.avg)}</span></div></div>${B.goals.map(G => goalRow(B.K, G)).join("") || `<p class="hint">No months of this quarter have data yet.</p>`}</div>`).join("");
  const att = (S.aDoc && S.aDoc.att) || {};
  const compHtml = A.comps.map(c => { const key = "comp:" + c.key;
    return `<div class="aGoal"><div class="aGoalHead"><b>${esc(c.name)}</b><span class="aW sm">Weightage <b>${c.w}%</b></span></div><p class="hint">${esc(c.desc)}</p>
      ${c.key === "attendance" && rv ? `<div class="row" style="gap:10px;flex-wrap:wrap"><label class="field inline"><span>Unplanned absences</span><input type="number" min="0" step="1" data-att="absent" value="${att.absent ?? ""}" placeholder="0"></label><label class="field inline"><span>Late arrivals</span><input type="number" min="0" step="1" data-att="late" value="${att.late ?? ""}" placeholder="0"></label></div>` : ""}
      <div class="aRate"><div class="aSug">Suggested <b>${rateTxt(c.suggested)}</b> / 10 <span class="hint">· ${esc(c.basis)}</span></div>
      ${rv ? `<label class="field inline"><span>Rating</span><input type="number" min="1" max="10" step="0.1" data-ak="${key}" data-af="rating" value="${c.edited && typeof ovr(key).rating === "number" ? ovr(key).rating : ""}" placeholder="${typeof c.suggested === "number" ? c.suggested.toFixed(1) : "rate"}"></label>
        <label class="field grow"><span>Comment for Zoho</span><textarea rows="2" data-ak="${key}" data-af="comment" placeholder="${esc(c.suggestedComment)}">${esc(ovr(key).comment || "")}</textarea></label>`
      : `<div class="aFinal"><b>${rateTxt(c.rating)}</b> / 10 — ${esc(c.comment || "")}</div>`}</div></div>`; }).join("");
  return `<div class="card aHeadCard"><div class="aTop"><div><p class="eyebrow">Appraisal cycle ${A.q.replace(/(\d{4})-(Q\d)/, "$2 - $1")} · ${fmtD(a)} – ${fmtD(b)}</p><h2>${esc(p.name)}</h2><p class="hint">${esc(p.role || LEVELS[p.type]?.label || "")} · Reviewer: ${esc(managersOf(A.k).map(x => P(x).name).join(" & ") || "–")}</p></div>
    <div class="aScore"><div><span>KRA vs Goals (${A.cfg.kraWeight}%)</span><b>${rateTxt(A.kraScore)}</b></div><div><span>Competency (${A.cfg.compWeight}%)</span><b>${rateTxt(A.compScore)}</b></div><div class="fin"><span>Final score</span><b>${rateTxt(A.final)}</b><em>${esc(A.band)}</em></div></div></div>
    ${A.missing ? `<p class="chip flag">⚑ ${A.missing} item${A.missing > 1 ? "s have" : " has"} no data in the tracker. ${rv ? "Add your rating for " + (A.missing > 1 ? "them" : "it") + " below" : "The manager needs to rate " + (A.missing > 1 ? "them" : "it")}; until then the final score is provisional.</p> ` : ""}
    ${A.wTotal !== 100 ? `<p class="chip flag">⚑ KRA weightages add up to ${A.wTotal}%, not 100%. Scores are scaled to the total, but check this matches Zoho.</p>` : ""}
    ${rv ? `<p class="hint">Suggested ratings come from the tracker data. Type a rating or comment only where you disagree; leave blank to use the suggestion. Then export and copy into Zoho.</p>` : ""}</div>
    <div class="card"><h2>KRA vs Goals (${A.blocks.length})</h2>${kraHtml}</div>
    <div class="card"><h2>Competency (${COMPETENCIES.length})</h2>${compHtml}</div>`;
}

/* ---------- KRA editor ---------- */
const canEditKras = k => !S.preview && canManage(k);
function renderKraEditor(k) {
  const ks = krasOf(k), using = ks || [], ed = canEditKras(k), def = DEFAULT_KRAS[k];
  const wt = using.reduce((a, K) => a + (+K.w || 0), 0);
  $("#aKraNote").innerHTML = !S.aKras ? "Loading…" : ks ? `${using.length} KRAs · weightages total <b class="${wt === 100 ? "" : "neg"}">${wt}%</b>` : def ? `Not set up yet. Load ${esc(P(k).name.split(" ")[0])}'s KRAs from the Q3 2026 Zoho appraisal, or add them below.` : "Not set up yet. Add KRAs below, upload the KRA template, or copy them from someone in the same role.";
  $("#aLoadDefault").hidden = !(ed && def && !ks); $("#aStarter").hidden = !(ed && !ks && P(k).type === "exec");
  $("#aKraTools").hidden = !ed;
  const srcOpts = sel => Object.entries(SOURCES).map(([v, o]) => `<option value="${v}" ${v === sel ? "selected" : ""}>${esc(o.label)}</option>`).join("");
  const modeOpts = sel => Object.entries(GOAL_MODES).map(([v, l]) => `<option value="${v}" ${v === (sel || "monthly") ? "selected" : ""}>${esc(l)}</option>`).join("");
  $("#aKraBody").innerHTML = using.map((K, i) => `<tr>
    <td><input type="text" data-ki="${i}" data-kf="name" value="${esc(K.name)}" ${ed ? "" : "disabled"} maxlength="120"><textarea rows="2" data-ki="${i}" data-kf="desc" placeholder="Description (optional)" ${ed ? "" : "disabled"} maxlength="1500">${esc(K.desc || "")}</textarea></td>
    <td><input type="number" min="0" max="100" step="1" data-ki="${i}" data-kf="w" value="${+K.w || 0}" ${ed ? "" : "disabled"}></td>
    <td><select data-ki="${i}" data-kf="source" ${ed ? "" : "disabled"}>${srcOpts(K.source)}</select>
      ${["tacos", "sales_plus", "margin_tacos"].includes(K.source) ? `<div class="row" style="gap:6px;margin-top:6px"><label class="field inline"><span>TACoS max %</span><input type="number" step="0.5" data-ki="${i}" data-kf="tacosMax" value="${K.tacosMax ?? ""}" placeholder="${apprCfg().tacosMax}" ${ed ? "" : "disabled"}></label></div>` : ""}</td>
    <td><select data-ki="${i}" data-kf="mode" ${ed ? "" : "disabled"}>${modeOpts(K.mode)}</select>
      ${K.mode === "custom" ? `<textarea rows="3" data-ki="${i}" data-kf="goals" placeholder="One goal per line" ${ed ? "" : "disabled"}>${esc((K.goals || []).join("\n"))}</textarea>` : K.mode === "none" ? "" : `<input type="text" data-ki="${i}" data-kf="goal" value="${esc(K.goal || "")}" placeholder="Goal title, e.g. ${esc(K.name)}" ${ed ? "" : "disabled"}>`}</td>
    <td>${ed ? `<button class="btn ghost sm" data-kdel="${i}" title="Remove KRA">✕</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="5" class="hint">No KRAs yet.</td></tr>`;
  $("#aCopyFrom").innerHTML = `<option value="">Copy KRAs from…</option>` + apprKeys().filter(x => x !== k).map(x => `<option value="${x}">${esc(P(x).name)}</option>`).join("");
}
async function saveKras(k, kras) {
  try { await guard(setDoc(doc(db, "kras", k), { member: k, ...shared(k), kras: kras.map((K, i) => ({ ...K, id: K.id || "k" + Date.now().toString(36) + i })), updatedAt: now(), by: S.me })); S.aCache.clear(); } catch (e) {}
}
$("#aKraBody").addEventListener("change", e => {
  const el = e.target, i = el.dataset.ki, f = el.dataset.kf; if (i == null || !f) return; const k = S.aMember; if (!canEditKras(k)) return;
  const ks = (krasOf(k) || []).map(K => ({ ...K })); const K = ks[+i]; if (!K) return;
  let v = el.value; if (f === "w") v = Math.max(0, Math.min(100, Math.round(+v || 0))); if (f === "tacosMax") v = v === "" ? null : +v; if (f === "goals") v = v.split("\n").map(x => x.trim()).filter(Boolean); if (typeof v === "string") v = v.trim();
  K[f] = v; saveKras(k, ks);
});
$("#aKraBody").addEventListener("click", e => { const b = e.target.closest("[data-kdel]"); if (!b) return; const k = S.aMember; saveKras(k, (krasOf(k) || []).filter((_, i) => i !== +b.dataset.kdel)); });
$("#aAddKra").addEventListener("click", () => { const k = S.aMember; if (!canEditKras(k)) return; saveKras(k, [...(krasOf(k) || []), kra("", "New KRA", 0, "manual", "")]); });
$("#aLoadDefault").addEventListener("click", () => { const k = S.aMember; if (DEFAULT_KRAS[k]) saveKras(k, DEFAULT_KRAS[k]); });
$("#aStarter").addEventListener("click", () => saveKras(S.aMember, STARTER_EXEC));
$("#aCopyFrom").addEventListener("change", async e => { const from = e.target.value; e.target.value = ""; if (!from) return; const k = S.aMember;
  try { const snap = await getDoc(doc(db, "kras", from)); const ks = snap.exists() ? snap.data().kras : DEFAULT_KRAS[from]; if (!ks || !ks.length) { toast(P(from).name + " has no KRAs to copy."); return; } await saveKras(k, ks); toast("Copied " + ks.length + " KRAs from " + P(from).name + "."); } catch (err) { toast(err.message); } });
$("#aQ").addEventListener("change", e => { S.aQ = e.target.value; watchAppraisal(); render(); });
$("#apMember").addEventListener("change", e => { S.aMember = e.target.value; watchAppraisal(); render(); });
$("#aRefresh").addEventListener("click", async () => { S.aCache.clear(); if (S.isAdmin) { const ms = qMonths(S.aQ).filter(m => m >= DATA_START && m <= todayISO().slice(0, 7)); for (const m of ms) { try { await buildSummary(m); } catch (e) {} } } render(); toast("Data refreshed."); });
/* manager edits (saved per quarter) */
$("#aOut").addEventListener("change", async e => {
  const el = e.target, k = S.aMember; if (!canManage(k) || S.preview) return;
  const base = { member: k, ...shared(k), q: S.aQ, updatedAt: now(), by: S.me };
  if (el.dataset.att) { const v = el.value === "" ? "" : Math.max(0, Math.round(+el.value)); try { await guard(setDoc(doc(db, "appraisal", S.aQ + "__" + k), { ...base, att: { [el.dataset.att]: v } }, { merge: true })); } catch (err) {} return; }
  const key = el.dataset.ak, f = el.dataset.af; if (!key || !f) return;
  const v = f === "rating" ? (el.value === "" ? null : cleanRating(el.value)) : el.value.trim();
  try { await guard(setDoc(doc(db, "appraisal", S.aQ + "__" + k), { ...base, ov: { [key]: { [f]: v } } }, { merge: true })); } catch (err) {}
});

/* ---------- scoring rules (admin) ---------- */
function renderApprRules() {
  const c = apprCfg();
  $("#aRulesBody").innerHTML = `<div class="rgrid">
    <label class="field"><span>KRA weight in final score %</span><input type="number" data-ar="kraWeight" value="${c.kraWeight}"></label>
    <label class="field"><span>Competency weight %</span><input type="number" data-ar="compWeight" value="${c.compWeight}"></label>
    <label class="field"><span>Default TACoS range min %</span><input type="number" step="0.5" data-ar="tacosMin" value="${c.tacosMin}"></label>
    <label class="field"><span>Default TACoS range max %</span><input type="number" step="0.5" data-ar="tacosMax" value="${c.tacosMax}"></label>
    <label class="field"><span>Minimum margin after VAT %</span><input type="number" step="0.5" data-ar="marginMin" value="${c.marginMin}"></label>
    <label class="field"><span>Rating bands (score:label, highest first)</span><input type="text" data-ar="bands" value="${esc(c.bands.map(([m, l]) => m + ":" + l).join(", "))}"></label></div>
    <ul class="hint rules">
      <li><b>Sales vs target</b>: rating = % of target ÷ 10 (100%+ = 10, 95% = 9.5, 80% = 8). Lowest 3. Targets are pro-rated if a month's sales are only partly uploaded.</li>
      <li><b>TACoS</b>: 10 inside the range (or below it); minus 0.5 for every point above the maximum.</li>
      <li><b>Margin</b>: 10 at or above the minimum; minus 0.7 for every point below.</li>
      <li><b>Sales + margin + TACoS</b>: 70% sales, 15% margin, 15% TACoS. <b>Margin and TACoS</b>: the average of the two.</li>
      <li><b>Task-based KRAs</b>: on-time rate (late counts half) × 60% + the manager's average task rating × 40%; minus 0.3 for each verified issue (up to 1.5) and 0.1 for each monitoring task without a finding (up to 1).</li>
      <li><b>Listing rankings</b>: the task score averaged with the share of ranking metrics that met their target.</li>
      <li><b>Competencies</b>: Teamwork and Equity from the monthly manager ratings; Initiative from the on-time rate, self-added tasks and findings; Communication from reporting tasks; Attendance = 10 − 0.5 per unplanned absence − 0.2 per late arrival.</li>
      <li><b>KRA score</b> = average of its goals. <b>KRA vs Goals</b> = KRA scores weighted by weightage. <b>Final</b> = ${c.kraWeight}% KRA + ${c.compWeight}% competency, as in Zoho.</li></ul>`;
}
$("#aRulesBody").addEventListener("change", async e => {
  const f = e.target.dataset.ar; if (!f || !S.isAdmin) return; let v = e.target.value.trim();
  if (f === "bands") { v = v.split(",").map(x => x.split(":")).filter(x => x.length === 2 && !isNaN(+x[0])).map(([m, l]) => [+m, l.trim()]).sort((a, b) => b[0] - a[0]); if (!v.length) return; } else v = +v;
  try { await guard(setDoc(doc(db, "settings", "main"), { appraisal: { [f]: v } }, { merge: true })); toast("Scoring rule saved."); } catch (err) {}
});

/* ---------- KRA template (Excel) ---------- */
$("#aKraTpl").addEventListener("click", async () => {
  try {
    const XLSX = await loadXLSX(), keys = S.aAllTpl ? apprKeys() : [S.aMember];
    const aoa = [["KRA template"], ["One row per KRA. Data source and Goals must be one of the options on the Options sheet. Weightages for each person should add up to 100."], [],
      ["Employee", "KRA", "Description", "Weightage %", "Data source", "Goals", "Goal title or fixed goals (separate fixed goals with ;)", "TACoS max %"]];
    for (const k of keys) { let ks = null; try { const s = await getDoc(doc(db, "kras", k)); ks = s.exists() ? s.data().kras : null; } catch (e) {}
      ks = ks || DEFAULT_KRAS[k] || [{ name: "", desc: "", w: "", source: "manual", mode: "monthly", goal: "" }];
      ks.forEach(K => aoa.push([P(k).name, K.name, K.desc || "", K.w, SOURCES[K.source]?.label || K.source, GOAL_MODES[K.mode || "monthly"], K.mode === "custom" ? (K.goals || []).join("; ") : (K.goal || ""), K.tacosMax ?? ""])); }
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 22 }, { wch: 34 }, { wch: 60 }, { wch: 12 }, { wch: 40 }, { wch: 30 }, { wch: 50 }, { wch: 12 }];
    const opt = XLSX.utils.aoa_to_sheet([["Data source options"], ...Object.values(SOURCES).map(o => [o.label]), [], ["Goals options"], ...Object.values(GOAL_MODES).map(l => [l])]); opt["!cols"] = [{ wch: 50 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "KRAs"); XLSX.utils.book_append_sheet(wb, opt, "Options");
    XLSX.writeFile(wb, `KRAs-${keys.length > 1 ? "team" : P(keys[0]).name.split(" ")[0]}.xlsx`);
  } catch (e) { toast(e.message); }
});
$("#aKraFile").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { await uploadKras(f); } catch (err) { if (err.message !== "preview") toast(err.message); } });
async function uploadKras(file) {
  const XLSX = await loadXLSX(), wb = XLSX.read(await file.arrayBuffer(), { type: "array" }), rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const low = r => (r || []).map(x => String(x ?? "").trim().toLowerCase()), hi = rows.findIndex(r => { const l = low(r); return l.includes("employee") && l.includes("kra"); });
  if (hi < 0) throw new Error("This isn't the KRA template. Use “Download KRA template” first.");
  const h = low(rows[hi]), col = n => h.findIndex(x => x.startsWith(n));
  const ci = { emp: col("employee"), kra: h.indexOf("kra"), desc: col("description"), w: col("weightage"), src: col("data source"), mode: col("goals"), goal: col("goal title"), tmax: col("tacos") };
  const byName = new Map([...S.people.entries()].map(([k, p]) => [p.name.trim().toLowerCase(), k]));
  const srcBy = new Map(Object.entries(SOURCES).flatMap(([v, o]) => [[o.label.toLowerCase(), v], [v, v]])), modeBy = new Map(Object.entries(GOAL_MODES).flatMap(([v, l]) => [[l.toLowerCase(), v], [v, v]]));
  const out = new Map(), skipped = new Set();
  for (const r of rows.slice(hi + 1)) {
    const emp = String(r[ci.emp] ?? "").trim(), name = String(r[ci.kra] ?? "").trim(); if (!emp || !name) continue;
    const k = byName.get(emp.toLowerCase()); if (!k || !canEditKras(k)) { skipped.add(emp); continue; }
    const mode = modeBy.get(String(r[ci.mode] ?? "").trim().toLowerCase()) || "monthly", gtxt = String(r[ci.goal] ?? "").trim();
    const K = kra("k" + ((out.get(k) || []).length + 1), name, Math.round(num(r[ci.w])), srcBy.get(String(r[ci.src] ?? "").trim().toLowerCase()) || "manual", mode === "custom" ? "" : gtxt, { mode, desc: String(r[ci.desc] ?? "").trim() });
    if (mode === "custom") K.goals = gtxt.split(";").map(x => x.trim()).filter(Boolean);
    if (ci.tmax >= 0 && r[ci.tmax] != null && String(r[ci.tmax]).trim() !== "") K.tacosMax = num(r[ci.tmax]);
    if (!out.has(k)) out.set(k, []); out.get(k).push(K);
  }
  if (!out.size) throw new Error("No KRAs found for people you manage." + (skipped.size ? " Not matched or not your team: " + [...skipped].join(", ") : ""));
  for (const [k, ks] of out) await saveKras(k, ks);
  toast(`Saved KRAs for ${[...out.keys()].map(k => P(k).name).join(", ")}.` + (skipped.size ? ` Skipped: ${[...skipped].slice(0, 4).join(", ")} (name not found or not your team).` : ""));
}
$("#aTplScope").addEventListener("change", e => { S.aAllTpl = e.target.checked; });

/* ---------- export: Excel in Zoho order, and print/PDF ---------- */
async function appraisalsFor(keys) {
  const out = [];
  for (const k of keys) {
    let ks = null, ad = {};
    if (k === S.aMember && S.aKras && !S.aKras.missing) { ks = S.aKras.kras; ad = S.aDoc || {}; }
    else { try { const s = await getDoc(doc(db, "kras", k)); ks = s.exists() ? s.data().kras : null; const a = await getDoc(doc(db, "appraisal", S.aQ + "__" + k)); ad = a.exists() ? a.data() : {}; } catch (e) {} }
    if (!ks || !ks.length) continue;
    out.push(buildAppraisal(k, S.aQ, await loadApprData(k, S.aQ), ks, ad));
  }
  return out;
}
function sheetFor(XLSX, A) {
  const p = P(A.k), [a, b] = qRange(A.q), rows = [];
  rows.push(["Appraisal Cycle", A.q.replace(/(\d{4})-(Q\d)/, "$2 - $1"), fmtD(a) + " - " + fmtD(b)]);
  rows.push(["Employee", p.name, p.role || LEVELS[p.type]?.label || ""]);
  rows.push(["Reviewer", managersOf(A.k).map(x => P(x).name).join(" & ")]);
  rows.push(["Final Score", rateTxt(A.final), A.band]); if (A.missing) rows.push(["Still to rate", A.missing + " item(s) have no tracker data. Rate them in the tracker or in Zoho."]); rows.push([]);
  rows.push([`KRA vs Goals (${A.blocks.length})`, "", "", "", "Total Average (Reviewer)", rateTxt(A.kraScore)]);
  rows.push(["KRA", "Weightage", "Goal", "Data / evidence (paste into the goal)", "Rating / 10", "Comment"]);
  for (const B of A.blocks) {
    rows.push([B.K.name, (+B.K.w || 0) + "%", "", B.K.desc || "", "KRA score: " + rateTxt(B.avg), ""]);
    for (const G of B.goals) rows.push(["", "", G.title || "(rate the KRA)", G.evidence.join("\n"), typeof G.rating === "number" ? G.rating : "", G.comment || ""]);
  }
  rows.push([]); rows.push([`Competency (${A.comps.length})`, "", "", "", "Total Average (Reviewer)", rateTxt(A.compScore)]);
  rows.push(["Competency", "Weightage", "", "Basis", "Rating / 10", "Comment"]);
  for (const c of A.comps) rows.push([c.name, c.w + "%", "", c.basis, typeof c.rating === "number" ? c.rating : "", c.comment || ""]);
  rows.push([]); rows.push(["Overall Score", "Weightage", "", "", "Actual Score", "Actual Average"]);
  rows.push(["KRA vs Goals", A.cfg.kraWeight + "%", "", "", rateTxt(A.kraScore), A.kraScore != null ? (A.kraScore * A.cfg.kraWeight / 100).toFixed(2) : ""]);
  rows.push(["Competency", A.cfg.compWeight + "%", "", "", rateTxt(A.compScore), A.compScore != null ? (A.compScore * A.cfg.compWeight / 100).toFixed(2) : ""]);
  rows.push(["Final Score", "", "", "", rateTxt(A.final), A.band]);
  const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = [{ wch: 34 }, { wch: 11 }, { wch: 40 }, { wch: 80 }, { wch: 14 }, { wch: 70 }]; return ws;
}
async function exportAppraisalsXlsx(all) {
  const keys = all ? apprKeys() : [S.aMember]; toast("Preparing appraisal export…");
  const As = await appraisalsFor(keys); if (!As.length) { toast("No KRAs set up for " + (all ? "your team" : P(S.aMember).name) + " yet."); return; }
  const XLSX = await loadXLSX(), wb = XLSX.utils.book_new();
  if (As.length > 1) { const sum = XLSX.utils.json_to_sheet(As.map(A => ({ Employee: P(A.k).name, Role: P(A.k).role || "", "KRA vs Goals": A.kraScore ?? "", Competency: A.compScore ?? "", "Final score": A.final ?? "", Rating: A.band }))); sum["!cols"] = [{ wch: 24 }, { wch: 26 }, { wch: 13 }, { wch: 12 }, { wch: 11 }, { wch: 18 }]; XLSX.utils.book_append_sheet(wb, sum, "Team summary"); }
  const used = new Set(); for (const A of As) { let n = P(A.k).name.replace(/[\\/?*[\]:]/g, "").slice(0, 28); while (used.has(n)) n += "_"; used.add(n); XLSX.utils.book_append_sheet(wb, sheetFor(XLSX, A), n); }
  XLSX.writeFile(wb, `Appraisal-${S.aQ}-${all ? "team" : P(S.aMember).name.replace(/\s+/g, "-")}.xlsx`);
}
async function printAppraisals(all) {
  const keys = all ? apprKeys() : [S.aMember]; const As = await appraisalsFor(keys); if (!As.length) { toast("No KRAs set up yet."); return; }
  $("#printArea").innerHTML = As.map(A => `<section class="pSheet">${apprHtml(A, false)}</section>`).join("");
  document.body.classList.add("printing"); setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove("printing"), 500); }, 100);
}
$("#aXlsx").addEventListener("click", () => exportAppraisalsXlsx(false).catch(e => toast(e.message)));
$("#aXlsxAll").addEventListener("click", () => exportAppraisalsXlsx(true).catch(e => toast(e.message)));
$("#aPdf").addEventListener("click", () => printAppraisals(false).catch(e => toast(e.message)));
$("#aPdfAll").addEventListener("click", () => printAppraisals(true).catch(e => toast(e.message)));
window.addEventListener("afterprint", () => document.body.classList.remove("printing"));


/* =====================================================================================
   LISTING RANKS — managers upload each person's listings with a monthly BSR target;
   the person enters BSR daily (auto daily task); the month is scored for the Listing Rankings KRA.
   rankTargets/{month}__{member}: { listings:[{id,name,ch,line,target}] }   ranks/{month}__{member}: { days:{date:{id:bsr}} }
   ===================================================================================== */
S.rankT = new Map(); S.rankTSubs = new Map(); S.ranks = new Map(); S.rankDSubs = new Map(); S.bsrOpen = null;
const rkId = (m, k) => m + "__" + k;
const cleanId = v => String(v ?? "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
function syncRankSubs() {
  const ms = [...new Set([todayISO().slice(0, 7), S.mMonth, (S.rkDate || todayISO()).slice(0, 7)])];
  subscribeSet(S.rankT, S.rankTSubs, "rankTargets", "month", ms);
  subscribeSet(S.ranks, S.rankDSubs, "ranks", "month", ms);
}
const listingsOf = (k, m) => ((S.rankT.get(rkId(m, k)) || {}).listings || []);
/* Workdays in the month that count: from when the targets were set (or the 1st) up to today (or month end). */
function rankDays(m, startISO) {
  const wd = workdays(), first = [m + "-01", (startISO || "").slice(0, 10)].sort().pop(), last = [m + "-" + pad(monthLen(m)), todayISO()].sort()[0], out = [];
  for (let d = first; d <= last; d = addDays(d, 1)) if (wd.includes(parse(d).getDay())) out.push(d);
  return out;
}
/* Score one month: per listing, average BSR vs target (lower is better), minus a penalty for days not entered. */
function rankScore(tDoc, rDoc, m) {
  const L = (tDoc && tDoc.listings) || []; if (!L.length) return null;
  const days = rankDays(m, tDoc.createdAt), entries = (rDoc && rDoc.days) || {};
  const entered = days.filter(d => entries[d] && Object.values(entries[d]).some(v => +v > 0)).length;
  const rows = L.map(l => {
    const vals = days.map(d => entries[d] && +entries[d][l.id]).filter(v => v > 0);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, best = vals.length ? Math.min(...vals) : null, latest = vals.length ? vals[vals.length - 1] : null;
    const t = +l.target || 0, sc = avg == null || !t ? null : avg <= t ? 10 : Math.max(3, 10 * t / avg);
    return { ...l, avg, best, latest, n: vals.length, met: avg == null || !t ? null : avg <= t, score: sc };
  });
  const scored = rows.filter(r => r.score != null), base = scored.length ? scored.reduce((a, r) => a + r.score, 0) / scored.length : null;
  const coverage = days.length ? entered / days.length : 0, penalty = (1 - coverage) * 3;
  return { rows, days: days.length, entered, coverage, met: rows.filter(r => r.met).length, rated: scored.length, rating: base == null ? null : clampR(base - penalty) };
}
const bsrTxt = v => v == null ? "–" : "#" + Math.round(v).toLocaleString("en-GB");

/* ---------- daily BSR task (created automatically for anyone with listings this month) ---------- */
const bsrChecked = new Set(); let bsrBusy = false;
async function maybeGenerateBsr() {
  if (!S.me || S.preview || bsrBusy || !S.loaded.people || !S.loaded.settings) return;
  const today = todayISO(), m = today.slice(0, 7); if (!workdays().includes(parse(today).getDay())) return;
  const mine = S.isAdmin ? [...S.people.keys()] : [S.me, ...descendantsOf(S.me)], todo = mine.filter(k => P(k).active !== false && listingsOf(k, m).length && !bsrChecked.has(k + today));
  if (!todo.length) return; bsrBusy = true;
  for (const k of todo) {
    const id = "bsr_" + k + "_" + today; bsrChecked.add(k + today);
    try { const ref = doc(db, "tasks", id); if (!(await getDoc(ref)).exists()) await setDoc(ref, { date: today, due: today, month: m, q: qOf(today), member: k, ...shared(k), kind: "bsr", title: "Enter today's BSR for your assigned listings", category: "Listing ranking", freq: "daily", status: "pending", reason: "", delayDays: null, createdBy: "recurring", createdAt: now(), updatedAt: now(), proof: false }); }
    catch (e) { console.warn("bsr task", id, e.code || e); }
  }
  bsrBusy = false;
}
function bsrPanel(t) {
  const L = listingsOf(t.member, t.date.slice(0, 7)), r = S.ranks.get(rkId(t.date.slice(0, 7), t.member)), day = (r && r.days && r.days[t.date]) || {};
  const prevDay = r && r.days ? Object.keys(r.days).filter(d => d < t.date).sort().pop() : null, prev = prevDay ? r.days[prevDay] : {};
  if (!L.length) return `<div class="status proofBox"><span class="due">No listings are assigned to you for this month yet. Ask your manager to upload your rank targets.</span><div class="row"><button class="btn link sm" data-act="bsrCancel" data-id="${t.id}">Close</button></div></div>`;
  return `<div class="status proofBox bsrBox"><span class="due">Today's BSR for each listing (lower is better)</span>
    <div class="bsrList">${L.map(l => `<label><span><b>${esc(l.name || l.id)}</b><small>${esc(l.id)} · ${esc(chLabel(l.ch || "amazon"))} · target ${bsrTxt(l.target)}${prev && prev[l.id] ? " · last " + bsrTxt(prev[l.id]) : ""}</small></span><input type="number" min="1" step="1" inputmode="numeric" data-bsr="${esc(l.id)}" value="${day[l.id] ?? ""}" placeholder="BSR"></label>`).join("")}</div>
    <div class="row"><button class="btn primary sm" data-act="bsrSubmit" data-id="${t.id}">Save &amp; complete</button><button class="btn link sm" data-act="bsrCancel" data-id="${t.id}">Cancel</button></div></div>`;
}
async function submitBsr(id, t) {
  const m = t.date.slice(0, 7), L = listingsOf(t.member, m), vals = {};
  document.querySelectorAll("[data-bsr]").forEach(el => { const v = Math.round(+el.value); if (v > 0) vals[el.dataset.bsr] = v; });
  const n = Object.keys(vals).length; if (!n) { toast("Enter at least one BSR."); return; }
  if (n < L.length && !confirmMissing(L.length - n)) return;
  try {
    await guard(setDoc(doc(db, "ranks", rkId(m, t.member)), { member: t.member, ...shared(t.member), month: m, days: { [t.date]: vals }, updatedAt: now() }, { merge: true }));
    S.bsrOpen = null; await completeTask(id, t, { proofNote: `BSR entered for ${n} of ${L.length} listings` });
  } catch (e) {}
}
let missWarned = null;
function confirmMissing(n) { if (missWarned === n) return true; missWarned = n; toast(`${n} listing${n > 1 ? "s have" : " has"} no BSR. Press “Save & complete” again to save anyway.`); return false; }

/* ---------- Monthly metrics: listing ranks card ---------- */
function renderRanks() {
  const k = S.mMember, m = S.mMonth, tDoc = S.rankT.get(rkId(m, k)), rDoc = S.ranks.get(rkId(m, k)), mg = !S.preview && (S.isAdmin || descendantsOf(S.me).size > 0);
  $("#rkTitle").textContent = `Listing ranks · ${shortName(k)} · ${monthName(m)}`;
  const sc = rankScore(tDoc, rDoc, m);
  if (!sc) { $("#rkSummary").innerHTML = ""; $("#rkBody").innerHTML = `<tr><td colspan="8" class="hint">No listings with market rank targets for ${esc(monthName(m))}.${mg ? " Upload them on the Listing ranks page." : " Your manager uploads them on the Listing ranks page."}</td></tr>`; return; }
  $("#rkSummary").innerHTML = `<div class="kpi ${sc.rating == null ? "" : sc.rating >= 9 ? "good" : sc.rating >= 7.5 ? "warn" : "bad"}"><b>${sc.rating == null ? "–" : sc.rating.toFixed(1)}</b><span>Rank score / 10</span></div>
    <div class="kpi"><b>${sc.met} / ${sc.rows.length}</b><span>Listings on target</span></div>
    <div class="kpi ${sc.coverage >= 0.95 ? "good" : sc.coverage >= 0.8 ? "warn" : "bad"}"><b>${sc.entered} / ${sc.days}</b><span>Days BSR entered</span></div>`;
  $("#rkBody").innerHTML = sc.rows.map(r => `<tr><td><div class="ttl">${esc(r.name || r.id)}</div><span class="cat">${esc(r.id)}</span>${r.line ? ` <span class="cat">${esc(r.line)}</span>` : ""}</td><td>${esc(chLabel(r.ch || "amazon"))}</td>
    <td class="num">${bsrTxt(r.target)}</td><td class="num"><b>${bsrTxt(r.avg)}</b></td><td class="num">${bsrTxt(r.best)}</td><td class="num">${bsrTxt(r.latest)}</td><td class="num">${r.n}</td>
    <td>${r.met == null ? `<span class="chip nt">No data</span>` : r.met ? `<span class="chip ok">On target</span>` : `<span class="chip behind">Missed</span>`}</td></tr>`).join("");
}
/* Template: Employee | ASIN / SKU | Listing name | Channel | Product line | Monthly target BSR; month in B2. Pre-filled with this month's (or last month's) listings. */
$("#rkTpl").addEventListener("click", async () => {
  try {
    const XLSX = await loadXLSX(), m = rkMonth(), keys = (S.isAdmin ? sortedKeys([...S.people.keys()]) : sortedKeys([...descendantsOf(S.me)])).filter(k => P(k).active !== false && P(k).type !== "head");
    const aoa = [["Listing rank targets"], ["Month", m], ["One row per listing. Market rank = the BSR the listing should reach or beat this month (lower is better). Employee names must match the tracker."], [],
      ["Employee", "ASIN / SKU", "Listing name", "Channel", "Product line", "Market rank (target BSR)"]];
    let prev = null; try { const pm = prevMonth(m); const snap = await getDocs(query(collection(db, "rankTargets"), where("month", "==", pm))); prev = new Map(snap.docs.map(d => [d.data().member, d.data().listings || []])); } catch (e) {}
    for (const k of keys) { const L = listingsOf(k, m).length ? listingsOf(k, m) : (prev && prev.get(k)) || [];
      if (L.length) L.forEach(l => aoa.push([P(k).name, l.id, l.name || "", chLabel(l.ch || "amazon"), l.line || "", l.target || ""])); else aoa.push([P(k).name, "", "", "Amazon", "", ""]); }
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 22 }, { wch: 16 }, { wch: 44 }, { wch: 10 }, { wch: 24 }, { wch: 18 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Rank targets"); XLSX.writeFile(wb, `Rank-targets-${m}.xlsx`);
  } catch (e) { toast(e.message); }
});
$("#rkFile").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { await uploadRankTargets(f); } catch (err) { if (err.message !== "preview") toast(err.message); } });
async function uploadRankTargets(file) {
  const XLSX = await loadXLSX(), wb = XLSX.read(await file.arrayBuffer(), { type: "array" }), rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const low = r => (r || []).map(x => String(x ?? "").trim().toLowerCase()), hi = rows.findIndex(r => { const l = low(r); return l.includes("employee") && l.some(x => x.startsWith("asin")); });
  if (hi < 0) throw new Error("This isn't the rank targets template. Use “Download template” first.");
  const h = low(rows[hi]), col = p => h.findIndex(x => x.startsWith(p)), ci = { emp: col("employee"), id: col("asin"), name: col("listing"), ch: col("channel"), line: col("product line"), t: h.findIndex(x => x.includes("target")) };
  let m = rkMonth(); for (const r of rows.slice(0, hi)) { const l = low(r), i = l.indexOf("month"); if (i >= 0) { const v = monthFrom(r.slice(i + 1).find(x => x != null && String(x).trim() !== "")); if (v) { m = v; break; } } }
  const byName = new Map([...S.people.entries()].map(([k, p]) => [p.name.trim().toLowerCase(), k])), out = new Map(), skipped = new Set();
  for (const r of rows.slice(hi + 1)) {
    const emp = String(r[ci.emp] ?? "").trim(), id = cleanId(r[ci.id]); if (!emp || !id) continue;
    const k = byName.get(emp.toLowerCase()); if (!k || !(S.isAdmin || descendantsOf(S.me).has(k))) { skipped.add(emp); continue; }
    const t = Math.round(num(r[ci.t])); if (!out.has(k)) out.set(k, []);
    out.get(k).push({ id, name: String(r[ci.name] ?? "").trim().slice(0, 120), ch: chFrom(r[ci.ch]) || "amazon", line: ci.line >= 0 ? String(r[ci.line] ?? "").trim().slice(0, 60) : "", target: t > 0 ? t : null });
  }
  if (!out.size) throw new Error("No listings found for people you manage." + (skipped.size ? " Not matched or not your team: " + [...skipped].join(", ") : ""));
  for (const [k, L] of out) { const old = S.rankT.get(rkId(m, k)); await guard(setDoc(doc(db, "rankTargets", rkId(m, k)), { member: k, ...shared(k), month: m, listings: L, createdAt: (old && old.createdAt) || now(), updatedAt: now(), by: S.me })); }
  bsrChecked.clear(); if (S.aCache) S.aCache.clear();
  if (rkMonth() !== m) { if (S.tab === "ranks") S.rkDate = m === todayISO().slice(0, 7) ? todayISO() : m + "-01"; else S.mMonth = m; syncSubs(); }
  toast(`Saved ${[...out.values()].reduce((a, L) => a + L.length, 0)} listings for ${out.size} people (${monthName(m)}).` + (skipped.size ? ` Skipped: ${[...skipped].slice(0, 4).join(", ")}.` : ""));
}
$("#rkCopy").addEventListener("click", async () => {
  const m = rkMonth(), pm = prevMonth(m);
  try { const snap = await getDocs(query(collection(db, "rankTargets"), where("month", "==", pm))); let n = 0;
    for (const d of snap.docs) { const x = d.data(), k = x.member; if (!(S.isAdmin || descendantsOf(S.me).has(k)) || S.rankT.get(rkId(m, k))) continue;
      await guard(setDoc(doc(db, "rankTargets", rkId(m, k)), { member: k, ...shared(k), month: m, listings: x.listings || [], createdAt: now(), updatedAt: now(), by: S.me })); n++; }
    toast(n ? `Copied last month's listings and targets for ${n} people. Adjust any targets that change.` : "Nothing to copy: no listings last month, or this month is already set."); bsrChecked.clear();
  } catch (e) { toast(e.message); }
});

/* ---------- Listing ranks page: market rank vs today's rank, entered by the assignee ---------- */
S.rkDate = S.rkDate || todayISO(); S.rkWho = S.rkWho || "all";
const rkMonth = () => S.tab === "ranks" ? S.rkDate.slice(0, 7) : S.mMonth;
const rkPeople = () => (S.isAdmin ? sortedKeys([...S.people.keys()]) : treeOrder(S.me, new Set([S.me, ...descendantsOf(S.me)]))).filter(k => P(k).active !== false);
const canEnterRank = k => !S.preview && (k === S.me || canManage(k));
function rankDayOf(k, m, d) { const r = S.ranks.get(rkId(m, k)); return (r && r.days && r.days[d]) || {}; }
function prevRankOf(k, m, d, id) { const r = S.ranks.get(rkId(m, k)); if (!r || !r.days) return null; const ds = Object.keys(r.days).filter(x => x < d && r.days[x] && +r.days[x][id] > 0).sort(); return ds.length ? { d: ds[ds.length - 1], v: +r.days[ds[ds.length - 1]][id] } : null; }
function renderRankTab() {
  const d = S.rkDate, m = d.slice(0, 7), mg = !S.preview && (S.isAdmin || descendantsOf(S.me).size > 0), all = rkPeople();
  $("#rkDate").value = d; $("#rkTools").hidden = !mg;
  $("#rkToolsNote").textContent = `Upload each person's listings with the market rank (BSR) they should reach in ${monthName(m)}. Managers upload for their own team.`;
  const withL = all.filter(k => listingsOf(k, m).length);
  $("#rkWho").innerHTML = `<option value="all" ${S.rkWho === "all" ? "selected" : ""}>${S.isAdmin || descendantsOf(S.me).size ? "Everyone I can see" : "Me"}</option>` + (descendantsOf(S.me).size || S.isAdmin ? withL.map(k => `<option value="${k}" ${S.rkWho === k ? "selected" : ""}>${esc(k === S.me ? P(k).name + " (me)" : P(k).name)}</option>`).join("") : "");
  const keys = S.rkWho === "all" || S.rkWho === "me" ? (S.rkWho === "me" ? [S.me] : withL) : withL.filter(k => k === S.rkWho);
  const isToday = d === todayISO(), future = d > todayISO(), wd = workdays().includes(parse(d).getDay());
  $("#rkTodayHead").textContent = isToday ? "Today's rank" : "Rank on " + fmtDate(d); $("#rkPrevHead").textContent = "Previous entry";
  let total = 0, entered = 0, onT = 0, html = "";
  for (const k of keys) {
    const L = listingsOf(k, m); if (!L.length) continue; const day = rankDayOf(k, m, d), can = canEnterRank(k) && !future;
    const done = L.filter(l => +day[l.id] > 0).length; total += L.length; entered += done;
    html += `<tr class="groupHead ${k === S.me ? "mine" : ""}"><td colspan="5"><div class="gh">${avatar(P(k).name)}<div class="ghWho"><div class="ghName">${esc(k === S.me ? "My listings" : P(k).name)}</div><div class="ghSub">${esc(P(k).role || "")}</div></div>
      <div class="ghStats"><span class="chip ${done === L.length ? "ontime" : done ? "pending" : "overdue"}">${done} of ${L.length} entered</span></div></div></td></tr>`;
    html += L.map(l => { const v = +day[l.id] || null, pv = prevRankOf(k, m, d, l.id), t = +l.target || null, met = v && t ? v <= t : null;
      if (met) onT++;
      const trend = v && pv ? (v < pv.v ? `<span class="trend up" title="Better than previous">▲ ${(pv.v - v).toLocaleString("en-GB")}</span>` : v > pv.v ? `<span class="trend down" title="Worse than previous">▼ ${(v - pv.v).toLocaleString("en-GB")}</span>` : `<span class="trend">＝</span>`) : "";
      return `<tr><td><div class="ttl">${esc(l.name || l.id)}</div><span class="cat">${esc(l.id)}</span> <span class="cat">${esc(chLabel(l.ch || "amazon"))}</span>${l.line ? ` <span class="cat">${esc(l.line)}</span>` : ""}</td>
        <td class="num"><b>${bsrTxt(t)}</b></td>
        <td class="num">${pv ? bsrTxt(pv.v) + `<div class="hint">${esc(fmtDate(pv.d))}</div>` : "–"}</td>
        <td>${can ? `<div class="rkIn"><input type="number" min="1" step="1" inputmode="numeric" data-rk="${esc(l.id)}" data-rkm="${k}" value="${v ?? ""}" placeholder="${future ? "–" : "Enter rank"}">${trend}</div>` : `<b>${bsrTxt(v)}</b> ${trend}`}</td>
        <td>${met == null ? `<span class="chip nt">${v ? "No target" : "Not entered"}</span>` : met ? `<span class="chip ok">At or better</span>` : `<span class="chip behind">${Math.round((v / t - 1) * 100)}% worse</span>`}</td></tr>`; }).join("");
  }
  $("#rkDaily").innerHTML = html || `<tr><td colspan="5"><div class="empty-state"><b>No listings for ${esc(monthName(m))}</b>${mg ? "Download the template above, add each person's listings with their market rank, and upload it." : "Your manager hasn't uploaded your listings and market ranks yet."}</div></td></tr>`;
  $("#rkKpis").innerHTML = total ? `<div class="kpi ${entered === total ? "good" : future || !wd ? "" : "bad"}"><b>${entered} / ${total}</b><span>Ranks entered ${isToday ? "today" : "on " + esc(fmtDate(d))}${wd ? "" : " (not a working day)"}</span></div>
    <div class="kpi ${entered ? (onT / entered >= 0.8 ? "good" : onT / entered >= 0.5 ? "warn" : "bad") : ""}"><b>${entered ? onT + " / " + entered : "–"}</b><span>At or better than market rank</span></div>` : "";
}
/* Dot on the sidebar: red while my own listings for today still need a rank. */
function renderRankDot() {
  const dot = $("#rkDot"); if (!dot || !S.me) return; const d = todayISO(), m = d.slice(0, 7), L = listingsOf(S.me, m);
  if (!L.length || S.preview || !workdays().includes(parse(d).getDay())) { dot.hidden = true; return; }
  const day = rankDayOf(S.me, m, d), left = L.filter(l => !(+day[l.id] > 0)).length;
  dot.hidden = false; dot.className = "upDot " + (left ? "bad" : "ok"); dot.title = left ? left + " listing ranks still to enter today" : "Today's ranks entered";
}
$("#rkDaily").addEventListener("change", async e => {
  const el = e.target; if (!el.dataset.rk) return; const k = el.dataset.rkm, d = S.rkDate, m = d.slice(0, 7); if (!canEnterRank(k)) return;
  const v = el.value === "" ? null : Math.max(1, Math.round(+el.value));
  try {
    await guard(setDoc(doc(db, "ranks", rkId(m, k)), { member: k, ...shared(k), month: m, days: { [d]: { [el.dataset.rk]: v } }, updatedAt: now() }, { merge: true }));
    // When every listing has a rank for the day, the daily BSR task completes itself.
    const L = listingsOf(k, m), day = { ...rankDayOf(k, m, d), [el.dataset.rk]: v }, n = L.filter(l => +day[l.id] > 0).length;
    const tid = "bsr_" + k + "_" + d, t = S.tasks.get(tid) || (await getDoc(doc(db, "tasks", tid)).then(s => s.exists() ? s.data() : null).catch(() => null));
    if (t && !isDone(t) && n === L.length) await completeTask(tid, t, { proofNote: `Ranks entered for all ${n} listings` });
  } catch (err) {}
});
$("#rkDate").addEventListener("change", e => { if (e.target.value) { S.rkDate = e.target.value; syncSubs(); render(); } });
$("#rkPrev").addEventListener("click", () => { S.rkDate = addDays(S.rkDate, -1); syncSubs(); render(); });
$("#rkNext").addEventListener("click", () => { S.rkDate = addDays(S.rkDate, 1); syncSubs(); render(); });
$("#rkToday").addEventListener("click", () => { S.rkDate = todayISO(); syncSubs(); render(); });
$("#rkWho").addEventListener("change", e => { S.rkWho = e.target.value; render(); });
$("#rkGo").addEventListener("click", () => { S.tab = "ranks"; S.rkDate = S.mMonth === todayISO().slice(0, 7) ? todayISO() : S.mMonth + "-01"; S.rkWho = S.mMember === S.me ? "all" : S.mMember; syncSubs(); render(); });
