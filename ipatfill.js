'use strict';
// 投票サイト（即PAT・SPAT4）のログイン画面で、保存したIDを入力欄に入れるスクリプトを作る。
// 暗証番号は入れない。ログインボタンも押さない。どの欄か確信が持てないときは何も入れない。

// サイトごとの入力欄の見分け方。names＝入力欄の名前、words＝入力欄のそばに書かれている文字
const SITES = {
  ipat: {
    keys: {
      inetId: { names: ['inetid'], words: ['INET'] },
      memberNo: { names: ['i'], words: ['加入者'] },
      pars: { names: ['r'], words: ['P-ARS', 'P－ARS', 'Ｐ－ＡＲＳ', 'ＰＡＲＳ', 'PARS'] },
      pin: { names: ['p'], words: ['暗証'] },
    },
    // i・p・r のような短い名前は、3つそろっているときだけ信用する
    nameGroups: [['memberNo', 'pin', 'pars']],
    order: ['inetId', 'memberNo', 'pars'],
  },
  spat4: {
    keys: {
      memberNo: { names: ['membernumr'], words: ['加入者'] },
      userId: { names: ['memberidr'], words: ['利用者'] },
      pin: { names: ['memberpassr'], words: ['暗証'] },
    },
    nameGroups: [],
    order: ['memberNo', 'userId'],
  },
};

function fill(v, cfg) {
  const KEYS = cfg.keys;
  const inputs = [...document.querySelectorAll('input')].filter((el) => {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'password', 'tel', 'number'].includes(t)) return false;
    if (el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (!inputs.length) return { filled: [], pin: false, reason: 'nofield' };

  // その入力欄だけを含む、いちばん外側の囲み（行など）の文字と、入力欄自身の説明を見出しとして使う
  const labelOf = (el) => {
    let text = '';
    let n = el.parentElement;
    for (let d = 0; n && d < 6; d++, n = n.parentElement) {
      if (inputs.filter((x) => n.contains(x)).length > 1) break;
      const t = (n.textContent || '').replace(/\s+/g, '');
      if (t) text = t;
    }
    const own = ['placeholder', 'aria-label', 'title'].map((a) => el.getAttribute(a) || '').join('');
    let forLabel = '';
    if (el.id) {
      const lab = document.querySelector('label[for="' + String(el.id).replace(/["\\]/g, '') + '"]');
      if (lab) forLabel = (lab.textContent || '').replace(/\s+/g, '');
    }
    return (text + own + forLabel).toUpperCase();
  };

  const found = {};
  const byName = (k) => inputs.find((x) => KEYS[k].names.includes(String(x.name || '').toLowerCase()));
  const grouped = new Set((cfg.nameGroups || []).flat());
  for (const k of Object.keys(KEYS)) {
    if (grouped.has(k)) continue;
    const el = byName(k);
    if (el) found[k] = el;
  }
  for (const group of (cfg.nameGroups || [])) {
    const els = group.map(byName);
    if (els.every(Boolean)) group.forEach((k, i) => { found[k] = els[i]; });
  }

  // 名前で決まらなかった分は、見出しの文字で探す（1つに決まるときだけ）
  for (const k of Object.keys(KEYS)) {
    if (found[k]) continue;
    const c = inputs.filter((x) => KEYS[k].words.some((w) => labelOf(x).includes(w.toUpperCase())));
    if (c.length === 1) found[k] = c[0];
  }

  // 同じ欄が2つの項目に当たったら、取り違えのおそれがあるので何も入れない
  const els = Object.values(found);
  if (new Set(els).size !== els.length) return { filled: [], pin: false, reason: 'ambiguous' };

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const put = (el, val) => {
    if (el.maxLength > 0 && val.length > el.maxLength) return false;
    setter.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const filled = [];
  for (const k of cfg.order) {
    if (found[k] && v[k] && put(found[k], v[k])) filled.push(k);
  }
  if (found.pin) found.pin.focus();
  else if (filled.length === 1) found[filled[0]].focus();
  return { filled, pin: !!found.pin, reason: filled.length ? '' : 'nofield' };
}

module.exports = function buildFillScript(values, site) {
  const cfg = SITES[site === 'spat4' ? 'spat4' : 'ipat'];
  return `(${fill.toString()})(${JSON.stringify(values)}, ${JSON.stringify(cfg)})`;
};
