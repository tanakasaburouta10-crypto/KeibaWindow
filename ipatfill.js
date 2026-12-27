'use strict';
// 即PATのログイン画面で、保存したID（INET-ID・加入者番号・P-ARS番号）を入力欄に入れるスクリプトを作る。
// 暗証番号は入れない。ログインボタンも押さない。どの欄か確信が持てないときは何も入れない。

function fill(v) {
  const KEYS = {
    inetId: { names: ['inetid'], words: ['INET'] },
    memberNo: { names: ['i'], words: ['加入者'] },
    pars: { names: ['r'], words: ['P-ARS', 'P－ARS', 'Ｐ－ＡＲＳ', 'ＰＡＲＳ', 'PARS'] },
    pin: { names: ['p'], words: ['暗証'] },
  };
  const inputs = [...document.querySelectorAll('input')].filter((el) => {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'password', 'tel', 'number'].includes(t)) return false;
    if (el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (!inputs.length) return { filled: [], pin: false, reason: 'nofield' };

  // その入力欄だけを含む、いちばん外側の囲み（行など）の文字を見出しとして使う
  const labelOf = (el) => {
    let text = '';
    let n = el.parentElement;
    for (let d = 0; n && d < 6; d++, n = n.parentElement) {
      if (inputs.filter((x) => n.contains(x)).length > 1) break;
      const t = (n.textContent || '').replace(/\s+/g, '');
      if (t) text = t;
    }
    return text.toUpperCase();
  };

  const found = {};
  const byName = (k) => inputs.find((x) => KEYS[k].names.includes(String(x.name || '').toLowerCase()));
  // 名前で探す。i・p・r は3つそろっているときだけ信用する
  const inet = byName('inetId');
  if (inet) found.inetId = inet;
  const ni = byName('memberNo'), np = byName('pin'), nr = byName('pars');
  if (ni && np && nr) { found.memberNo = ni; found.pin = np; found.pars = nr; }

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
  for (const k of ['inetId', 'memberNo', 'pars']) {
    if (found[k] && v[k] && put(found[k], v[k])) filled.push(k);
  }
  if (found.pin) found.pin.focus();
  else if (filled.length === 1 && filled[0] === 'inetId') found.inetId.focus();
  return { filled, pin: !!found.pin, reason: filled.length ? '' : 'nofield' };
}

module.exports = function buildFillScript(values) {
  return `(${fill.toString()})(${JSON.stringify(values)})`;
};
