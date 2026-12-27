'use strict';
// 競馬ウィンドウ：残り時間の一覧・Claude・映像・投票画面 を1つの窓に並べる。
// 同じソースから2つのアプリを作る：中央競馬用（即PAT）と、地方競馬用（SPAT4）。
// このアプリは投票の入力や購入を一切行わない。投票サイトの画面を表示するだけ。
const { app, BrowserWindow, ipcMain, session, Menu, shell, safeStorage, webContents, WebContentsView } = require('electron');
const path = require('path');
const fs = require('fs');
const buildFillScript = require('./ipatfill.js');

// サイト側に普通のChromeとして見えるようにする（Electronの名前を外す）
const chromeMajor = String(process.versions.chrome || '130').split('.')[0];
app.userAgentFallback =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`;

app.commandLine.appendSwitch('lang', 'ja');

// どちらのアプリか。地方競馬用は、ビルドのときに package.json へ keibaVariant: 'nar' を入れる
const VARIANT = (process.env.KEIBA_VARIANT || require('./package.json').keibaVariant) === 'nar' ? 'nar' : 'jra';
const IS_NAR = VARIANT === 'nar';
// 設定・ログイン状態の置き場所は、2つのアプリで分ける（中央競馬用は今までの場所のまま）
if (IS_NAR && !process.env.KEIBA_TEST) {
  app.setPath('userData', path.join(app.getPath('appData'), 'keiba-window-nar'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

// 画面で使う保存領域。'ipat' は persist: を付けない＝メモリ上だけで、閉じると消える。
const PARTITIONS = ['persist:claude', 'persist:web', 'persist:video', 'ipat', 'spat4', 'persist:fetch'];
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'clipboard-read']);

function setupSessions() {
  for (const p of PARTITIONS) {
    const s = session.fromPartition(p);
    s.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED_PERMISSIONS.has(permission)));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: process.env.KEIBA_TEST ? 2560 : 1800,
    height: process.env.KEIBA_TEST ? 1400 : 1000,
    minWidth: 1100,
    minHeight: 600,
    show: false,
    backgroundColor: '#14161a',
    autoHideMenuBar: true,
    title: IS_NAR ? '地方競馬ウィンドウ' : '競馬ウィンドウ',
    icon: path.join(__dirname, 'app', IS_NAR ? 'icon-nar.png' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [`--keiba-variant=${VARIANT}`],
    },
  });
  win.once('ready-to-show', () => {
    if (!process.env.KEIBA_TEST) win.maximize();
    win.show();
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.on('close', () => {
    for (const p of popups.values()) { try { p.wc.close(); } catch (_err) { /* もう無い */ } }
  });
  win.on('closed', () => { win = null; });
}

// 埋め込む画面には、アプリ内部の機能を一切渡さない
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (!/^https:\/\//i.test(params.src || '')) ev.preventDefault();
  });
  if (wc.getType() === 'webview') {
    // サイトが別ウィンドウを開く場合は、同じログイン状態の小窓として開く
    wc.setWindowOpenHandler((details) => {
      // 地方競馬用：SPAT4が開く別ウィンドウ（ライブ映像・ライブ投票など）は、窓の中の枠に入れる
      if (IS_NAR && wc.session === session.fromPartition('spat4')) return popupAction(wc, details);
      const { url } = details;
      if (!/^https:\/\//i.test(url)) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { width: 1100, height: 820, autoHideMenuBar: true },
      };
    });
  }
});

// ---- SPAT4が開く別ウィンドウを、窓の中の枠（左上＝映像、右＝投票）に入れる ----
// 別ウィンドウの中身には手を加えない（表示する場所と大きさを決めるだけ）。入力も購入もしない。
const popups = new Map();                        // id → { id, view, wc, slot, name, title, featW, mul, moved }
let popSeq = 0;
const slotRects = { video: null, vote: null };   // 画面側から届く、枠の位置と大きさ
const activePop = { video: null, vote: null };   // 各枠で表に出している別ウィンドウ（null＝元の画面）
let popPrefs = null;                             // 次回も同じ枠・同じ大きさで開くための覚え書き
const popPrefsFile = () => path.join(app.getPath('userData'), 'popups.json');
function loadPopPrefs() {
  if (popPrefs) return popPrefs;
  try { popPrefs = JSON.parse(fs.readFileSync(popPrefsFile(), 'utf8')); } catch (_err) { popPrefs = null; }
  if (!popPrefs || typeof popPrefs !== 'object') popPrefs = {};
  if (!popPrefs.slots || typeof popPrefs.slots !== 'object') popPrefs.slots = {};
  if (!popPrefs.zoom || typeof popPrefs.zoom !== 'object') popPrefs.zoom = {};
  return popPrefs;
}
function savePopPrefs() {
  try { fs.writeFileSync(popPrefsFile(), JSON.stringify(popPrefs)); } catch (_err) { /* 覚えられなくても動く */ }
}
const popKeys = (p) => [p.name ? `n:${p.name}` : '', p.title ? `t:${p.title}` : ''].filter(Boolean);
const isTestLocal = (u) => !!process.env.KEIBA_TEST && /^http:\/\/127\.0\.0\.1[:/]/.test(u);
const popUrlOk = (u) => u === '' || u === 'about:blank' || /^https:\/\//i.test(u) || isTestLocal(u);

function popupAction(opener, details) {
  if (!win || !popUrlOk(details.url || '')) return { action: 'deny' };
  return { action: 'allow', createWindow: (options) => adoptPopup(opener, details, options) };
}

function guessSlot(p, parent) {
  const prefs = loadPopPrefs();
  if (p.name && prefs.slots[`n:${p.name}`]) return prefs.slots[`n:${p.name}`];
  if (parent) return parent.slot;                               // 別ウィンドウがさらに開いたものは、同じ枠に
  const hint = `${p.name} ${p.url}`;
  if (/vote|touhyo|tohyo|bet/i.test(hint)) return 'vote';
  if (/live|movie|video|eizo|stream|player/i.test(hint)) return 'video';
  if (p.featW && p.featW < 900) return 'video';                  // 小さい別ウィンドウは映像とみなす
  return 'vote';
}
function slotByTitle(title) {
  const prefs = loadPopPrefs();
  if (prefs.slots[`t:${title}`]) return prefs.slots[`t:${title}`];
  if (/投票/.test(title)) return 'vote';
  if (/映像|中継|ライブ|LIVE/i.test(title)) return 'video';
  return '';
}

function adoptPopup(opener, details, options) {
  const view = options.webContents
    ? new WebContentsView({ webContents: options.webContents })
    : new WebContentsView({ webPreferences: Object.assign({}, options.webPreferences, { preload: undefined, nodeIntegration: false, contextIsolation: true }) });
  const wc = view.webContents;
  const m = /(?:^|[,\s])width\s*=\s*(\d+)/i.exec(details.features || '');
  const mh = /(?:^|[,\s])height\s*=\s*(\d+)/i.exec(details.features || '');
  const name = details.frameName && !/^_/.test(details.frameName) ? String(details.frameName).slice(0, 80) : '';
  const p = { id: ++popSeq, view, wc, name, url: details.url || '', title: '', featW: m ? +m[1] : 0, featH: mh ? +mh[1] : 0, mul: 1, moved: false };
  const parent = [...popups.values()].find((x) => x.wc === opener);
  p.slot = guessSlot(p, parent);
  p.fixed = !!(name && loadPopPrefs().slots[`n:${name}`]);        // 前に置き場所を決めてあるもの
  if (name && loadPopPrefs().zoom[`n:${name}`]) p.mul = +loadPopPrefs().zoom[`n:${name}`] || 1;
  popups.set(p.id, p);
  activePop[p.slot] = p.id;
  view.setBackgroundColor('#ffffff');
  win.contentView.addChildView(view);

  wc.setWindowOpenHandler((d) => popupAction(wc, d));
  wc.on('will-navigate', (ev, url) => { if (!popUrlOk(url)) ev.preventDefault(); });
  wc.on('page-title-updated', (_ev, title) => {
    p.title = String(title || '').slice(0, 80);
    // 題名がわかった時点で、置き場所を一度だけ見直す（自分で動かしたもの・前に決めたものは動かさない）
    if (!p.moved && !p.fixed && !p.titleChecked && p.title && !/^(about:|https?:)/.test(p.title)) {
      p.titleChecked = true;
      const to = slotByTitle(p.title);
      if (to && to !== p.slot) setPopSlot(p, to);
      const z = loadPopPrefs().zoom[`t:${p.title}`];
      if (z && !(p.name && loadPopPrefs().zoom[`n:${p.name}`])) p.mul = +z || 1;
    }
    layoutPopups();
    sendPopState();
  });
  wc.once('destroyed', () => {
    popups.delete(p.id);
    try { if (win && !win.isDestroyed()) win.contentView.removeChildView(view); } catch (_err) { /* もう無い */ }
    if (activePop[p.slot] === p.id) {
      const rest = [...popups.values()].filter((x) => x.slot === p.slot);
      activePop[p.slot] = rest.length ? rest[rest.length - 1].id : null;
    }
    layoutPopups();
    sendPopState();
  });
  layoutPopups();
  sendPopState();
  return wc;
}

function setPopSlot(p, slot) {
  if (slot !== 'video' && slot !== 'vote') return;
  const from = p.slot;
  if (from === slot) return;
  p.slot = slot;
  if (activePop[from] === p.id) {
    const rest = [...popups.values()].filter((x) => x.slot === from);
    activePop[from] = rest.length ? rest[rest.length - 1].id : null;
  }
  activePop[slot] = p.id;
}

// 枠に合わせた倍率。別ウィンドウの指定の幅がわかるときは、その幅が枠に収まる倍率にする
function popScale(p, r) {
  let fit = 1;
  if (p.featW >= 200) fit = r.width / p.featW;
  // 映像の枠では、縦も切れないように収める
  if (p.slot === 'video' && p.featW >= 200 && p.featH >= 150) fit = Math.min(fit, r.height / p.featH);
  fit = p.slot === 'video' ? Math.max(0.25, Math.min(2, fit)) : Math.max(0.5, Math.min(1, fit));
  return Math.max(0.25, Math.min(3, fit * (p.mul || 1)));
}
function layoutPopups() {
  if (!win || win.isDestroyed()) return;
  const zf = win.webContents.getZoomFactor() || 1;
  for (const p of popups.values()) {
    if (p.wc.isDestroyed()) continue;
    const r = slotRects[p.slot];
    const active = activePop[p.slot] === p.id;
    const show = active && !!r && r.visible && r.width >= 40 && r.height >= 40;
    try {
      p.wc.setAudioMuted(!active);          // 表に出していないものは音を消す
      p.view.setVisible(show);
      if (!show) continue;
      const b = { x: Math.round(r.x * zf), y: Math.round(r.y * zf), width: Math.round(r.width * zf), height: Math.round(r.height * zf) };
      p.view.setBounds(b);
      // 倍率は、この別ウィンドウだけに効く形でかける（同じサイトのほかの画面には影響させない）
      const sc = popScale(p, r) * zf;
      p.scale = sc;
      if (Math.abs(sc - 1) < 0.01) {
        if (p.emu) { p.wc.disableDeviceEmulation(); p.emu = false; }
      } else {
        const vs = { width: Math.max(1, Math.round(b.width / sc)), height: Math.max(1, Math.round(b.height / sc)) };
        p.wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: vs, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: vs, scale: sc });
        p.emu = true;
      }
    } catch (_err) { /* 閉じる途中 */ }
  }
}
function popState() {
  return {
    active: { video: activePop.video, vote: activePop.vote },
    list: [...popups.values()].map((p) => ({ id: p.id, slot: p.slot, title: p.title || p.name || '別ウィンドウ', scale: Math.round((p.scale || 1) * 100) })),
  };
}
function sendPopState() {
  if (win && !win.isDestroyed()) win.webContents.send('popups:state', popState());
}
const popOf = (e, id) => (fromOurWindow(e) ? popups.get(Number(id)) : null);
ipcMain.on('popups:slots', (e, rects) => {
  if (!fromOurWindow(e) || !rects) return;
  for (const k of ['video', 'vote']) {
    const r = rects[k];
    slotRects[k] = r && [r.x, r.y, r.width, r.height].every(Number.isFinite)
      ? { x: r.x, y: r.y, width: r.width, height: r.height, visible: !!r.visible } : null;
  }
  layoutPopups();
});
ipcMain.handle('popups:list', (e) => (fromOurWindow(e) ? popState() : { active: {}, list: [] }));
ipcMain.handle('popups:activate', (e, slot, id) => {
  if (!fromOurWindow(e) || (slot !== 'video' && slot !== 'vote')) return false;
  const p = id == null ? null : popups.get(Number(id));
  activePop[slot] = p && p.slot === slot ? p.id : null;
  layoutPopups();
  sendPopState();
  return true;
});
ipcMain.handle('popups:move', (e, id) => {
  const p = popOf(e, id);
  if (!p) return false;
  setPopSlot(p, p.slot === 'video' ? 'vote' : 'video');
  p.moved = true;
  for (const k of popKeys(p)) loadPopPrefs().slots[k] = p.slot;   // 次も同じ枠に開く
  savePopPrefs();
  layoutPopups();
  sendPopState();
  return true;
});
ipcMain.handle('popups:close', (e, id) => {
  const p = popOf(e, id);
  if (!p) return false;
  try { p.wc.close(); } catch (_err) { /* もう無い */ }
  return true;
});
ipcMain.handle('popups:nav', (e, id, what) => {
  const p = popOf(e, id);
  if (!p) return false;
  try {
    if (what === 'reload') p.wc.reload();
    else if (what === 'back' && p.wc.navigationHistory.canGoBack()) p.wc.navigationHistory.goBack();
  } catch (_err) { return false; }
  return true;
});
ipcMain.handle('popups:zoom', (e, id, dir) => {
  const p = popOf(e, id);
  if (!p) return false;
  p.mul = dir === 0 ? 1 : Math.max(0.3, Math.min(3, (p.mul || 1) * (dir > 0 ? 1.1 : 1 / 1.1)));
  for (const k of popKeys(p)) {
    if (p.mul === 1) delete loadPopPrefs().zoom[k]; else loadPopPrefs().zoom[k] = Math.round(p.mul * 1000) / 1000;
  }
  savePopPrefs();
  layoutPopups();
  sendPopState();
  return true;
});

// ---- 今日のレースと発走時刻、結果（netkeibaのページを1枚ずつ読む） ----
const EXTRACT = require('./extract.js');
const RESULT_EXTRACT = require('./result.js');

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_r, rej) => setTimeout(() => rej(new Error('時間切れ')), ms)),
  ]);
}

// 見えない窓でページを開き、その中でスクリプトを実行して結果を返す。同時には1枚だけ。
let scrapeChain = Promise.resolve();
function scrape(url, script) {
  const run = async () => {
    const w = new BrowserWindow({
      show: false,
      width: 1000,
      height: 800,
      webPreferences: { partition: 'persist:fetch', images: false, contextIsolation: true, nodeIntegration: false },
    });
    try {
      await withTimeout(w.loadURL(url), 20000);
      return await withTimeout(w.webContents.executeJavaScript(script, true), 8000);
    } finally {
      if (!w.isDestroyed()) w.destroy();
    }
  };
  const p = scrapeChain.then(run, run);
  scrapeChain = p.catch(() => {});
  return p;
}

const NETKEIBA = { jra: 'https://race.netkeiba.com', nar: 'https://nar.netkeiba.com' };
const orgOf = (org) => (org === 'nar' ? 'nar' : 'jra');

ipcMain.handle('races:fetch', async (_e, ymd, org) => {
  if (!/^\d{8}$/.test(String(ymd))) return { ok: false, error: '日付の形が正しくありません' };
  const kind = orgOf(org);
  try {
    const testFile = kind === 'nar' ? process.env.KEIBA_TEST_RACES_NAR : process.env.KEIBA_TEST_RACES;
    if (process.env.KEIBA_TEST) {
      const out = testFile ? JSON.parse(fs.readFileSync(testFile, 'utf8')) : { rows: [], venues: [] };
      return { ok: true, rows: Array.isArray(out) ? out : out.rows || [], venues: out.venues || [] };
    }
    const base = `${NETKEIBA[kind]}/top/race_list_sub.html`;
    const first = await scrape(`${base}?kaisai_date=${ymd}`, EXTRACT);
    const rows = [...((first && first.rows) || [])];
    const venues = [...((first && first.venues) || [])];
    // 地方は競馬場ごとにページが分かれている。残りの競馬場を1つずつ読む
    const done = new Set(venues.map((v) => v.code));
    for (const kid of ((first && first.tabs) || [])) {
      if (!/^\d{10}$/.test(kid) || kid.slice(6) !== String(ymd).slice(4)) continue;
      const code = kid.slice(4, 6);
      if (done.has(code)) continue;
      done.add(code);
      try {
        const more = await scrape(`${base}?kaisai_id=${kid}&kaisai_date=${ymd}`, EXTRACT);
        rows.push(...((more && more.rows) || []));
        venues.push(...((more && more.venues) || []));
      } catch (_err) { /* この競馬場は次の回に取り直す */ }
    }
    const seen = new Set();
    return { ok: true, rows: rows.filter((r) => r && !seen.has(r.id) && seen.add(r.id)), venues };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('result:fetch', async (_e, id, org) => {
  if (!/^\d{12}$/.test(String(id))) return { ok: false, reason: 'badid' };
  try {
    if (process.env.KEIBA_TEST) {
      const all = process.env.KEIBA_TEST_RESULTS ? JSON.parse(fs.readFileSync(process.env.KEIBA_TEST_RESULTS, 'utf8')) : {};
      return all[id] || { ok: false, reason: 'notyet' };
    }
    const out = await scrape(`${NETKEIBA[orgOf(org)]}/race/result.html?race_id=${id}`, RESULT_EXTRACT);
    return out && out.ok ? { ok: true, top: out.top, pay: out.pay } : { ok: false, reason: (out && out.reason) || 'notyet' };
  } catch (err) {
    return { ok: false, reason: 'error' };
  }
});

// 映像を「いつものブラウザ」で開く。https のアドレスだけを通す
ipcMain.handle('open:external', async (_e, url) => {
  let u;
  try { u = new URL(String(url)); } catch (_err) { return { ok: false }; }
  if (u.protocol !== 'https:') return { ok: false };
  if (process.env.KEIBA_TEST) {
    require('fs').appendFileSync(path.join(process.env.KEIBA_TEST, 'opened.txt'), u.toString() + '\n');
    return { ok: true };
  }
  try {
    await shell.openExternal(u.toString());
    return { ok: true };
  } catch (_err) {
    return { ok: false };
  }
});

// ---- 投票サイト（即PAT・SPAT4）のIDの保存と入力。暗証番号は扱わない ----
// 保存はWindowsの暗号化（DPAPI）を通す。暗号化が使えない環境では保存しない。
const CRED_SITES = {
  ipat: {
    file: 'ipat-ids.bin',
    isHost: (h) => h === 'www.ipat.jra.go.jp',
    fields: {
      inetId: { label: 'INET-ID', re: /^[A-Za-z0-9]{8}$/, hint: 'INET-IDは半角英数字8桁です。' },
      memberNo: { label: '加入者番号', re: /^[0-9]{8}$/, hint: '加入者番号は半角数字8桁です。' },
      pars: { label: 'P-ARS番号', re: /^[0-9]{4}$/, hint: 'P-ARS番号は半角数字4桁です。' },
    },
  },
  spat4: {
    file: 'spat4-ids.bin',
    isHost: (h) => h === 'spat4.jp' || h.endsWith('.spat4.jp'),
    fields: {
      memberNo: { label: '加入者番号', re: /^[0-9]{4,12}$/, hint: '加入者番号は半角数字で入れてください。' },
      userId: { label: '利用者ID', re: /^[A-Za-z0-9]{4,12}$/, hint: '利用者IDは半角英数字で入れてください。' },
    },
  },
};
// 扱う投票サイトはアプリの種類で決まる（中央競馬用＝即PAT、地方競馬用＝SPAT4）。画面からの指定では変えられない
const credSiteName = () => (IS_NAR ? 'spat4' : 'ipat');
const credSite = () => CRED_SITES[credSiteName()];
const credFile = (site) => path.join(app.getPath('userData'), credSite(site).file);
const fromOurWindow = (e) => !!win && e.sender === win.webContents;
function readCred(site) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const obj = JSON.parse(safeStorage.decryptString(fs.readFileSync(credFile(site))));
    return obj && typeof obj === 'object' ? obj : null;
  } catch (_err) {
    return null;
  }
}
ipcMain.handle('cred:status', (e, site) => {
  if (!fromOurWindow(e)) return { available: false, items: [] };
  const c = readCred(site);
  const fields = credSite(site).fields;
  return {
    available: safeStorage.isEncryptionAvailable(),
    items: c ? Object.keys(fields).filter((k) => c[k]).map((k) => fields[k].label) : [],
  };
});
ipcMain.handle('cred:save', (e, site, v) => {
  if (!fromOurWindow(e)) return { ok: false, error: '保存できません。' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'このPCでは暗号化が使えないため、保存しません。' };
  const fields = credSite(site).fields;
  const out = {};
  for (const [k, f] of Object.entries(fields)) {
    const val = String((v && v[k]) || '').trim();
    if (val && !f.re.test(val)) return { ok: false, error: f.hint };
    out[k] = val;
  }
  if (!Object.values(out).some(Boolean)) return { ok: false, error: '1つも入力されていません。' };
  try {
    fs.writeFileSync(credFile(site), safeStorage.encryptString(JSON.stringify(out)), { mode: 0o600 });
    return { ok: true };
  } catch (_err) {
    return { ok: false, error: '保存に失敗しました。' };
  }
});
ipcMain.handle('cred:clear', (e, site) => {
  if (!fromOurWindow(e)) return { ok: false };
  try { fs.unlinkSync(credFile(site)); } catch (_err) { /* 無ければそれでよい */ }
  return { ok: true };
});
ipcMain.handle('cred:fill', async (e, site, wcId) => {
  if (!fromOurWindow(e)) return { ok: false, reason: 'nohost' };
  const c = readCred(site);
  if (!c) return { ok: false, reason: 'nosaved' };
  const cfg = credSite(site);
  const wc = webContents.fromId(Number(wcId));
  // 入れる先は、その投票サイトの本物のページ（https）だけ。似た名前の別サイトには入れない
  const isSite = (u) => {
    try { const x = new URL(u); return x.protocol === 'https:' && cfg.isHost(x.hostname); } catch (_err) { return false; }
  };
  if (!wc || wc.isDestroyed() || wc.getType() !== 'webview' || !isSite(wc.getURL())) return { ok: false, reason: 'nohost' };
  const values = {};
  for (const k of Object.keys(cfg.fields)) values[k] = c[k] || '';
  const code = buildFillScript(values, credSiteName(site));
  const filled = new Set();
  let pin = false;
  let reason = 'nofield';
  for (const frame of wc.mainFrame.framesInSubtree) {
    if (!isSite(frame.url)) continue;
    try {
      const r = await frame.executeJavaScript(code, true);
      (r.filled || []).forEach((k) => filled.add(k));
      pin = pin || !!r.pin;
      if (r.reason === 'ambiguous') reason = 'ambiguous';
    } catch (_err) { /* この枠は飛ばす */ }
  }
  if (!filled.size) return { ok: false, reason };
  return { ok: true, filled: [...filled].map((k) => cfg.fields[k].label), pin };
});

// ---- 知らせの音に使う、自分の音声ファイル（1回目用・2回目用） ----
const SOUND_EXT = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.aac': 'audio/aac', '.flac': 'audio/flac', '.webm': 'audio/webm',
};
const soundDir = () => path.join(app.getPath('userData'), 'sounds');
const soundSlot = (v) => (Number(v) === 2 ? 2 : Number(v) === 1 ? 1 : 0);
function soundFile(slot) {
  try { return fs.readdirSync(soundDir()).find((n) => n.startsWith(`alert${slot}.`)) || null; } catch (_err) { return null; }
}
ipcMain.handle('sound:save', (e, slot, name, bytes) => {
  const n = soundSlot(slot);
  if (!fromOurWindow(e) || !n) return { ok: false, error: '保存できません。' };
  const ext = path.extname(String(name || '')).toLowerCase();
  if (!SOUND_EXT[ext]) return { ok: false, error: '使えるのは mp3・wav・ogg・m4a・aac・flac・webm の音声ファイルです。' };
  let buf;
  try { buf = Buffer.from(bytes); } catch (_err) { return { ok: false, error: 'ファイルを読めませんでした。' }; }
  if (!buf.length) return { ok: false, error: 'ファイルが空です。' };
  if (buf.length > 8 * 1024 * 1024) return { ok: false, error: 'ファイルが大きすぎます（8MBまで）。' };
  try {
    fs.mkdirSync(soundDir(), { recursive: true });
    const old = soundFile(n);
    if (old) fs.unlinkSync(path.join(soundDir(), old));
    fs.writeFileSync(path.join(soundDir(), `alert${n}${ext}`), buf);
    return { ok: true };
  } catch (_err) {
    return { ok: false, error: '保存に失敗しました。' };
  }
});
ipcMain.handle('sound:load', (e, slot) => {
  const n = soundSlot(slot);
  if (!fromOurWindow(e) || !n) return { ok: false };
  const file = soundFile(n);
  if (!file) return { ok: false };
  try {
    return { ok: true, mime: SOUND_EXT[path.extname(file).toLowerCase()] || 'audio/mpeg', data: fs.readFileSync(path.join(soundDir(), file)) };
  } catch (_err) {
    return { ok: false };
  }
});
ipcMain.handle('sound:clear', (e, slot) => {
  const n = soundSlot(slot);
  if (!fromOurWindow(e) || !n) return { ok: false };
  const file = soundFile(n);
  try { if (file) fs.unlinkSync(path.join(soundDir(), file)); } catch (_err) { /* 無ければそれでよい */ }
  return { ok: true };
});

// ---- 自動更新 ----
// 起動時に1回だけ新しい版を確認し、あれば裏でダウンロードする。勝手には再起動しない。
// 画面の「再起動して更新」を押すか、アプリを閉じたときに入る。
let updater = null;
let updateState = { state: 'idle' };
function setUpdateState(st) {
  updateState = st;
  if (win && !win.isDestroyed()) win.webContents.send('update:state', st);
}
function setupUpdater() {
  if (!app.isPackaged || process.env.KEIBA_TEST) return;
  try { updater = require('electron-updater').autoUpdater; } catch (_err) { return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => setUpdateState({ state: 'checking' }));
  updater.on('update-not-available', () => setUpdateState({ state: 'latest' }));
  updater.on('update-available', (info) => setUpdateState({ state: 'downloading', version: info && info.version }));
  updater.on('update-downloaded', (info) => setUpdateState({ state: 'ready', version: info && info.version }));
  updater.on('error', () => setUpdateState({ state: 'error' }));
  updater.checkForUpdates().catch(() => setUpdateState({ state: 'error' }));
}
ipcMain.handle('update:state', () => updateState);
ipcMain.handle('update:install', (e) => {
  if (!win || e.sender !== win.webContents) return false;
  if (!updater || updateState.state !== 'ready') return false;
  updater.quitAndInstall(true, true);
  return true;
});

ipcMain.handle('app:version', () => app.getVersion());

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  // 中央競馬用のアプリは SPAT4 を扱わなくなったので、前の版で保存したSPAT4のIDは消す
  if (!IS_NAR) {
    try { fs.unlinkSync(path.join(app.getPath('userData'), 'spat4-ids.bin')); } catch (_err) { /* 無ければそれでよい */ }
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: '表示',
      submenu: [
        { role: 'reload', label: '窓全体を読み込み直す' },
        { role: 'togglefullscreen', label: '全画面' },
        { role: 'toggleDevTools', label: '開発者ツール' },
        { type: 'separator' },
        { role: 'quit', label: '終了' },
      ],
    },
  ]));
  setupSessions();
  createWindow();
  setupUpdater();
  if (process.env.KEIBA_TEST) {
    global.__kwPopups = popups;
    try { require('./test/hook.js')(() => win); } catch (e) { console.error('test hook', e); }
  }
});

app.on('window-all-closed', () => app.quit());
