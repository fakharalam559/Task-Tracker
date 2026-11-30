import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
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
const METRIC_TEMPLATES = {
  head: ["Total sales vs target","Net margin %","TACoS %"],
  pm: ["Sales vs target","Margin %","TACoS %","Key listing rank","Stock-outs / inventory health"],
  ppc: ["TACoS % – Amazon","TACoS % – eBay","ACoS %","Ad-attributed sales","Ad spend"],
  ppcexec: ["ACoS %","Campaigns optimised","Wasted spend cut"],
  exec: ["Sales vs target","Margin %","Key listing BSR / rank","Account health (LDR, TDR, overdue orders)","FBA reimbursements recovered"]
};
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DAYS_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

/* ---------------- firebase ---------------- */
let app, auth, db;
try { app = initializeApp(firebaseConfig); auth = getAuth(app); db = getFirestore(app); }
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
function banner(m) { const b = $("#banner"); b.hidden = !m; b.textContent = m || ""; }
async function guard(p) { if (S.preview) { toast("Preview is read-only. Exit preview to make changes."); throw new Error("preview"); } try { return await p; } catch (e) { toast(e && e.code === "permission-denied" ? "You don't have permission to change that." : "Couldn't save: " + (e && e.message || "try again")); throw e; } }

let LS = {}; try { LS = JSON.parse(localStorage.getItem("tdt") || "{}"); } catch (e) {}
const saveLS = () => { try { localStorage.setItem("tdt", JSON.stringify(LS)); } catch (e) {} };

/* ---------------- state ---------------- */
const S = {
  email: null, me: null, people: new Map(), isAdmin: false,
  tab: "tasks", date: todayISO(), range: LS.range || "day", member: "all", status: "all",
  tasks: new Map(), reviews: new Map(), metrics: new Map(), recurring: new Map(), gen: new Map(), settings: {},
  taskSubs: new Map(), rSubs: new Map(), mSubs: new Map(), openSubs: new Map(), openTasks: new Map(), staticUnsubs: [],
  realMe: null, preview: false,
  loaded: { people: false, recurring: false, gen: false, settings: false },
  mMember: null, mMonth: todayISO().slice(0, 7), qSel: qOf(todayISO()), qMember: null, rFilter: "all", confirmDel: null
};
const P = k => S.people.get(k) || { name: k, type: "", manager: null };
const reportsOf = k => [...S.people.entries()].filter(([, p]) => p.manager === k && p.active !== false).map(([key]) => key);
const visibleKeys = () => S.isAdmin
  ? sortedKeys([...S.people.keys()].filter(k => P(k).active !== false))
  : sortedKeys([S.me, ...reportsOf(S.me)]);
const sortedKeys = keys => keys.sort((a, b) => (P(a).order ?? 99) - (P(b).order ?? 99) || P(a).name.localeCompare(P(b).name));
const canManage = k => S.isAdmin || P(k).manager === S.me;            // full edit + review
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
    fillSelects(); syncSubs(); subscribeGen(); maybeGenerate(); render();
  }, err => banner("Couldn't load the team: " + err.message)));
  S.staticUnsubs.push(onSnapshot(collection(db, "recurring"), snap => {
    S.recurring.clear(); snap.docs.forEach(d => S.recurring.set(d.id, d.data())); S.loaded.recurring = true; maybeGenerate(); render();
  }, () => {}));
  S.staticUnsubs.push(onSnapshot(doc(db, "settings", "main"), snap => {
    S.settings = snap.exists() ? snap.data() : {}; S.loaded.settings = true; maybeGenerate(); render();
  }, () => { S.loaded.settings = true; }));
  const t = setInterval(() => { if (document.visibilityState === "visible") maybeGenerate(); }, 15 * 60 * 1000);
  S.staticUnsubs.push(() => clearInterval(t));
}

/* Queries are scoped so each person only asks for what the rules let them read. */
function scopedQueries(coll, field, value) {
  const c = collection(db, coll);
  if (S.isAdmin) return [query(c, where(field, "==", value))];
  return [query(c, where("member", "==", S.me), where(field, "==", value)), query(c, where("manager", "==", S.me), where(field, "==", value))];
}
function subscribeSet(store, subs, coll, field, values) {
  const want = new Set(values.map(v => coll + "|" + v));
  for (const [k, s] of subs) if (!want.has(k)) { s.unsub(); subs.delete(k); }
  for (const v of values) {
    const k = coll + "|" + v; if (subs.has(k)) continue;
    const parts = []; const entry = { parts, unsub: () => parts.forEach(p => p.u()) };
    scopedQueries(coll, field, v).forEach(q => {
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
function neededMonths() {
  if (S.tab === "quarter") return qMonths(S.qSel);
  const [a, b] = rangeBounds(); const out = []; let m = a.slice(0, 7);
  while (m <= b.slice(0, 7)) { out.push(m); m = nextMonth(m); } return out;
}
function syncSubs() {
  if (!S.me || !S.loaded.people) return;
  subscribeSet(S.tasks, S.taskSubs, "tasks", "month", neededMonths());
  subscribeSet(S.openTasks, S.openSubs, "tasks", "open", [true]);
  const qs = [...new Set([qOf(S.date), S.qSel, qOf(S.mMonth + "-01")])];
  subscribeSet(S.reviews, S.rSubs, "reviews", "q", qs);
  subscribeSet(S.metrics, S.mSubs, "metrics", "q", qs);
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
    const mine = new Set(S.isAdmin ? [...S.people.keys()] : [S.me, ...reportsOf(S.me)]);
    for (const [tid, r] of S.recurring) {
      if (r.active === false || !r.title) continue;
      for (const m of membersFor(r)) {
        if (!mine.has(m)) continue;
        const gid = tid + "__" + m, g = S.gen.get(gid);
        let from = [r.start || today, floor].sort().pop(); if (from > today) continue;
        const occ = occurrences(r, from, today).filter(o => !g || o.key > g.last);
        if (!occ.length) continue;
        const mgr = P(m).manager ?? null;
        for (const o of occ) {
          const id = "r_" + tid + "_" + m + "_" + o.key;
          try {
            const ref = doc(db, "tasks", id); const snap = await getDoc(ref);
            if (!snap.exists()) {
              await setDoc(ref, { date: o.date, due: o.due, month: o.date.slice(0, 7), q: qOf(o.date), member: m, manager: mgr, title: r.title, category: r.category || "Other",
                freq: r.freq, recId: tid, status: "pending", reason: "", delayDays: null, createdBy: "recurring", createdAt: now(), updatedAt: now() });
              made++;
            }
          } catch (e) { console.warn("generate task", id, e.code || e); }
        }
        const last = occ[occ.length - 1].key;
        try { await setDoc(doc(db, "gen", gid), { kind: "r", tpl: tid, member: m, manager: mgr, last, updatedAt: now() }); } catch (e) { console.warn("generate gen", gid, e.code || e); }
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
const needsReview = t => (isDone(t) || isOverdue(t)) && !rev(t.id).comment && typeof rev(t.id).rating !== "number";
function inFilter(k) {
  if (S.member === "all") return true;
  if (S.member === "team") return P(k).manager === S.me;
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
  const awaiting = list.filter(t => canManage(t.member) && t.member !== S.me && needsReview(t)).length;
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
  const btn = !can ? "" : isDone(t)
    ? `<button class="btn link sm" data-act="reopen" data-id="${t.id}">Undo · mark as pending</button>`
    : `<button class="btn primary sm done-btn" data-act="complete" data-id="${t.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Mark complete</button>`;
  return `<div class="status">${chip}${when}${btn}</div>`;
}
function renderTasks() {
  const list = taskList(); renderKpis(list);
  let rows = list;
  if (S.status === "pending") rows = list.filter(t => !isDone(t) && !isOverdue(t));
  else if (S.status === "overdue") rows = list.filter(isOverdue);
  else if (S.status === "assigned") rows = list.filter(t => t.kind === "assigned");
  else if (S.status === "ontime" || S.status === "delayed") rows = list.filter(t => t.status === S.status);
  else if (S.status === "unreviewed") rows = list.filter(needsReview);
  const body = $("#taskBody");
  if (!rows.length) { body.innerHTML = `<tr><td colspan="5"><div class="empty-state"><b>No tasks for this ${S.range}</b>Recurring tasks appear automatically, and assigned tasks show here until they’re completed.</div></td></tr>`; return; }
  body.innerHTML = rows.map(t => {
    const p = P(t.member), upd = canUpdate(t.member), mng = canManage(t.member) && t.member !== S.me, r = rev(t.id);
    const freq = t.freq ? ` <span class="cat">${t.recId ? "↻ " : ""}${t.freq === "daily" ? "Daily" : t.freq === "weekly" ? "Weekly" : "Monthly"}${t.due && t.due !== t.date ? ` · due ${fmtDate(t.due)}` : ""}</span>` : "";
    const canDel = canManage(t.member) && (t.member !== S.me || S.isAdmin) || (t.member === S.me && t.createdBy === S.me);
    const del = canDel ? `<button class="btn ghost sm" data-act="del" data-id="${t.id}">${S.confirmDel === t.id ? "Confirm" : "Delete"}</button>` : "";
    const from = t.kind === "assigned" ? `<span class="cat assigned">Assigned${t.createdBy && t.createdBy !== t.member ? " by " + esc(P(t.createdBy).name.split(" ")[0]) : ""}</span>` : "";
    return `<tr class="${isDone(t) ? "is-done" : ""}">
      <td>${personCell(p.name, p.role || LEVELS[p.type]?.label || "")}</td>
      <td>${mng ? `<textarea class="titleEdit" data-f="title" data-id="${t.id}" rows="2" maxlength="300">${esc(t.title)}</textarea>` : `<div class="ttl">${esc(t.title)}</div>`}
        <div class="meta"><span class="cat when">${fmtDate(t.date)}</span>${from}<span class="cat">${esc(t.category || "Other")}</span>${freq}${del}</div></td>
      <td>${statusCell(t, upd)}</td>
      <td>${upd ? `<textarea data-f="reason" data-id="${t.id}" rows="2" maxlength="800" placeholder="${t.status === "delayed" || isOverdue(t) ? "Why was it late? (required for late tasks)" : "Result, blockers or notes"}">${esc(t.reason || "")}</textarea>` : `<div class="ro ${t.reason ? "" : "empty"}">${t.reason ? esc(t.reason) : "No note"}</div>`}</td>
      <td>${mng ? `<div class="review"><label class="rate"><input type="number" min="1" max="10" step="0.5" data-r="rating" data-id="${t.id}" value="${r.rating ?? ""}" placeholder="–"><span>/ 10</span></label><textarea data-r="comment" data-id="${t.id}" rows="2" maxlength="600" placeholder="Your comment">${esc(r.comment || "")}</textarea></div>`
        : `<div class="review"><div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not reviewed yet"}</div></div>`}</td></tr>`;
  }).join("");
}
$("#taskBody").addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b) return; const id = b.dataset.id, t = S.tasks.get(id) || S.openTasks.get(id); if (!t) return;
  if (b.dataset.act === "complete" && canUpdate(t.member)) {
    const lateMs = Date.now() - new Date(dueAt(t)).getTime(), late = lateMs > 60000;
    const upd = { status: late ? "delayed" : "ontime", completedAt: now(), lateMins: late ? Math.round(lateMs / 60000) : null, delayDays: late ? Math.ceil(lateMs / 86400000) : null, updatedAt: now() };
    if (t.kind === "assigned") upd.open = false;
    try { await guard(updateDoc(doc(db, "tasks", id), upd)); toast(late ? "Marked complete, " + lateText(upd.lateMins) + " late. Please add the reason." : "Marked complete on time."); } catch (err) {}
  } else if (b.dataset.act === "reopen" && canUpdate(t.member)) {
    const upd = { status: "pending", completedAt: null, lateMins: null, delayDays: null, updatedAt: now() };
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
  } else if (el.dataset.r && canManage(t.member)) {
    const f = el.dataset.r, r = rev(id), v = f === "rating" ? cleanRating(el.value) : el.value.trim();
    try { await guard(setDoc(doc(db, "reviews", id), { ...r, kind: "task", [f]: v, member: t.member, manager: P(t.member).manager ?? null, q: t.q || qOf(t.date), month: t.date.slice(0, 7), date: t.date, by: S.me, updatedAt: now() })); } catch (err) {}
  }
});
$("#addForm").addEventListener("submit", async e => {
  e.preventDefault(); const title = $("#aTitle").value.trim(), due = $("#aDate").value, m = $("#aMember").value, dueTime = $("#aTime").value || null; if (!title || !due || !m) return;
  const today = todayISO(), date = due < today ? due : today;
  $("#aSubmit").disabled = true;
  try { await guard(addDoc(collection(db, "tasks"), { kind: "assigned", open: true, date, due, dueTime, month: date.slice(0, 7), q: qOf(date), member: m, manager: P(m).manager ?? null, title, category: $("#aCat").value,
      status: "pending", reason: "", delayDays: null, lateMins: null, completedAt: null, createdBy: S.me, createdAt: now(), updatedAt: now() }));
    $("#aTitle").value = ""; $("#aTime").value = ""; toast((m === S.me ? "Task added" : "Task assigned to " + P(m).name) + ", due " + fmtDate(due) + (dueTime ? " at " + fmtTime(dueTime) : "") + "."); } catch (err) {}
  $("#aSubmit").disabled = false;
});

/* ---------------- recurring view ---------------- */
function repeatsLabel(r) { return r.freq === "daily" ? "Every working day" : r.freq === "weekly" ? `Weekly on ${DAYS_LONG[r.weekday ?? 1]}` : `Monthly on the ${ordinal(r.dom || 1)}`; }
const canEditTpl = r => S.isAdmin || (r.scope === "person" && P(r.member).manager === S.me);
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
      <td><button class="toggle ${on ? "on" : ""}" data-ttoggle="${r.id}" ${can ? "" : "disabled"}>${on ? "Active" : "Paused"}</button></td>
      <td>${can ? `<button class="btn ghost sm" data-tdel="${r.id}">${S.confirmDel === "r:" + r.id ? "Confirm" : "Delete"}</button>` : ""}</td></tr>`;
  }).join("") : `<tr><td colspan="6"><div class="empty-state"><b>No recurring tasks here yet</b></div></td></tr>`;
}
function syncRForm() { const f = $("#rFreq").value; $("#rWeekdayWrap").hidden = f !== "weekly"; $("#rDomWrap").hidden = f !== "monthly"; }
$("#rFreq").addEventListener("change", syncRForm);
$("#rFilter").addEventListener("change", e => { S.rFilter = e.target.value; render(); });
$("#rForm").addEventListener("submit", async e => {
  e.preventDefault(); const title = $("#rTitle").value.trim(), tgt = $("#rTarget").value; if (!title || !tgt) return;
  const [scope, val] = tgt.split(":");
  const d = { scope, title, category: $("#rCat").value, freq: $("#rFreq").value, weekday: +$("#rWeekday").value, dom: Math.min(31, Math.max(1, Math.round(+$("#rDom").value || 1))), start: $("#rStart").value || todayISO(), active: true, createdBy: S.me, createdAt: now(), updatedAt: now() };
  if (scope === "role") Object.assign(d, { role: val, member: null, manager: null }); else Object.assign(d, { role: null, member: val, manager: P(val).manager ?? null });
  $("#rSubmit").disabled = true;
  try { await guard(addDoc(collection(db, "recurring"), d)); $("#rTitle").value = ""; toast("Recurring task added. It appears on the daily list from " + fmtDate(d.start) + "."); } catch (err) {}
  $("#rSubmit").disabled = false;
});
$("#rBody").addEventListener("change", async e => {
  const id = e.target.dataset.tid; if (!id) return; const r = S.recurring.get(id), v = e.target.value.trim(); if (!r || !v || v === r.title) return;
  try { await guard(updateDoc(doc(db, "recurring", id), { title: v, updatedAt: now() })); toast("Updated. New tasks use this wording."); } catch (err) {}
});
$("#rBody").addEventListener("click", async e => {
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
  $("#mBody").innerHTML = items.map((it, i) => `<tr>${["name", "target", "actual", "note"].map(f => `<td>${can ? `<input type="text" data-mi="${i}" data-mf="${f}" value="${esc(it[f])}" maxlength="${f === "note" ? 300 : 80}">` : esc(it[f] || "–")}</td>`).join("")}
    <td>${can ? `<button class="btn ghost sm" data-mdel="${i}" aria-label="Remove">✕</button>` : ""}</td></tr>`).join("") + (!saved ? `<tr><td colspan="5" class="hint">Suggested metrics for this role. They save as soon as someone enters a value.</td></tr>` : "");
  const rid = "m_" + mId(S.mMember, S.mMonth), r = S.reviews.get(rid) || {}, rv = canManage(S.mMember) && S.mMember !== S.me;
  $("#mReview").innerHTML = `<h2>Month review</h2>` + (rv
    ? `<label class="field"><span>Rating (out of 10)</span><input type="number" min="1" max="10" step="0.5" data-rf="rating" value="${r.rating ?? ""}"></label><label class="field"><span>Comment</span><textarea data-rf="comment" rows="4" maxlength="800">${esc(r.comment || "")}</textarea></label>`
    : `<div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not reviewed yet"}</div>`);
}
async function saveMetrics(items) {
  try { await guard(setDoc(doc(db, "metrics", mId(S.mMember, S.mMonth)), { member: S.mMember, manager: P(S.mMember).manager ?? null, month: S.mMonth, q: qOf(S.mMonth + "-01"), items, updatedAt: now() })); } catch (e) {}
}
$("#mMember").addEventListener("change", e => { S.mMember = e.target.value; render(); });
$("#mMonth").addEventListener("change", e => { if (e.target.value) { S.mMonth = e.target.value; syncSubs(); render(); } });
$("#mBody").addEventListener("change", e => { const el = e.target; if (el.dataset.mi == null) return; const copy = metricItems().items.map(i => ({ ...i })); const i = +el.dataset.mi; if ((copy[i][el.dataset.mf] || "") === el.value.trim()) return; copy[i][el.dataset.mf] = el.value.trim(); saveMetrics(copy); });
$("#mBody").addEventListener("click", e => { const b = e.target.closest("[data-mdel]"); if (b) saveMetrics(metricItems().items.filter((_, i) => i !== +b.dataset.mdel)); });
$("#mAdd").addEventListener("click", () => saveMetrics([...metricItems().items, { name: "New metric", target: "", actual: "", note: "" }]));
$("#mReview").addEventListener("change", async e => {
  const f = e.target.dataset.rf; if (!f) return; const rid = "m_" + mId(S.mMember, S.mMonth), r = S.reviews.get(rid) || {};
  const v = f === "rating" ? cleanRating(e.target.value) : e.target.value.trim();
  try { await guard(setDoc(doc(db, "reviews", rid), { ...r, kind: "month", [f]: v, member: S.mMember, manager: P(S.mMember).manager ?? null, month: S.mMonth, q: qOf(S.mMonth + "-01"), by: S.me, updatedAt: now() })); } catch (err) {}
});

/* ---------------- quarter view ---------------- */
function memberQuarter(k) {
  const ms = new Set(qMonths(S.qSel));
  const tasks = [...S.tasks.entries()].map(([id, t]) => ({ id, ...t })).filter(t => t.member === k && ms.has(t.date.slice(0, 7)) && t.date <= todayISO());
  const on = tasks.filter(t => t.status === "ontime").length, del = tasks.filter(t => t.status === "delayed").length, over = tasks.filter(isOverdue).length;
  const rs = tasks.map(t => rev(t.id).rating).filter(r => typeof r === "number");
  const mr = [...ms].map(mo => (S.reviews.get("m_" + k + "_" + mo) || {}).rating).filter(r => typeof r === "number");
  return { tasks, on, del, over, avg: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null, mavg: mr.length ? mr.reduce((a, b) => a + b, 0) / mr.length : null };
}
function renderQuarter() {
  const cur = qOf(todayISO()), opts = []; let [y, n] = [+cur.slice(0, 4), +cur.slice(-1)];
  for (let i = 0; i < 6; i++) { opts.push(y + "-Q" + n); n--; if (!n) { n = 4; y--; } }
  $("#qSel").innerHTML = opts.map(q => `<option value="${q}" ${q === S.qSel ? "selected" : ""}>${q.replace("-", " ")}</option>`).join("");
  const keys = taskKeys().filter(k => P(k).type !== "head");
  $("#qCards").innerHTML = keys.map(k => { const s = memberQuarter(k), done = s.on + s.del, p = P(k);
    return `<button class="qcard" data-q="${k}" aria-pressed="${S.qMember === k}">${personCell(p.name, p.role || LEVELS[p.type]?.label || "")}
      <div class="bar">${done ? `<i class="g" style="width:${s.on / done * 100}%"></i><i class="r" style="width:${s.del / done * 100}%"></i>` : ""}</div>
      <div class="qstats"><div><b>${s.tasks.length}</b><span>Tasks</span></div><div><b>${done ? Math.round(s.on / done * 100) + "%" : "–"}</b><span>On time</span></div><div><b>${s.del}</b><span>Delayed</span></div>
      <div><b>${s.over}</b><span>Overdue</span></div><div><b>${s.avg != null ? s.avg.toFixed(1) : "–"}</b><span>Task avg</span></div><div><b>${s.mavg != null ? s.mavg.toFixed(1) : "–"}</b><span>Metric avg</span></div></div></button>`; }).join("");
  const d = $("#qDetail"); if (!S.qMember || !keys.includes(S.qMember)) { d.innerHTML = ""; return; }
  const k = S.qMember, p = P(k), s = memberQuarter(k), rid = "q_" + k + "_" + S.qSel, r = S.reviews.get(rid) || {}, rv = canManage(k) && k !== S.me;
  const delayed = s.tasks.filter(t => t.status === "delayed" || isOverdue(t)).sort((a, b) => a.date.localeCompare(b.date));
  const months = qMonths(S.qSel).map(mo => { const m = S.metrics.get(mId(k, mo)), mr = S.reviews.get("m_" + k + "_" + mo) || {}; const items = (m && m.items || []).filter(i => i.target || i.actual);
    return `<h3>${monthName(mo)}${typeof mr.rating === "number" ? ` <span class="hint">· rated ${mr.rating}/10</span>` : ""}</h3>${items.length ? `<div class="scrollx"><table style="min-width:520px"><thead><tr><th>Metric</th><th>Target</th><th>Actual</th><th>Note</th></tr></thead><tbody>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.target)}</td><td>${esc(i.actual)}</td><td>${esc(i.note)}</td></tr>`).join("")}</tbody></table></div>` : `<span class="hint">No metrics entered.</span>`}${mr.comment ? `<div class="ro">${esc(mr.comment)}</div>` : ""}`; }).join("");
  d.innerHTML = `<div class="grid2"><div class="card"><h2>${esc(p.name)} · ${S.qSel.replace("-", " ")}</h2><h3>Delayed or missed tasks (${delayed.length})</h3>
    ${delayed.length ? `<ul class="list">${delayed.slice(0, 200).map(t => `<li>${esc(t.title)}<small>${fmtDate(t.date)} · ${t.status === "delayed" ? "Delayed" : "Overdue"}${t.reason ? " · " + esc(t.reason) : " · no reason given"}</small></li>`).join("")}</ul>` : `<span class="hint">None this quarter.</span>`}${months}</div>
    <div class="card live"><h2>Quarter appraisal note</h2>${rv
      ? `<label class="field"><span>Overall rating</span><input type="number" min="1" max="10" step="0.1" data-qf="rating" value="${r.rating ?? ""}"></label><label class="field"><span>Appraisal comment</span><textarea data-qf="comment" rows="6" maxlength="1500">${esc(r.comment || "")}</textarea></label><button class="btn" id="qCopy">Copy comment</button>`
      : `<div><span class="rbig">${typeof r.rating === "number" ? r.rating : "–"}</span> <span class="hint">/ 10</span></div><div class="ro ${r.comment ? "" : "empty"}">${r.comment ? esc(r.comment) : "Not written yet"}</div>`}</div></div>`;
}
$("#qSel").addEventListener("change", e => { S.qSel = e.target.value; syncSubs(); render(); });
$("#qCards").addEventListener("click", e => { const c = e.target.closest(".qcard"); if (c) { S.qMember = S.qMember === c.dataset.q ? null : c.dataset.q; render(); } });
$("#qDetail").addEventListener("change", async e => {
  const f = e.target.dataset.qf; if (!f) return; const k = S.qMember, rid = "q_" + k + "_" + S.qSel, r = S.reviews.get(rid) || {};
  const v = f === "rating" ? cleanRating(e.target.value) : e.target.value.trim();
  try { await guard(setDoc(doc(db, "reviews", rid), { ...r, kind: "quarter", [f]: v, member: k, manager: P(k).manager ?? null, q: S.qSel, by: S.me, updatedAt: now() })); } catch (err) {}
});
$("#qDetail").addEventListener("click", async e => { if (!e.target.closest("#qCopy")) return; const ta = $("#qDetail textarea"); try { await navigator.clipboard.writeText(ta.value); toast("Copied."); } catch (err) { ta.select(); } });

/* ---------------- team view (admin) ---------------- */
function renderTeam() {
  const keys = sortedKeys([...S.people.keys()]);
  const mgrOpts = sel => `<option value="">— nobody —</option>` + keys.map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(P(k).name)}</option>`).join("");
  $("#pBody").innerHTML = keys.map(k => { const p = P(k);
    return `<tr><td>${personCell(p.name, p.active === false ? "Inactive" : "")}</td>
      <td><select data-pk="${k}" data-pf="type">${Object.entries(LEVELS).map(([v, l]) => `<option value="${v}" ${v === p.type ? "selected" : ""}>${esc(l.label)}</option>`).join("")}</select></td>
      <td><select data-pk="${k}" data-pf="manager">${mgrOpts(p.manager)}</select></td>
      <td><input type="text" data-pk="${k}" data-pf="email" value="${esc(p.email || "")}" placeholder="name@company.com" maxlength="120"></td>
      <td class="row">${p.email ? `<button class="btn sm" data-login="${k}">Create login / resend</button>` : ""}<button class="btn ghost sm" data-active="${k}">${p.active === false ? "Reactivate" : "Deactivate"}</button></td></tr>`; }).join("");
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
    } else if (f === "manager") {
      await updateDoc(doc(db, "people", k), { manager: v || null }); await reassignManager(k, v || null); toast("Reporting line updated.");
    } else { await updateDoc(doc(db, "people", k), { [f]: v, role: LEVELS[v]?.label || v }); }
  } catch (err) { toast("Couldn't save: " + err.message); }
});
/* When someone moves team, existing records follow so the new manager can see them. */
async function reassignManager(k, mgr) {
  for (const coll of ["tasks", "reviews", "metrics", "gen", "recurring"]) {
    const snap = await getDocs(query(collection(db, coll), where("member", "==", k)));
    let batch = writeBatch(db), n = 0;
    for (const d of snap.docs) { batch.update(d.ref, { manager: mgr }); if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); } }
    if (n % 400) await batch.commit();
  }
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
  try { await setDoc(doc(db, "people", key), { name, type, role: LEVELS[type].label, manager: $("#pMgr").value || null, email: "", admin: false, active: true, order: S.people.size + 1 }); $("#pName").value = ""; toast(name + " added. Now enter their email."); }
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

/* ---------------- preview as another person (admin only) ---------------- */
function resetDataSubs() {
  [S.taskSubs, S.rSubs, S.mSubs, S.openSubs].forEach(m => { m.forEach(s => s.unsub()); m.clear(); });
  S.tasks.clear(); S.reviews.clear(); S.metrics.clear(); S.openTasks.clear();
}
function setPreview(k) {
  const real = S.realMe || S.me;
  S.realMe = real; S.me = k; S.preview = k !== real;
  if (!S.preview) S.realMe = null;
  S.isAdmin = !!P(S.me).admin; $("#teamTab").hidden = !S.isAdmin; if (S.tab === "team" && !S.isAdmin) S.tab = "tasks";
  S.member = "all"; S.mMember = S.me; S.qMember = null;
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
  const addable = S.isAdmin ? vis.filter(k => k !== S.me) : reportsOf(S.me);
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
const editing = () => { const a = document.activeElement; return a && a.matches && a.matches("textarea,input[type=text],input[type=number]") && a.closest(".live,#taskBody,#mBody,#rBody,#pBody,#qDetail,#mReview"); };
document.addEventListener("focusout", () => setTimeout(() => { if (pending && !editing()) { pending = false; render(); } }, 0));
function render() {
  if (!S.loaded.people) return;
  if (editing()) { pending = true; return; }
  document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  ["tasks", "recurring", "metrics", "quarter", "team"].forEach(t => $("#v-" + t).hidden = S.tab !== t);
  $("#dateIn").value = S.date; $("#mMonth").value = S.mMonth;
  document.querySelectorAll("#rangeSeg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.range === S.range));
  if (S.tab === "tasks") renderTasks(); else if (S.tab === "recurring") renderRecurring(); else if (S.tab === "metrics") renderMetrics(); else if (S.tab === "quarter") renderQuarter(); else if (S.isAdmin) renderTeam();
  if (!S.preview) document.querySelectorAll("#addForm :is(input,select), #rForm :is(input,select), #mAdd").forEach(el => el.disabled = false);
  if (S.preview) document.querySelectorAll("#taskBody :is(input,textarea,button), #rBody :is(input,textarea,button), #mBody :is(input,button), #mReview :is(input,textarea), #qDetail :is(input,textarea), #addForm :is(input,select,button), #rForm :is(input,select,button), #workdays button, #mAdd").forEach(el => el.disabled = true);
}
