'use strict';
/* 競馬ウィンドウ 画面側。投票の入力・購入は一切しない（即PATの画面を並べるだけ）。 */

const VENUES = {
  '01': '札幌', '02': '函館', '03': '福島', '04': '新潟', '05': '東京',
  '06': '中山', '07': '中京', '08': '京都', '09': '阪神', '10': '小倉',
};
const IPAT_HOME = 'https://www.ipat.jra.go.jp/';
const CLAUDE_HOME = 'https://claude.ai/recents';
const VIDEO_HOME = 'https://www.youtube.com/';
const DEADLINE_BEFORE_POST_MS = 60 * 1000; // 即PATの締切＝発走1分前
const WARN_MS = 5 * 60 * 1000;
const DANGER_MS = 2 * 60 * 1000;
const AUTO_REFRESH_MS = 10 * 60 * 1000;

const LS_KEY = 'kw.state.v1';
const DEFAULTS = {
  layoutVer: 2,
  left: 480,
  right: 820,
  videoH: 330,
  videoFolded: false,
  tabs: [
    { id: 't1', label: '予想ノート', url: CLAUDE_HOME },
    { id: 't2', label: 'Claude', url: CLAUDE_HOME },
  ],
  activeTab: 't1',
  videoUrl: VIDEO_HOME,
  favs: [],
  beep: true,
  hideDone: false,
  manual: {},
  zoom: { claude: 1, ipat: 1 },
};

const $ = (id) => document.getElementById(id);

// ---------- 設定の保存 ----------
function loadState() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (_e) { saved = {}; }
  const st = Object.assign({}, JSON.parse(JSON.stringify(DEFAULTS)), saved);
  st.zoom = Object.assign({}, DEFAULTS.zoom, saved.zoom || {});
  if (saved.layoutVer !== 2) {
    // 枠の並びを変えたので、幅と高さは新しい初期値に戻す
    st.left = DEFAULTS.left;
    st.right = DEFAULTS.right;
    st.videoH = DEFAULTS.videoH;
    st.layoutVer = 2;
  }
  if (!Array.isArray(st.tabs) || !st.tabs.length) st.tabs = JSON.parse(JSON.stringify(DEFAULTS.tabs));
  if (!st.tabs.some((t) => t.id === st.activeTab)) st.activeTab = st.tabs[0].id;
  if (!Array.isArray(st.favs)) st.favs = [];
  if (!st.manual || typeof st.manual !== 'object') st.manual = {};
  return st;
}
const state = loadState();
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (_e) { /* 保存できなくても動かす */ }
  }, 200);
}

// ---------- 共通：URLの扱い ----------
function normalizeUrl(text) {
  let s = String(text || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch (_e) { return null; }
}
function isLoginLike(url) {
  return /\/(login|logout|oauth|auth|signin|sso|magic-link|verify)/i.test(url) || /accounts\.google\.com/i.test(url);
}

// ---------- 共通：埋め込み画面 ----------
function makeWebview(partition, url) {
  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('src', url);
  wv._ready = false;
  wv.addEventListener('dom-ready', () => { wv._ready = true; });
  return wv;
}
function safe(wv, fn) {
  if (!wv || !wv._ready) return undefined;
  try { return fn(wv); } catch (_e) { return undefined; }
}
function attachErrorBox(container, wv) {
  const box = document.createElement('div');
  box.className = 'err';
  box.hidden = true;
  container.appendChild(box);
  wv.addEventListener('did-fail-load', (e) => {
    if (!e.isMainFrame || e.errorCode === -3) return; // -3 は読み込みの中断（移動時に普通に起きる）
    box.textContent = `このページを表示できませんでした（${e.errorDescription || e.errorCode}）。\n⟳ で読み込み直すか、URLを確かめてください。`;
    box.hidden = false;
  });
  wv.addEventListener('did-start-loading', () => { box.hidden = true; });
  return box;
}

// ---------- 仕切りのドラッグ ----------
function setLayoutVars() {
  const root = document.documentElement.style;
  root.setProperty('--left', state.left + 'px');
  root.setProperty('--right', state.right + 'px');
  root.setProperty('--videoh', state.videoH + 'px');
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function startDrag(kind, onMove) {
  const veil = $('veil');
  veil.className = kind;
  veil.hidden = false;
  const move = (e) => onMove(e);
  const up = () => {
    veil.hidden = true;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    save();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}
function setupSplitters() {
  $('split1').addEventListener('mousedown', (e) => {
    e.preventDefault();
    startDrag('col', (ev) => {
      state.left = clamp(ev.clientX, 300, 900);
      setLayoutVars();
    });
  });
  $('split2').addEventListener('mousedown', (e) => {
    e.preventDefault();
    startDrag('col', (ev) => {
      const max = Math.max(360, window.innerWidth - state.left - 320);
      state.right = clamp(window.innerWidth - ev.clientX, 360, max);
      setLayoutVars();
    });
  });
  $('split3').addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (state.videoFolded) return;
    startDrag('rowr', (ev) => {
      state.videoH = clamp(ev.clientY, 140, window.innerHeight - 260);
      setLayoutVars();
    });
  });
  window.addEventListener('resize', () => {
    const max = Math.max(360, window.innerWidth - state.left - 320);
    if (state.right > max) { state.right = max; setLayoutVars(); }
  });
}

// ---------- 左：レース一覧と残り時間 ----------
let races = [];          // {id, venue, r, name, time, post, deadline, el, remEl, cls, fired5, fired2}
let raceYmd = '';
let lastOrderSig = '';
let lastTryAt = 0;

function pad2(n) { return String(n).padStart(2, '0'); }
function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
}
function ymdToInput(ymd) { return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`; }
function inputToYmd(v) { return String(v || '').replace(/-/g, ''); }

function buildRace(row, ymd) {
  const [h, m] = row.time.split(':').map(Number);
  const post = new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8), h, m, 0, 0).getTime();
  return {
    id: row.id, venue: row.venue, r: row.r, name: row.name || '', time: row.time,
    post, deadline: post - DEADLINE_BEFORE_POST_MS,
  };
}
function rowsFromFetch(list) {
  const out = [];
  for (const x of list || []) {
    if (!x || !/^\d{12}$/.test(x.id) || !/^\d{2}:\d{2}$/.test(x.time)) continue;
    const venue = VENUES[x.id.slice(4, 6)];
    if (!venue) continue;
    out.push({ id: x.id, venue, r: parseInt(x.id.slice(10, 12), 10), time: x.time, name: x.name || '' });
  }
  return out;
}
function parseManual(text) {
  const rows = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    const s = line.replace(/　/g, ' ').trim();
    if (!s) return;
    const m = s.match(/^(\S+?)\s*(\d{1,2})\s*[RrＲ]?\s+(\d{1,2})[:：](\d{2})\s*(.*)$/);
    if (!m || +m[3] > 23 || +m[4] > 59) { bad.push(i + 1); return; }
    rows.push({
      id: `m-${m[1]}-${m[2]}`, venue: m[1], r: parseInt(m[2], 10),
      time: `${pad2(+m[3])}:${m[4]}`, name: m[5] || '',
    });
  });
  return { rows, bad };
}
function manualText(rows) {
  return rows.map((x) => `${x.venue} ${x.r}R ${x.time} ${x.name || ''}`.trim()).join('\n');
}

function setRaces(rows, ymd) {
  const now = Date.now();
  const prev = new Map(races.map((x) => [x.id, x]));
  races = rows.map((row) => {
    const x = buildRace(row, ymd);
    const old = raceYmd === ymd ? prev.get(x.id) : null;
    const left = x.deadline - now;
    // 起動時や取り直し時に、すでに過ぎた分の音は鳴らさない
    x.fired5 = old && old.deadline === x.deadline ? old.fired5 : left <= WARN_MS;
    x.fired2 = old && old.deadline === x.deadline ? old.fired2 : left <= DANGER_MS;
    return x;
  });
  raceYmd = ymd;
  renderRaceRows();
  ensureVenueTabs();
  tick();
}

function renderRaceRows() {
  const list = $('raceList');
  list.textContent = '';
  for (const x of races) {
    const el = document.createElement('div');
    el.className = 'race';
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = `${x.venue} ${x.r}R`;
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = x.name;
    const rem = document.createElement('div');
    rem.className = 'rem';
    const post = document.createElement('div');
    post.className = 'post';
    post.textContent = `発走 ${x.time}　締切 ${fmtClock(x.deadline)}`;
    el.append(who, name, rem, post);
    el.title = 'クリックで、名前にこの競馬場が入ったタブを開きます';
    el.addEventListener('click', () => activateVenueTab(x.venue));
    x.el = el;
    x.remEl = rem;
    x.cls = '';
  }
  lastOrderSig = '';
}

function fmtClock(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function fmtRemain(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}:${pad2(sec)}`;
}
function raceStatus(x, now) {
  if (now >= x.post) return 'started';
  if (now >= x.deadline) return 'closed';
  const left = x.deadline - now;
  if (left <= DANGER_MS) return 'danger';
  if (left <= WARN_MS) return 'warn';
  return 'open';
}

function tick() {
  const now = Date.now();
  const d = new Date(now);
  $('clock').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

  const order = { open: 0, warn: 0, danger: 0, closed: 1, started: 2 };
  let next = null;
  for (const x of races) {
    const st = raceStatus(x, now);
    if (st !== x.cls) {
      x.el.className = 'race' + (st === 'open' ? '' : ' ' + st);
      x.cls = st;
    }
    if (st === 'started') x.remEl.textContent = '発走済み';
    else if (st === 'closed') x.remEl.textContent = '締切済み';
    else x.remEl.textContent = fmtRemain(x.deadline - now);

    if (order[st] === 0 && (!next || x.deadline < next.deadline)) next = x;

    const left = x.deadline - now;
    if (!x.fired5 && left <= WARN_MS && left > 0) { x.fired5 = true; beep(1); }
    if (!x.fired2 && left <= DANGER_MS && left > 0) { x.fired2 = true; beep(2); }
  }

  // 並び順：締切の近い順 → 締切済み → 発走済み
  const sorted = races
    .filter((x) => !(state.hideDone && x.cls === 'started'))
    .sort((a, b) => (order[a.cls] - order[b.cls]) || (a.deadline - b.deadline) || (a.r - b.r));
  const sig = sorted.map((x) => x.id).join(',');
  if (sig !== lastOrderSig) {
    const list = $('raceList');
    list.textContent = '';
    if (!sorted.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = races.length ? '表示するレースがありません。' : 'この日のレースがまだありません。「更新」か「手入力」を使ってください。';
      list.appendChild(e);
    } else {
      for (const x of sorted) list.appendChild(x.el);
    }
    lastOrderSig = sig;
  }

  const box = $('next');
  if (next) {
    $('nRace').textContent = `${next.venue} ${next.r}R　${next.name}`;
    $('nTime').textContent = fmtRemain(next.deadline - now);
    $('nSub').textContent = `締切 ${fmtClock(next.deadline)}（発走 ${next.time}）`;
    box.className = 'next' + (next.cls === 'warn' ? ' warn' : next.cls === 'danger' ? ' danger' : '');
  } else {
    $('nRace').textContent = races.length ? '本日の発売は終わりました' : '—';
    $('nTime').textContent = '--:--';
    $('nSub').textContent = '';
    box.className = 'next';
  }
}

let audioCtx = null;
function beep(kind) {
  if (!state.beep) return;
  try {
    audioCtx = audioCtx || new AudioContext();
    const count = kind === 2 ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const t0 = audioCtx.currentTime + i * 0.22;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = kind === 2 ? 1320 : 880;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    }
  } catch (_e) { /* 音が出せなくても続ける */ }
}

let loading = false;
async function loadRaces(ymd, opts) {
  const o = opts || {};
  const msg = $('raceMsg');
  if (state.manual[ymd] && state.manual[ymd].length) {
    setRaces(state.manual[ymd], ymd);
    msg.textContent = '手入力の時刻で固定しています（「手入力」→「自動取得に戻す」で解除）。';
    return;
  }
  if (loading) return;
  loading = true;
  lastTryAt = Date.now();
  if (!o.quiet) msg.textContent = '発走時刻を取得しています…';
  try {
    const res = await window.keiba.fetchRaces(ymd);
    const rows = res && res.ok ? rowsFromFetch(res.rows) : [];
    if (inputToYmd($('date').value) !== ymd) return; // 待っている間に日付を変えた
    if (rows.length) {
      setRaces(rows, ymd);
      msg.textContent = '';
    } else if (raceYmd === ymd && races.length) {
      msg.textContent = '発走時刻を取り直せませんでした。前に取った時刻のまま表示しています。';
    } else {
      setRaces([], ymd);
      msg.textContent = res && res.ok
        ? 'この日のレースが見つかりませんでした。開催日か確かめるか、「手入力」を使ってください。'
        : `発走時刻を取得できませんでした（${(res && res.error) || '不明'}）。「更新」をもう一度押すか、「手入力」を使ってください。`;
    }
  } catch (err) {
    msg.textContent = `発走時刻を取得できませんでした（${err && err.message ? err.message : err}）。`;
  } finally {
    loading = false;
  }
}

function setupRaces() {
  const date = $('date');
  date.value = ymdToInput(todayYmd());
  date.addEventListener('change', () => {
    const ymd = inputToYmd(date.value);
    if (/^\d{8}$/.test(ymd)) loadRaces(ymd);
  });
  $('btnRefresh').addEventListener('click', () => loadRaces(inputToYmd(date.value)));

  $('chkBeep').checked = !!state.beep;
  $('chkBeep').addEventListener('change', (e) => { state.beep = e.target.checked; save(); if (state.beep) beep(1); });
  $('chkHide').checked = !!state.hideDone;
  $('chkHide').addEventListener('change', (e) => { state.hideDone = e.target.checked; save(); lastOrderSig = ''; tick(); });

  // 手入力
  const editor = $('editor');
  $('btnEdit').addEventListener('click', () => {
    $('edText').value = manualText(races);
    $('edMsg').textContent = '';
    editor.hidden = false;
  });
  $('edClose').addEventListener('click', () => { editor.hidden = true; });
  $('edSave').addEventListener('click', () => {
    const ymd = inputToYmd(date.value);
    const { rows, bad } = parseManual($('edText').value);
    if (bad.length) { $('edMsg').textContent = `読めない行があります：${bad.join('、')}行目`; return; }
    if (!rows.length) { $('edMsg').textContent = '1行もありません。'; return; }
    state.manual = { [ymd]: rows }; // 残すのは1日分だけ
    save();
    editor.hidden = true;
    loadRaces(ymd);
  });
  $('edAuto').addEventListener('click', () => {
    state.manual = {};
    save();
    editor.hidden = true;
    loadRaces(inputToYmd(date.value));
  });

  setInterval(tick, 250);
  let shownToday = todayYmd();
  setInterval(() => {
    const ymd = inputToYmd(date.value);
    const today = todayYmd();
    // 日付が変わったら、前日を表示したままのときだけ今日に切り替える
    if (today !== shownToday) {
      const follow = ymd === shownToday;
      shownToday = today;
      if (follow) {
        date.value = ymdToInput(today);
        loadRaces(today);
        return;
      }
    }
    // 自動取得のときは10分ごとに取り直す（発走時刻の変更に追従）。失敗しても10分は空ける
    if (ymd === today && !state.manual[ymd] && Date.now() - lastTryAt > AUTO_REFRESH_MS) {
      loadRaces(ymd, { quiet: true });
    }
  }, 30 * 1000);

  loadRaces(todayYmd());
}

// ---------- 中央：Claudeのタブ ----------
const tabViews = new Map(); // id -> webview
function activeTab() { return state.tabs.find((t) => t.id === state.activeTab) || state.tabs[0]; }
function newTabId() { return 't' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36); }

function renderTabs() {
  const bar = $('tabbar');
  bar.textContent = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeTab ? ' active' : '');
    el.title = 'ダブルクリックで名前を変える';
    const label = document.createElement('span');
    label.textContent = t.label;
    el.appendChild(label);
    if (state.tabs.length > 1) {
      const x = document.createElement('span');
      x.className = 'x';
      x.textContent = '×';
      x.title = 'このタブを閉じる';
      x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t.id); });
      el.appendChild(x);
    }
    el.addEventListener('click', () => activateTab(t.id));
    el.addEventListener('dblclick', () => renameTab(t, el, label));
    bar.appendChild(el);
  }
  const add = document.createElement('button');
  add.className = 'tabadd';
  add.textContent = '＋';
  add.title = 'タブを足す';
  add.addEventListener('click', () => {
    const t = { id: newTabId(), label: '新しいタブ', url: CLAUDE_HOME };
    state.tabs.push(t);
    save();
    activateTab(t.id);
  });
  bar.appendChild(add);
}
function renameTab(t, el, label) {
  const input = document.createElement('input');
  input.value = t.label;
  el.replaceChild(input, label);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) {
      const v = input.value.trim();
      if (v) t.label = v.slice(0, 20);
      save();
    }
    renderTabs();
  };
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}
function ensureTabView(t) {
  let wv = tabViews.get(t.id);
  if (wv) return wv;
  wv = makeWebview('persist:claude', t.url || CLAUDE_HOME);
  wv.className = 'off';
  $('cViews').appendChild(wv);
  attachErrorBox($('cViews'), wv);
  const onNav = (e) => {
    if (e.isMainFrame === false) return;
    const url = e.url || '';
    if (/^https:\/\//.test(url) && !isLoginLike(url)) { t.url = url; save(); }
    if (t.id === state.activeTab) $('cUrl').value = url;
  };
  wv.addEventListener('did-navigate', onNav);
  wv.addEventListener('did-navigate-in-page', onNav);
  wv.addEventListener('dom-ready', () => { safe(wv, (w) => w.setZoomFactor(state.zoom.claude)); });
  tabViews.set(t.id, wv);
  return wv;
}
function activateTab(id) {
  const t = state.tabs.find((x) => x.id === id);
  if (!t) return;
  state.activeTab = id;
  save();
  const wv = ensureTabView(t);
  for (const [tid, v] of tabViews) v.className = tid === id ? 'on' : 'off';
  $('cUrl').value = safe(wv, (w) => w.getURL()) || t.url || '';
  renderTabs();
}
function closeTab(id) {
  if (state.tabs.length <= 1) return;
  const i = state.tabs.findIndex((x) => x.id === id);
  if (i < 0) return;
  state.tabs.splice(i, 1);
  const wv = tabViews.get(id);
  if (wv) { wv.remove(); tabViews.delete(id); }
  if (state.activeTab === id) state.activeTab = state.tabs[Math.max(0, i - 1)].id;
  save();
  activateTab(state.activeTab);
}
function ensureVenueTabs() {
  // その日の競馬場ごとに、チャットを開いておくためのタブを用意する（無ければ足す）
  const venues = [...new Set(races.map((x) => x.venue))];
  let added = false;
  for (const v of venues) {
    if (!state.tabs.some((t) => t.label.includes(v))) {
      state.tabs.push({ id: newTabId(), label: v, url: CLAUDE_HOME });
      added = true;
    }
  }
  if (added) { save(); renderTabs(); }
}
function activateVenueTab(venue) {
  const t = state.tabs.find((x) => x.label.includes(venue));
  if (t) activateTab(t.id);
}
function setupCenter() {
  renderTabs();
  activateTab(state.activeTab);
  const cur = () => tabViews.get(state.activeTab);
  $('cBack').addEventListener('click', () => safe(cur(), (w) => w.canGoBack() && w.goBack()));
  $('cFwd').addEventListener('click', () => safe(cur(), (w) => w.canGoForward() && w.goForward()));
  $('cReload').addEventListener('click', () => {
    const wv = cur();
    if (wv && wv._ready) safe(wv, (w) => w.reload());
    else if (wv) wv.setAttribute('src', activeTab().url || CLAUDE_HOME);
  });
  $('cUrl').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const url = normalizeUrl($('cUrl').value);
    if (!url) return;
    const wv = cur();
    if (wv && wv._ready) safe(wv, (w) => w.loadURL(url));
    else if (wv) wv.setAttribute('src', url);
  });
  $('cUrl').addEventListener('focus', (e) => e.target.select());
  const zoom = (delta) => {
    state.zoom.claude = clamp(Math.round((state.zoom.claude + delta) * 10) / 10, 0.5, 2);
    save();
    for (const v of tabViews.values()) safe(v, (w) => w.setZoomFactor(state.zoom.claude));
  };
  $('cZoomOut').addEventListener('click', () => zoom(-0.1));
  $('cZoomIn').addEventListener('click', () => zoom(0.1));
}

// ---------- 右上：映像 ----------
let videoView = null;
let videoMuted = false;
function renderFavs() {
  const sel = $('vFavs');
  sel.textContent = '';
  const head = document.createElement('option');
  head.value = '';
  head.textContent = state.favs.length ? '登録した配信…' : '（登録なし）';
  sel.appendChild(head);
  state.favs.forEach((f, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = f.name;
    sel.appendChild(o);
  });
}
function setupVideo() {
  const start = normalizeUrl(state.videoUrl) || VIDEO_HOME;
  videoView = makeWebview('persist:video', start);
  videoView.className = 'on';
  $('vViews').appendChild(videoView);
  attachErrorBox($('vViews'), videoView);
  $('vUrl').value = start;
  const onNav = (e) => {
    if (e.isMainFrame === false) return;
    const url = e.url || '';
    $('vUrl').value = url;
    if (/^https:\/\//.test(url) && !isLoginLike(url)) { state.videoUrl = url; save(); }
  };
  videoView.addEventListener('did-navigate', onNav);
  videoView.addEventListener('did-navigate-in-page', onNav);
  videoView.addEventListener('dom-ready', () => safe(videoView, (w) => w.setAudioMuted(videoMuted)));

  const go = (url) => {
    if (videoView._ready) safe(videoView, (w) => w.loadURL(url));
    else videoView.setAttribute('src', url);
  };
  $('vUrl').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const url = normalizeUrl($('vUrl').value);
    if (url) go(url);
  });
  $('vUrl').addEventListener('focus', (e) => e.target.select());
  $('vBack').addEventListener('click', () => safe(videoView, (w) => w.canGoBack() && w.goBack()));
  $('vReload').addEventListener('click', () => safe(videoView, (w) => w.reload()));
  $('vMute').addEventListener('click', () => {
    videoMuted = !videoMuted;
    safe(videoView, (w) => w.setAudioMuted(videoMuted));
    $('vMute').textContent = videoMuted ? '🔇' : '🔊';
  });

  // 今の映像を、いつものブラウザ（ログイン済み）で開く。二重に音が出ないよう、アプリ側は消音にする
  $('vOpenExt').addEventListener('click', async () => {
    let url = safe(videoView, (w) => w.getURL());
    if (!url || !/^https:\/\//.test(url)) url = normalizeUrl($('vUrl').value);
    if (!url) return;
    const res = await window.keiba.openExternal(url);
    if (res && res.ok && !videoMuted) $('vMute').click();
  });

  renderFavs();
  $('vFavs').addEventListener('change', (e) => {
    const f = state.favs[Number(e.target.value)];
    if (e.target.value !== '' && f) go(f.url);
  });
  $('vFavAdd').addEventListener('click', () => {
    const url = safe(videoView, (w) => w.getURL());
    if (!url || !/^https:\/\//.test(url)) return;
    let name = (safe(videoView, (w) => w.getTitle()) || url).replace(/\s*-\s*YouTube\s*$/i, '').trim().slice(0, 30);
    if (!name) name = url;
    const i = state.favs.findIndex((f) => f.url === url);
    if (i >= 0) state.favs[i].name = name; else state.favs.push({ name, url });
    save();
    renderFavs();
    $('vFavs').value = String(i >= 0 ? i : state.favs.length - 1);
  });
  $('vFavDel').addEventListener('click', () => {
    const v = $('vFavs').value;
    if (v === '') return;
    state.favs.splice(Number(v), 1);
    save();
    renderFavs();
  });

  const applyFold = () => {
    $('video').classList.toggle('folded', !!state.videoFolded);
    $('vFold').textContent = state.videoFolded ? '▼' : '▲';
  };
  $('vFold').addEventListener('click', () => { state.videoFolded = !state.videoFolded; save(); applyFold(); });
  applyFold();
}

// ---------- 右下：即PAT ----------
let ipatView = null;
function setupIpat() {
  // partition 'ipat' は persist: を付けていないので、番号やログイン状態はアプリを閉じると消える
  ipatView = makeWebview('ipat', IPAT_HOME);
  ipatView.className = 'on';
  $('iViews').appendChild(ipatView);
  attachErrorBox($('iViews'), ipatView);
  ipatView.addEventListener('dom-ready', () => safe(ipatView, (w) => w.setZoomFactor(state.zoom.ipat)));
  $('iHome').addEventListener('click', () => {
    if (ipatView._ready) safe(ipatView, (w) => w.loadURL(IPAT_HOME));
    else ipatView.setAttribute('src', IPAT_HOME);
  });
  $('iBack').addEventListener('click', () => safe(ipatView, (w) => w.canGoBack() && w.goBack()));
  $('iReload').addEventListener('click', () => safe(ipatView, (w) => w.reload()));
  const zoom = (delta) => {
    state.zoom.ipat = clamp(Math.round((state.zoom.ipat + delta) * 10) / 10, 0.5, 2);
    save();
    safe(ipatView, (w) => w.setZoomFactor(state.zoom.ipat));
  };
  $('iZoomOut').addEventListener('click', () => zoom(-0.1));
  $('iZoomIn').addEventListener('click', () => zoom(0.1));

  // ---- 保存したIDの入力（暗証番号は扱わない。ログインボタンも押さない） ----
  const iMsg = (t) => { $('iMsg').textContent = t; };
  const clearCredInputs = () => { $('crInet').value = ''; $('crMember').value = ''; $('crPars').value = ''; };
  const refreshCred = async () => {
    const st = await window.keiba.credStatus();
    const has = st.items.length > 0;
    $('iFill').disabled = !has;
    iMsg(has ? '暗証番号は保存しません' : '「IDの設定」でIDを保存できます（暗証番号は保存しません）');
    $('crMsg').textContent = !st.available
      ? 'このPCでは暗号化が使えないため、保存できません。'
      : has ? `保存済み：${st.items.join('・')}` : '保存している番号はありません。';
    return st;
  };
  $('iCred').addEventListener('click', () => {
    const panel = $('credPanel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) { refreshCred(); $('crInet').focus(); } else clearCredInputs();
  });
  $('crClose').addEventListener('click', () => { clearCredInputs(); $('credPanel').hidden = true; });
  $('crSave').addEventListener('click', async () => {
    const res = await window.keiba.credSave({
      inetId: $('crInet').value, memberNo: $('crMember').value, pars: $('crPars').value,
    });
    if (!res.ok) { $('crMsg').textContent = res.error; return; }
    clearCredInputs();
    await refreshCred();
  });
  $('crClear').addEventListener('click', async () => { await window.keiba.credClear(); clearCredInputs(); await refreshCred(); });
  $('iFill').addEventListener('click', async () => {
    const id = safe(ipatView, (w) => w.getWebContentsId());
    if (id === undefined) { iMsg('即PATの画面がまだ開いていません'); return; }
    const res = await window.keiba.credFill(id);
    if (res.ok) {
      iMsg(`${res.filled.join('・')}を入れました。` + (res.pin ? '暗証番号を入力してログインを押してください' : 'ログインを押してください'));
    } else {
      iMsg({
        nosaved: '保存したIDがありません',
        nohost: '即PATのログイン画面ではないので、入れません',
        ambiguous: '入力欄を見分けられなかったので、何も入れていません',
        nofield: '入れられる入力欄が見つかりませんでした',
      }[res.reason] || '入力できませんでした');
    }
  });
  refreshCred();
}

// ---------- 版と自動更新の表示 ----------
async function setupUpdate() {
  const ver = await window.keiba.version();
  const show = (st) => {
    const msg = $('verMsg');
    const btn = $('btnUpdate');
    const s = (st && st.state) || 'idle';
    btn.hidden = s !== 'ready';
    if (s === 'ready') msg.textContent = `新しい版 ${st.version || ''} があります`;
    else if (s === 'downloading') msg.textContent = `版 ${ver}（新しい版 ${st.version || ''} を取得中）`;
    else if (s === 'checking') msg.textContent = `版 ${ver}（更新を確認中）`;
    else if (s === 'latest') msg.textContent = `版 ${ver}（最新）`;
    else if (s === 'error') msg.textContent = `版 ${ver}（更新を確認できませんでした）`;
    else msg.textContent = `版 ${ver}`;
  };
  window.keiba.onUpdate(show);
  show(await window.keiba.updateState());
  $('btnUpdate').addEventListener('click', () => {
    if (window.confirm('アプリを再起動して更新します。即PATのログインは消えます。よろしいですか？')) {
      window.keiba.updateInstall();
    }
  });
}

// ---------- 起動 ----------
function init() {
  // 画面より広い保存値は直す
  state.left = clamp(state.left, 300, Math.min(900, Math.max(300, window.innerWidth - 700)));
  state.right = clamp(state.right, 360, Math.max(360, window.innerWidth - state.left - 320));
  state.videoH = clamp(state.videoH, 140, Math.max(140, window.innerHeight - 260));
  setLayoutVars();
  setupSplitters();
  setupCenter();
  setupVideo();
  setupIpat();
  setupRaces();
  setupUpdate();
}
window.addEventListener('DOMContentLoaded', init);

// テスト用（画面の外からは使わない）
window.__kw = { parseManual, rowsFromFetch, fmtRemain, raceStatus, buildRace, normalizeUrl, isLoginLike, state };
