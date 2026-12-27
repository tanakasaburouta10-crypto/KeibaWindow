'use strict';
/* 競馬ウィンドウ 画面側。投票の入力・購入は一切しない（投票サイトの画面を並べるだけ）。 */

const VENUES = {
  jra: {
    '01': '札幌', '02': '函館', '03': '福島', '04': '新潟', '05': '東京',
    '06': '中山', '07': '中京', '08': '京都', '09': '阪神', '10': '小倉',
  },
  nar: {
    '30': '門別', '35': '盛岡', '36': '水沢', '42': '浦和', '43': '船橋', '44': '大井', '45': '川崎',
    '46': '金沢', '47': '笠松', '48': '名古屋', '50': '園田', '51': '姫路', '54': '高知', '55': '佐賀', '65': '帯広',
  },
};
const JRA_NAMES = Object.values(VENUES.jra);
const NANKAN = ['浦和', '船橋', '大井', '川崎'];
const IPAT_HOME = 'https://www.ipat.jra.go.jp/';
const SPAT4_HOME = 'https://www.spat4.jp/keiba/pc';
const CLAUDE_HOME = 'https://claude.ai/recents';
const VIDEO_HOME = 'https://www.youtube.com/';
const AUTO_REFRESH_MS = 10 * 60 * 1000;
const RESULT_WAIT_MS = 5 * 60 * 1000;   // 発走の5分後から結果を取りにいく
const RESULT_RETRY_MS = 90 * 1000;      // 確定前なら90秒おきに取り直す
const RESULT_MAX_TRY = 20;
const NETKEIBA = { jra: 'https://race.netkeiba.com', nar: 'https://nar.netkeiba.com' };
// 知らせの音（初めから入っているもの）。[高さHz, 鳴り始め秒, 長さ秒]
const TONES = {
  pi: { label: 'ピッ', notes: [[880, 0, 0.18]] },
  pipipi: { label: 'ピピピ', notes: [[1320, 0, 0.18], [1320, 0.22, 0.18], [1320, 0.44, 0.18]] },
  chime: { label: 'ピンポン', notes: [[659, 0, 0.45], [523, 0.4, 0.6]] },
  up: { label: '上がる3音', notes: [[523, 0, 0.2], [659, 0.18, 0.2], [784, 0.36, 0.4]] },
  bell: { label: 'ベル', notes: [[1568, 0, 0.9], [2093, 0, 0.6]] },
  low: { label: '低いブザー', notes: [[220, 0, 0.45]], type: 'square' },
};
const BABA = { '良': '良', '稍': '稍重', '重': '重', '不': '不良' };
const SPEECH_TEXT = '{場}{R}レース、締切{分}分前です';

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
  alert1: 5,            // 1回目の知らせ（締切の何分前か。0で知らせない）
  alert2: 2,            // 2回目の知らせ
  speak: false,
  speech: { voice: '', rate: 1, pitch: 1, volume: 1, text: SPEECH_TEXT },
  hiddenVenues: [],     // 一覧から外している競馬場
  layouts: [],          // 登録した配置
  results: { ymd: '', map: {} },
  orgs: { jra: true, nar: false },           // 一覧に出すのは中央か地方か
  dl: { jra: 1, nankan: 1, nar: 2 },         // 締切は発走の何分前か
  sound: { s1: 'pi', s2: 'pipipi', volume: 0.6, file1: '', file2: '' },
  votePane: 'ipat',
  spat4Home: SPAT4_HOME,
};

const $ = (id) => document.getElementById(id);

// どちらのアプリか：中央競馬用（即PAT）か、地方競馬用（SPAT4）か
const VARIANT = window.keiba && window.keiba.variant === 'nar' ? 'nar' : 'jra';
const IS_NAR = VARIANT === 'nar';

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
  st.speech = Object.assign({}, DEFAULTS.speech, saved.speech || {});
  if (!Array.isArray(st.hiddenVenues)) st.hiddenVenues = [];
  if (!Array.isArray(st.layouts)) st.layouts = [];
  if (!st.results || typeof st.results !== 'object' || !st.results.map) st.results = { ymd: '', map: {} };
  st.orgs = { jra: !IS_NAR, nar: IS_NAR };   // アプリの種類で決まる
  st.dl = Object.assign({}, DEFAULTS.dl, saved.dl || {});
  st.sound = Object.assign({}, DEFAULTS.sound, saved.sound || {});
  st.votePane = IS_NAR ? 'spat4' : 'ipat';   // アプリの種類で決まる
  st.alert1 = Number.isFinite(+st.alert1) ? +st.alert1 : 5;
  st.alert2 = Number.isFinite(+st.alert2) ? +st.alert2 : 2;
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
  wv._err = box;
  return box;
}
function setViewOn(wv, on) {
  wv.className = on ? 'on' : 'off';
  if (wv._err) wv._err.classList.toggle('off', !on);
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
let races = [];          // {id, venue, r, name, time, post, deadline, el, remEl, resEl, cls, fired1, fired2, resTry, resLast}
let venueInfo = {};      // 競馬場名 → {weather, turf, dirt}
function warnMs() { return Math.max(0, +state.alert1 || 0) * 60000; }
function dangerMs() { return Math.max(0, +state.alert2 || 0) * 60000; }
function isHiddenVenue(v) { return state.hiddenVenues.includes(v); }
function hasRaceId(x) { return /^\d{12}$/.test(x.id); }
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

function orgOfVenue(venue) { return JRA_NAMES.includes(venue) ? 'jra' : 'nar'; }
// 締切は発走の何分前か。中央（即PAT）・南関東・ほかの地方で違う
function deadlineMin(x) {
  const org = x.org || orgOfVenue(x.venue);
  const v = org === 'jra' ? state.dl.jra : NANKAN.includes(x.venue) ? state.dl.nankan : state.dl.nar;
  return clamp(Math.round(+v) || 0, 0, 30);
}
function buildRace(row, ymd) {
  const [h, m] = row.time.split(':').map(Number);
  const post = new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8), h, m, 0, 0).getTime();
  const x = {
    id: row.id, venue: row.venue, r: row.r, name: row.name || '', time: row.time,
    org: row.org || orgOfVenue(row.venue), post,
  };
  x.deadline = post - deadlineMin(x) * 60000;
  return x;
}
function rowsFromFetch(list, org, names) {
  const kind = org === 'nar' ? 'nar' : 'jra';
  const out = [];
  for (const x of list || []) {
    if (!x || !/^\d{12}$/.test(x.id) || !/^\d{2}:\d{2}$/.test(x.time)) continue;
    const code = x.id.slice(4, 6);
    const venue = (names && names[code]) || VENUES[kind][code] || (kind === 'nar' ? `地方${code}` : '');
    if (!venue) continue;
    out.push({ id: x.id, org: kind, venue, r: parseInt(x.id.slice(10, 12), 10), time: x.time, name: x.name || '' });
  }
  return out;
}
function rowOf(x) { return { id: x.id, org: x.org, venue: x.venue, r: x.r, time: x.time, name: x.name }; }
function recomputeDeadlines() {
  const now = Date.now();
  for (const x of races) {
    x.deadline = x.post - deadlineMin(x) * 60000;
    const left = x.deadline - now;
    x.fired1 = left <= warnMs();
    x.fired2 = left <= dangerMs();
  }
  renderRaceRows();
  tick();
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
    x.fired1 = old && old.deadline === x.deadline ? old.fired1 : left <= warnMs();
    x.fired2 = old && old.deadline === x.deadline ? old.fired2 : left <= dangerMs();
    x.resTry = old ? old.resTry || 0 : 0;
    x.resLast = old ? old.resLast || 0 : 0;
    return x;
  });
  raceYmd = ymd;
  renderRaceRows();
  renderVenueBar();
  ensureVenueTabs();
  tick();
}

// ---- 競馬場の絞り込みと、天気・馬場 ----
function renderVenueBar() {
  const bar = $('venueBar');
  bar.textContent = '';
  const venues = [...new Set(races.map((x) => x.venue))];
  for (const v of venues) {
    const b = document.createElement('button');
    b.className = 'chip';
    const on = !isHiddenVenue(v);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? 'クリックで、この競馬場を一覧と知らせから外します' : 'クリックで、この競馬場を一覧に戻します';
    const name = document.createElement('span');
    name.textContent = v;
    b.appendChild(name);
    const i = venueInfo[v];
    if (i && (i.weather || i.turf || i.dirt)) {
      const info = document.createElement('span');
      info.className = 'info';
      info.textContent = [i.weather, i.turf ? `芝 ${BABA[i.turf] || i.turf}` : '', i.dirt ? `ダ ${BABA[i.dirt] || i.dirt}` : '']
        .filter(Boolean).join('　');
      b.appendChild(info);
    }
    b.addEventListener('click', () => {
      if (isHiddenVenue(v)) state.hiddenVenues = state.hiddenVenues.filter((n) => n !== v);
      else state.hiddenVenues.push(v);
      save();
      renderVenueBar();
      lastOrderSig = '';
      tick();
    });
    bar.appendChild(b);
  }
}

// ---- 結果（1〜3着と払戻金） ----
function resultMap(ymd) {
  if (state.results.ymd !== ymd) { state.results = { ymd, map: {} }; save(); }
  return state.results.map;
}
const yen = (n) => `${Number(n).toLocaleString('ja-JP')}円`;
function payLine(kind, list, sep) {
  return `${kind} ${list.map((p) => `${p.nums.join(sep)} ${yen(p.yen)}`).join('、')}`;
}
function showResult(x) {
  if (!x.resEl) return;
  const r = raceYmd ? resultMap(raceYmd)[x.id] : null;
  x.resEl.textContent = '';
  x.resEl.title = '';
  if (!r) return;
  const top = document.createElement('b');
  top.textContent = r.top.map((t) => `${t.rank}着 ${t.num}`).join('　');
  x.resEl.appendChild(top);
  const short = ['単勝', '馬連', '3連複', '3連単'].filter((k) => r.pay[k])
    .map((k) => `${k} ${r.pay[k].map((p) => yen(p.yen)).join('・')}`).join('　');
  x.resEl.appendChild(document.createTextNode(short ? `　${short}` : ''));
  const lines = [r.top.map((t) => `${t.rank}着 ${t.num} ${t.name}`).join(' ／ ')];
  for (const k of ['単勝', '複勝', '枠連', '馬連', 'ワイド', '馬単', '3連複', '3連単']) {
    if (r.pay[k]) lines.push(payLine(k, r.pay[k], k === '馬単' || k === '3連単' ? '→' : '-'));
  }
  x.resEl.title = lines.join('\n');
}
let resBusy = false;
async function resultPump() {
  if (resBusy || !raceYmd) return;
  const map = resultMap(raceYmd);
  const now = Date.now();
  const cand = races
    .filter((x) => hasRaceId(x) && !map[x.id] && now >= x.post + RESULT_WAIT_MS
      && (x.resTry || 0) < RESULT_MAX_TRY && now - (x.resLast || 0) >= RESULT_RETRY_MS)
    .sort((a, b) => a.post - b.post)[0];
  if (!cand) return;
  resBusy = true;
  cand.resLast = now;
  cand.resTry = (cand.resTry || 0) + 1;
  const ymd = raceYmd;
  try {
    const r = await window.keiba.fetchResult(cand.id, cand.org);
    if (r && r.ok && ymd === raceYmd) {
      resultMap(ymd)[cand.id] = { top: r.top, pay: r.pay };
      save();
      const cur = races.find((x) => x.id === cand.id);
      if (cur) showResult(cur);
    }
  } catch (_e) { /* 次の回でまた試す */ } finally {
    resBusy = false;
  }
}

// ---- 出馬表・オッズ・結果を中央の枠で開く ----
function openRacePage(kind, x) {
  const base = NETKEIBA[x.org === 'nar' ? 'nar' : 'jra'];
  const url = kind === 'odds' ? `${base}/odds/index.html?race_id=${x.id}`
    : kind === 'result' ? `${base}/race/result.html?race_id=${x.id}`
      : `${base}/race/shutuba.html?race_id=${x.id}`;
  let t = state.tabs.find((tab) => tab.part === 'web');
  if (!t) {
    t = { id: newTabId(), label: '出馬表', url, part: 'web' };
    state.tabs.push(t);
  }
  t.url = url;
  save();
  const wv = tabViews.get(t.id);
  if (wv) {
    if (wv._ready) safe(wv, (w) => w.loadURL(url));
    else wv.setAttribute('src', url);
  }
  activateTab(t.id);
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
    const when = document.createElement('span');
    when.textContent = `発走 ${x.time}　締切 ${fmtClock(x.deadline)}`;
    post.appendChild(when);
    const acts = post;
    if (hasRaceId(x)) {
      for (const [kind, label, cls] of [['shutuba', '出馬表', ''], ['odds', 'オッズ', ''], ['result', '結果', 'bRes']]) {
        const b = document.createElement('button');
        b.textContent = label;
        if (cls) b.className = cls;
        b.title = `${x.venue}${x.r}Rの${label}を中央の枠で開く`;
        b.addEventListener('click', (e) => { e.stopPropagation(); openRacePage(kind, x); });
        acts.appendChild(b);
      }
    }
    const res = document.createElement('div');
    res.className = 'res';
    el.append(who, name, rem, post, res);
    el.title = 'クリックで、名前にこの競馬場が入ったタブを開きます';
    el.addEventListener('click', () => activateVenueTab(x.venue));
    x.el = el;
    x.remEl = rem;
    x.resEl = res;
    x.cls = '';
    showResult(x);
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
  if (dangerMs() > 0 && left <= dangerMs()) return 'danger';
  if (warnMs() > 0 && left <= warnMs()) return 'warn';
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

    const hidden = isHiddenVenue(x.venue);
    if (!hidden && order[st] === 0 && (!next || x.deadline < next.deadline)) next = x;

    const left = x.deadline - now;
    if (!x.fired1 && warnMs() > 0 && left <= warnMs() && left > 0) { x.fired1 = true; if (!hidden) alertRace(x, 1); }
    if (!x.fired2 && dangerMs() > 0 && left <= dangerMs() && left > 0) { x.fired2 = true; if (!hidden) alertRace(x, 2); }
  }

  // 並び順：締切の近い順 → 締切済み → 発走済み
  const sorted = races
    .filter((x) => !isHiddenVenue(x.venue) && !(state.hideDone && x.cls === 'started'))
    .sort((a, b) => (order[a.cls] - order[b.cls]) || (a.deadline - b.deadline) || (a.r - b.r));
  const sig = sorted.map((x) => x.id).join(',');
  if (sig !== lastOrderSig) {
    const list = $('raceList');
    list.textContent = '';
    if (!sorted.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = races.length ? '表示するレースがありません（競馬場の絞り込みか、「発走済みを隠す」を確かめてください）。' : 'この日のレースがまだありません。「更新」か「手入力」を使ってください。';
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
    $('nRace').textContent = races.length ? '締切前のレースはありません' : '—';
    $('nTime').textContent = '--:--';
    $('nSub').textContent = '';
    box.className = 'next';
  }
}

// ---- 知らせの音（初めから入っている音か、自分の音声ファイル） ----
let audioCtx = null;
const customSound = {};   // 1 と 2 → { url, name }
function soundVolume() { return clamp(Number.isFinite(+state.sound.volume) ? +state.sound.volume : 0.6, 0, 1); }
function playTone(key) {
  const tone = TONES[key] || TONES.pi;
  let total = 0;
  try {
    audioCtx = audioCtx || new AudioContext();
    const vol = Math.max(0.0002, soundVolume() * 0.5);
    for (const [hz, at, len] of tone.notes) {
      const t0 = audioCtx.currentTime + at;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = tone.type || 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + len + 0.02);
      total = Math.max(total, at + len);
    }
  } catch (_e) { /* 音が出せなくても続ける */ }
  return total;
}
// 鳴らし終わったら終わる約束を返す（読み上げをそのあとに続けるため）
function playSound(kind) {
  const choice = state.sound[kind === 2 ? 's2' : 's1'];
  const custom = customSound[kind === 2 ? 2 : 1];
  if (choice === 'file' && custom) {
    return new Promise((resolve) => {
      let done = false;
      const end = () => { if (!done) { done = true; resolve(); } };
      try {
        const a = new Audio(custom.url);
        a.volume = soundVolume();
        a.addEventListener('ended', end);
        a.addEventListener('error', end);
        setTimeout(() => { try { a.pause(); } catch (_e) { /* そのまま */ } end(); }, 8000);   // 長い音は8秒で切る
        const p = a.play();
        if (p && p.catch) p.catch(end);
      } catch (_e) { end(); }
    });
  }
  const key = TONES[choice] ? choice : (kind === 2 ? 'pipipi' : 'pi');
  const sec = playTone(key);
  return new Promise((resolve) => setTimeout(resolve, Math.round(sec * 1000) + 150));
}
async function loadCustomSound(slot) {
  try {
    const r = await window.keiba.soundLoad(slot);
    if (!r || !r.ok) { delete customSound[slot]; return false; }
    if (customSound[slot]) URL.revokeObjectURL(customSound[slot].url);
    customSound[slot] = { url: URL.createObjectURL(new Blob([r.data], { type: r.mime })), name: state.sound[`file${slot}`] || '' };
    return true;
  } catch (_e) { return false; }
}

// ---- 読み上げ ----
function voiceList() {
  try { return window.speechSynthesis ? window.speechSynthesis.getVoices() : []; } catch (_e) { return []; }
}
function pickVoice() {
  const vs = voiceList();
  return vs.find((v) => v.voiceURI === state.speech.voice) || vs.find((v) => /^ja/i.test(v.lang)) || null;
}
function speechText(x, min) {
  return String(state.speech.text || SPEECH_TEXT)
    .replace(/\{場\}/g, x.venue).replace(/\{R\}/g, String(x.r))
    .replace(/\{名\}/g, x.name || '').replace(/\{分\}/g, String(min));
}
function speak(text) {
  try {
    if (!window.speechSynthesis || !text) return false;
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ja-JP';
    u.rate = clamp(+state.speech.rate || 1, 0.5, 2);
    u.pitch = clamp(Number.isFinite(+state.speech.pitch) ? +state.speech.pitch : 1, 0, 2);
    u.volume = clamp(Number.isFinite(+state.speech.volume) ? +state.speech.volume : 1, 0, 1);
    window.speechSynthesis.speak(u);
    return true;
  } catch (_e) { return false; }
}
function alertRace(x, kind) {
  const min = kind === 2 ? state.alert2 : state.alert1;
  const sound = state.beep ? playSound(kind) : Promise.resolve();
  sound.then(() => { if (state.speak) speak(speechText(x, min)); });
}

let loading = false;
async function loadRaces(ymd, opts) {
  const o = opts || {};
  const msg = $('raceMsg');
  if (state.manual[ymd] && state.manual[ymd].length) {
    venueInfo = {};
    setRaces(state.manual[ymd], ymd);
    msg.textContent = '手入力の時刻で固定しています（「手入力」→「自動取得に戻す」で解除）。';
    return;
  }
  const kinds = ['jra', 'nar'].filter((k) => state.orgs[k]);
  if (!kinds.length) {
    venueInfo = {};
    setRaces([], ymd);
    msg.textContent = '「中央」か「地方」のどちらかにチェックを入れてください。';
    return;
  }
  if (loading) return;
  loading = true;
  lastTryAt = Date.now();
  if (!o.quiet) msg.textContent = '発走時刻を取得しています…';
  try {
    const got = await Promise.all(kinds.map((k) => window.keiba.fetchRaces(ymd, k)
      .catch((err) => ({ ok: false, error: String((err && err.message) || err) }))));
    if (inputToYmd($('date').value) !== ymd) return; // 待っている間に日付を変えた
    const rows = [];
    const info = {};
    const failed = [];
    kinds.forEach((k, i) => {
      const res = got[i];
      const label = k === 'jra' ? '中央' : '地方';
      if (res && res.ok) {
        const names = {};
        for (const v of (res.venues || [])) {
          const name = v.name || VENUES[k][v.code];
          if (!name) continue;
          names[v.code] = name;
          info[name] = { weather: v.weather || '', turf: v.turf || '', dirt: v.dirt || '' };
        }
        rows.push(...rowsFromFetch(res.rows, k, names));
      } else {
        failed.push(`${label}（${(res && res.error) || '不明'}）`);
        // 取れなかったほうは、前に取った時刻を残す
        if (raceYmd === ymd) {
          for (const x of races.filter((r) => r.org === k)) rows.push(rowOf(x));
          for (const [name, v] of Object.entries(venueInfo)) if (orgOfVenue(name) === k) info[name] = v;
        }
      }
    });
    venueInfo = info;
    setRaces(rows, ymd);
    if (failed.length) {
      msg.textContent = `発走時刻を取得できませんでした：${failed.join('、')}。「更新」をもう一度押すか、「手入力」を使ってください。`;
    } else if (!rows.length) {
      msg.textContent = 'この日のレースが見つかりませんでした。開催日か、「中央」「地方」のチェックを確かめてください。';
    } else {
      msg.textContent = '';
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
  $('orgTag').textContent = IS_NAR ? '地方競馬' : '中央競馬';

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
  setInterval(resultPump, 5000);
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
  // 出馬表・オッズのタブは、Claudeとは別の保存領域で開く
  wv = makeWebview(t.part === 'web' ? 'persist:web' : 'persist:claude', t.url || CLAUDE_HOME);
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
  for (const [tid, v] of tabViews) setViewOn(v, tid === id);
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

// ---------- 左上：映像 ----------
function applyFold() {
  $('video').classList.toggle('folded', !!state.videoFolded);
  $('vFold').textContent = state.videoFolded ? '▼' : '▲';
}
let videoView = null;
let videoMuted = false;
// 元の映像の音。SPAT4のライブ映像などが表に出ている間は、二重に鳴らないよう消す
function applyVideoMute() {
  safe(videoView, (w) => w.setAudioMuted(videoMuted || popState.active.video != null));
}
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
  videoView.addEventListener('dom-ready', applyVideoMute);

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
  $('vBack').addEventListener('click', () => { if (!popNav('video', 'back')) safe(videoView, (w) => w.canGoBack() && w.goBack()); });
  $('vReload').addEventListener('click', () => { if (!popNav('video', 'reload')) safe(videoView, (w) => w.reload()); });
  $('vMute').addEventListener('click', () => {
    videoMuted = !videoMuted;
    applyVideoMute();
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

  $('vFold').addEventListener('click', () => { state.videoFolded = !state.videoFolded; save(); applyFold(); });
  applyFold();
}

// ---------- 右：投票（即PAT／SPAT4） ----------
// どちらも persist: を付けない保存領域なので、番号やログイン状態はアプリを閉じると消える
const VOTE = {
  ipat: { get home() { return IPAT_HOME; }, part: 'ipat' },
  spat4: { get home() { return normalizeUrl(state.spat4Home) || SPAT4_HOME; }, part: 'spat4' },
};
const voteViews = {};
let ipatView = null;
function curVote() { return voteViews[state.votePane]; }
function showVote(key) {
  const k = VOTE[key] ? key : 'ipat';
  state.votePane = k;
  save();
  if (!voteViews[k]) {
    const wv = makeWebview(VOTE[k].part, VOTE[k].home);
    $('iViews').appendChild(wv);
    attachErrorBox($('iViews'), wv);
    wv.addEventListener('dom-ready', () => safe(wv, (w) => w.setZoomFactor(state.zoom.ipat)));
    voteViews[k] = wv;
    if (k === 'ipat') ipatView = wv;
  }
  for (const [name, wv] of Object.entries(voteViews)) setViewOn(wv, name === k);
  $('voteTitle').textContent = k === 'spat4' ? 'SPAT4' : '即PAT';
  $('credPanel').hidden = true;
}
function setupIpat() {
  $('iHome').addEventListener('click', () => {
    if (popState.active.vote != null) window.keiba.popActivate('vote', null);   // 元のSPAT4の画面を表に出す
    const wv = curVote();
    const home = VOTE[state.votePane].home;
    if (wv && wv._ready) safe(wv, (w) => w.loadURL(home));
    else if (wv) wv.setAttribute('src', home);
  });
  $('iBack').addEventListener('click', () => { if (!popNav('vote', 'back')) safe(curVote(), (w) => w.canGoBack() && w.goBack()); });
  $('iReload').addEventListener('click', () => { if (!popNav('vote', 'reload')) safe(curVote(), (w) => w.reload()); });
  const zoom = (delta) => {
    state.zoom.ipat = clamp(Math.round((state.zoom.ipat + delta) * 10) / 10, 0.5, 2);
    save();
    for (const wv of Object.values(voteViews)) safe(wv, (w) => w.setZoomFactor(state.zoom.ipat));
  };
  $('iZoomOut').addEventListener('click', () => { if (!popZoomActive('vote', -1)) zoom(-0.1); });
  $('iZoomIn').addEventListener('click', () => { if (!popZoomActive('vote', 1)) zoom(0.1); });

  // ---- 保存したIDの入力（暗証番号は扱わない。ログインボタンも押さない） ----
  // 即PATとSPAT4で別々に保存する
  const CRED = {
    ipat: {
      name: '即PAT',
      fields: [
        { key: 'inetId', label: 'INET-ID', max: 8 },
        { key: 'memberNo', label: '加入者番号', max: 8, numeric: true },
        { key: 'pars', label: 'P-ARS番号', max: 4, numeric: true, secret: true },
      ],
    },
    spat4: {
      name: 'SPAT4',
      fields: [
        { key: 'memberNo', label: '加入者番号', max: 12, numeric: true },
        { key: 'userId', label: '利用者ID', max: 12 },
      ],
    },
  };
  const site = () => (state.votePane === 'spat4' ? 'spat4' : 'ipat');
  const iMsg = (t) => { $('iMsg').textContent = t; };
  const renderCredFields = () => {
    const cfg = CRED[site()];
    $('crTitle').textContent = `${cfg.name}のIDの保存`;
    const box = $('crFields');
    box.textContent = '';
    for (const fdef of cfg.fields) {
      const lab = document.createElement('label');
      lab.textContent = fdef.label;
      const inp = document.createElement('input');
      inp.dataset.key = fdef.key;
      inp.maxLength = fdef.max;
      inp.autocomplete = 'off';
      inp.spellcheck = false;
      if (fdef.numeric) inp.inputMode = 'numeric';
      if (fdef.secret) inp.type = 'password';
      lab.appendChild(inp);
      box.appendChild(lab);
    }
  };
  const credInputs = () => [...$('crFields').querySelectorAll('input')];
  const clearCredInputs = () => { for (const i of credInputs()) i.value = ''; };
  const refreshCred = async () => {
    const st = await window.keiba.credStatus(site());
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
    if (!panel.hidden) {
      renderCredFields();
      refreshCred();
      const first = credInputs()[0];
      if (first) first.focus();
    } else clearCredInputs();
  });
  $('crClose').addEventListener('click', () => { clearCredInputs(); $('credPanel').hidden = true; });
  $('crSave').addEventListener('click', async () => {
    const v = {};
    for (const i of credInputs()) v[i.dataset.key] = i.value;
    const res = await window.keiba.credSave(site(), v);
    if (!res.ok) { $('crMsg').textContent = res.error; return; }
    clearCredInputs();
    await refreshCred();
  });
  $('crClear').addEventListener('click', async () => { await window.keiba.credClear(site()); clearCredInputs(); await refreshCred(); });
  $('iFill').addEventListener('click', async () => {
    const id = safe(curVote(), (w) => w.getWebContentsId());
    if (id === undefined) { iMsg(`${CRED[site()].name}の画面がまだ開いていません`); return; }
    const res = await window.keiba.credFill(site(), id);
    if (res.ok) {
      iMsg(`${res.filled.join('・')}を入れました。` + (res.pin ? '暗証番号を入力してログインを押してください' : 'ログインを押してください'));
    } else {
      iMsg({
        nosaved: '保存したIDがありません',
        nohost: `${CRED[site()].name}のログイン画面ではないので、入れません`,
        ambiguous: '入力欄を見分けられなかったので、何も入れていません',
        nofield: '入れられる入力欄が見つかりませんでした',
      }[res.reason] || '入力できませんでした');
    }
  });
  refreshCredMsg = refreshCred;
  showVote(state.votePane);
  refreshCred();
}
let refreshCredMsg = () => {};

// ---------- 投票サイトが開く別ウィンドウ（ライブ映像・ライブ投票など）を、枠の中で扱う ----------
// 中身には触らない。どの枠に出すか・大きさ・閉じる、だけを扱う。
let popState = { active: { video: null, vote: null }, list: [] };
const POP_SLOTS = {
  video: { bar: 'vPops', views: 'vViews', base: '元の映像', other: '右の枠へ' },
  vote: { bar: 'iPops', views: 'iViews', base: IS_NAR ? 'SPAT4' : '即PAT', other: '左上の枠へ' },
};
function activePopId(slot) {
  const id = popState.active[slot];
  return id != null && popState.list.some((p) => p.id === id && p.slot === slot) ? id : null;
}
function popNav(slot, what) {
  const id = activePopId(slot);
  if (id == null) return false;
  window.keiba.popNav(id, what);
  return true;
}
function popZoomActive(slot, dir) {
  const id = activePopId(slot);
  if (id == null) return false;
  window.keiba.popZoom(id, dir);
  return true;
}
function renderPopBars() {
  for (const [slot, cfg] of Object.entries(POP_SLOTS)) {
    const bar = $(cfg.bar);
    const mine = popState.list.filter((p) => p.slot === slot);
    bar.textContent = '';
    bar.hidden = !mine.length;
    if (!mine.length) continue;
    const act = activePopId(slot);
    const mk = (label, title, pressed, onClick, cls) => {
      const b = document.createElement('button');
      b.className = cls || 'seg pchip';
      b.textContent = label;
      b.title = title;
      if (pressed != null) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      b.addEventListener('click', onClick);
      bar.appendChild(b);
      return b;
    };
    mk(cfg.base, '元の画面を表に出す', act == null, () => window.keiba.popActivate(slot, null));
    for (const p of mine) {
      mk(p.title, `${p.title}（SPAT4が開いた別ウィンドウ）`, act === p.id, () => window.keiba.popActivate(slot, p.id));
    }
    const cur = mine.find((p) => p.id === act);
    if (cur) {
      const sp = document.createElement('span');
      sp.className = 'grow';
      bar.appendChild(sp);
      mk('−', '小さく', null, () => window.keiba.popZoom(cur.id, -1), 'pctl');
      const sc = document.createElement('span');
      sc.className = 'muted small psc';
      sc.textContent = `${cur.scale}%`;
      sc.title = '倍率（押すと自動に戻す）';
      sc.addEventListener('click', () => window.keiba.popZoom(cur.id, 0));
      bar.appendChild(sc);
      mk('＋', '大きく', null, () => window.keiba.popZoom(cur.id, 1), 'pctl');
      mk(cfg.other, 'この画面をもう一方の枠へ移す（次からも同じ枠に開きます）', null, () => window.keiba.popMove(cur.id), 'pctl');
      mk('✕', 'この画面を閉じる', null, () => window.keiba.popClose(cur.id), 'pctl');
    }
  }
}
// 枠の位置と大きさを伝える。設定の小窓やドラッグ中は、上に重ならないよう隠す
let slotTimer = 0;
function reportSlots() {
  const dragging = !$('veil').hidden;
  const rect = (id, hiddenNow) => {
    const r = $(id).getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, visible: !hiddenNow && !dragging && r.width > 0 && r.height > 0 };
  };
  window.keiba.popSlots({
    video: rect('vViews', !!state.videoFolded),
    vote: rect('iViews', !$('credPanel').hidden),
  });
}
function reportSlotsSoon() {
  cancelAnimationFrame(slotTimer);
  slotTimer = requestAnimationFrame(reportSlots);
}
async function setupPopups() {
  window.keiba.onPopups((st) => {
    popState = st || popState;
    renderPopBars();
    applyVideoMute();
    reportSlotsSoon();
  });
  const ro = new ResizeObserver(reportSlotsSoon);
  for (const id of ['vViews', 'iViews', 'video', 'left', 'right']) ro.observe($(id));
  const mo = new MutationObserver(reportSlotsSoon);
  for (const id of ['veil', 'credPanel', 'video']) mo.observe($(id), { attributes: true, attributeFilter: ['hidden', 'class'] });
  window.addEventListener('resize', reportSlotsSoon);
  try { popState = (await window.keiba.popList()) || popState; } catch (_e) { /* 無くても動く */ }
  renderPopBars();
  reportSlots();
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
    if (window.confirm(`アプリを再起動して更新します。${IS_NAR ? 'SPAT4' : '即PAT'}のログインは消えます。よろしいですか？`)) {
      window.keiba.updateInstall();
    }
  });
}

// ---------- 配置の切り替え ----------
function normalizeLayout() {
  // 画面より広い値は直す
  state.left = clamp(Math.round(state.left), 300, Math.min(900, Math.max(300, window.innerWidth - 700)));
  state.right = clamp(Math.round(state.right), 360, Math.max(360, window.innerWidth - state.left - 320));
  state.videoH = clamp(Math.round(state.videoH), 140, Math.max(140, window.innerHeight - 260));
}
function builtinLayouts() {
  const W = window.innerWidth;
  const big = clamp(Math.round(W * 0.4), 480, 900);
  return [
    { name: '標準', left: 480, right: 820, videoH: 330, videoFolded: false },
    { name: '映像を大きく', left: big, right: clamp(Math.round(W * 0.27), 360, 820), videoH: Math.round(big * 9 / 16) + 64, videoFolded: false },
    { name: IS_NAR ? 'SPAT4を広く' : '即PATを広く', left: 380, right: clamp(Math.round(W * 0.45), 600, 1300), videoH: 270, videoFolded: false },
    { name: 'Claudeを広く', left: 340, right: 520, videoH: 240, videoFolded: true },
  ];
}
function allLayouts() { return builtinLayouts().concat(state.layouts); }
function applyLayout(l) {
  state.left = l.left;
  state.right = l.right;
  state.videoH = l.videoH;
  state.videoFolded = !!l.videoFolded;
  normalizeLayout();
  setLayoutVars();
  applyFold();
  save();
}
function renderLayoutSel() {
  const sel = $('layoutSel');
  sel.textContent = '';
  const head = document.createElement('option');
  head.value = '';
  head.textContent = '配置を選ぶ…';
  sel.appendChild(head);
  allLayouts().forEach((l, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = l.name;
    sel.appendChild(o);
  });
}
function renderLayoutList() {
  const box = $('loList');
  box.textContent = '';
  state.layouts.forEach((l, i) => {
    const row = document.createElement('div');
    row.className = 'lo';
    const name = document.createElement('span');
    name.textContent = l.name;
    const del = document.createElement('button');
    del.textContent = '消す';
    del.addEventListener('click', () => { state.layouts.splice(i, 1); save(); renderLayoutList(); renderLayoutSel(); });
    row.append(name, del);
    box.appendChild(row);
  });
}

// ---------- 設定 ----------
function renderVoices() {
  const sel = $('spVoice');
  const vs = voiceList().slice().sort((a, b) => (/^ja/i.test(b.lang) - /^ja/i.test(a.lang)) || a.name.localeCompare(b.name));
  sel.textContent = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = '自動（日本語の声）';
  sel.appendChild(auto);
  for (const v of vs) {
    const o = document.createElement('option');
    o.value = v.voiceURI;
    o.textContent = `${v.name}（${v.lang}）`;
    sel.appendChild(o);
  }
  sel.value = vs.some((v) => v.voiceURI === state.speech.voice) ? state.speech.voice : '';
  $('spMsg').textContent = vs.length ? '' : 'このPCで使える声が見つかりません。Windowsの設定で音声を追加すると選べるようになります。';
}
function setupSettings() {
  const panel = $('settings');
  const refire = () => {
    // 知らせる時刻を変えたとき、もう過ぎている分は鳴らさない
    const now = Date.now();
    for (const x of races) {
      const left = x.deadline - now;
      x.fired1 = left <= warnMs();
      x.fired2 = left <= dangerMs();
    }
    tick();
  };
  const showAlerts = () => { $('setA1').value = state.alert1; $('setA2').value = state.alert2; };
  const readAlerts = () => {
    const n = (v) => clamp(Math.round(+v) || 0, 0, 60);
    let a = n($('setA1').value), b = n($('setA2').value);
    if (a < b) [a, b] = [b, a];   // 1回目のほうを早い時刻にそろえる
    if (a === b) b = 0;
    state.alert1 = a;
    state.alert2 = b;
    save();
    showAlerts();
    refire();
  };
  $('setA1').addEventListener('change', readAlerts);
  $('setA2').addEventListener('change', readAlerts);

  $('chkBeep').checked = !!state.beep;
  $('chkBeep').addEventListener('change', (e) => { state.beep = e.target.checked; save(); if (state.beep) playSound(1); });

  // 知らせの音：初めからある音か、自分のファイル
  let pickSlot = 1;
  const showSound = () => {
    for (const n of [1, 2]) {
      const sel = $(`snd${n}`);
      if (!sel.options.length) {
        for (const [key, t] of Object.entries(TONES)) {
          const o = document.createElement('option');
          o.value = key;
          o.textContent = t.label;
          sel.appendChild(o);
        }
        const o = document.createElement('option');
        o.value = 'file';
        o.textContent = '自分のファイル…';
        sel.appendChild(o);
      }
      const v = state.sound[`s${n}`];
      sel.value = v === 'file' || TONES[v] ? v : (n === 2 ? 'pipipi' : 'pi');
      const isFile = sel.value === 'file';
      $(`snd${n}Pick`).hidden = !isFile;
      $(`snd${n}Name`).textContent = !isFile ? ''
        : customSound[n] ? `${n}回目のファイル：${state.sound[`file${n}`] || '（名前なし）'}` : `${n}回目のファイルがまだありません。「ファイルを選ぶ」で選んでください。`;
    }
    $('sndVol').value = soundVolume();
    $('sndVolV').textContent = `${Math.round(soundVolume() * 100)}%`;
  };
  const pickFile = (n) => { pickSlot = n; $('sndFile').value = ''; $('sndFile').click(); };
  for (const n of [1, 2]) {
    $(`snd${n}`).addEventListener('change', (e) => {
      state.sound[`s${n}`] = e.target.value;
      save();
      $('sndMsg').textContent = '';
      showSound();
      if (e.target.value === 'file' && !customSound[n]) pickFile(n);
      else playSound(n);
    });
    $(`snd${n}Test`).addEventListener('click', () => playSound(n));
    $(`snd${n}Pick`).addEventListener('click', () => pickFile(n));
  }
  $('sndFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const n = pickSlot;
    if (file.size > 8 * 1024 * 1024) { $('sndMsg').textContent = 'ファイルが大きすぎます（8MBまで）。'; return; }
    try {
      const res = await window.keiba.soundSave(n, file.name, new Uint8Array(await file.arrayBuffer()));
      if (!res || !res.ok) { $('sndMsg').textContent = (res && res.error) || '保存できませんでした。'; return; }
      state.sound[`file${n}`] = file.name.slice(0, 60);
      state.sound[`s${n}`] = 'file';
      save();
      await loadCustomSound(n);
      $('sndMsg').textContent = '';
      showSound();
      playSound(n);
    } catch (_e) {
      $('sndMsg').textContent = 'ファイルを読めませんでした。';
    }
  });
  $('sndVol').addEventListener('input', (e) => { state.sound.volume = +e.target.value; save(); showSound(); });
  $('sndVol').addEventListener('change', () => playSound(1));

  // SPAT4の最初の画面のアドレス（開けなかったときに直せるように）
  $('spatHome').addEventListener('change', (e) => {
    state.spat4Home = normalizeUrl(e.target.value) || SPAT4_HOME;
    save();
    e.target.value = state.spat4Home;
  });

  // 締切の時刻（発走の何分前か）
  const showDl = () => { $('dlJra').value = state.dl.jra; $('dlNankan').value = state.dl.nankan; $('dlNar').value = state.dl.nar; };
  for (const [id, key] of [['dlJra', 'jra'], ['dlNankan', 'nankan'], ['dlNar', 'nar']]) {
    $(id).addEventListener('change', (e) => {
      state.dl[key] = clamp(Math.round(+e.target.value) || 0, 0, 30);
      save();
      showDl();
      recomputeDeadlines();
    });
  }
  $('chkSpeak').checked = !!state.speak;
  $('chkSpeak').addEventListener('change', (e) => { state.speak = e.target.checked; save(); });
  $('chkHide').checked = !!state.hideDone;
  $('chkHide').addEventListener('change', (e) => { state.hideDone = e.target.checked; save(); lastOrderSig = ''; tick(); });

  const showSpeech = () => {
    $('spRate').value = state.speech.rate;
    $('spPitch').value = state.speech.pitch;
    $('spVol').value = state.speech.volume;
    $('spRateV').textContent = (+state.speech.rate).toFixed(1);
    $('spPitchV').textContent = (+state.speech.pitch).toFixed(1);
    $('spVolV').textContent = `${Math.round(state.speech.volume * 100)}%`;
    $('spText').value = state.speech.text;
  };
  $('spVoice').addEventListener('change', (e) => { state.speech.voice = e.target.value; save(); });
  for (const [id, key] of [['spRate', 'rate'], ['spPitch', 'pitch'], ['spVol', 'volume']]) {
    $(id).addEventListener('input', (e) => { state.speech[key] = +e.target.value; save(); showSpeech(); });
  }
  $('spText').addEventListener('change', (e) => { state.speech.text = e.target.value.trim() || SPEECH_TEXT; save(); showSpeech(); });
  $('spReset').addEventListener('click', () => { state.speech.text = SPEECH_TEXT; save(); showSpeech(); });
  $('spTest').addEventListener('click', () => {
    state.speech.text = $('spText').value.trim() || SPEECH_TEXT;
    save();
    const sample = races.find((x) => !isHiddenVenue(x.venue)) || { venue: '中山', r: 11, name: 'テスト' };
    try { window.speechSynthesis.cancel(); } catch (_e) { /* 無くてもよい */ }
    if (!speak(speechText(sample, state.alert1 || 5))) $('spMsg').textContent = 'このPCでは読み上げを使えませんでした。';
  });
  try { window.speechSynthesis.addEventListener('voiceschanged', renderVoices); } catch (_e) { /* 無くてもよい */ }

  renderLayoutSel();
  $('layoutSel').addEventListener('change', (e) => {
    const l = allLayouts()[Number(e.target.value)];
    if (e.target.value !== '' && l) applyLayout(l);
    e.target.value = '';
  });
  $('loSave').addEventListener('click', () => {
    const name = $('loName').value.trim().slice(0, 12);
    if (!name) { $('loMsg').textContent = '名前を入れてください。'; return; }
    if (builtinLayouts().some((l) => l.name === name)) { $('loMsg').textContent = 'その名前は初めからある配置に使われています。'; return; }
    const l = { name, left: state.left, right: state.right, videoH: state.videoH, videoFolded: !!state.videoFolded };
    const i = state.layouts.findIndex((x) => x.name === name);
    if (i >= 0) state.layouts[i] = l; else state.layouts.push(l);
    save();
    $('loName').value = '';
    $('loMsg').textContent = `「${name}」として登録しました。左下の「配置を選ぶ」から呼び出せます。`;
    renderLayoutList();
    renderLayoutSel();
  });

  $('btnSettings').addEventListener('click', () => {
    showAlerts();
    showSound();
    showDl();
    $('spatHome').value = normalizeUrl(state.spat4Home) || SPAT4_HOME;
    showSpeech();
    renderVoices();
    renderLayoutList();
    $('loMsg').textContent = '';
    panel.hidden = false;
  });
  $('setClose').addEventListener('click', () => { panel.hidden = true; });
}

// ---------- 起動 ----------
function init() {
  document.body.classList.add(IS_NAR ? 'v-nar' : 'v-jra');
  document.title = IS_NAR ? '地方競馬ウィンドウ' : '競馬ウィンドウ';
  normalizeLayout();
  setLayoutVars();
  setupSplitters();
  setupCenter();
  setupVideo();
  setupIpat();
  setupSettings();
  setupRaces();
  setupUpdate();
  setupPopups();
  for (const n of [1, 2]) if (state.sound[`file${n}`]) loadCustomSound(n);
}
window.addEventListener('DOMContentLoaded', init);

// テスト用（画面の外からは使わない）
window.__kw = { parseManual, rowsFromFetch, fmtRemain, raceStatus, buildRace, normalizeUrl, isLoginLike, speechText, playSound, customSound, state };
