'use strict';
// netkeibaのレース結果のページから、1〜3着と払戻金を取り出すスクリプト（ページの中で実行する）。
// 表の見出しの文字で探すので、見た目の作りが少し変わっても動く。確定前は ok:false を返す。
module.exports = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const rt = [...document.querySelectorAll('table')].find((t) => {
    const h = clean((t.querySelector('thead') || t.querySelector('tr') || t).textContent);
    return h.includes('着順') && h.includes('馬番') && h.includes('馬名');
  });
  if (!rt) return { ok: false, reason: 'notable' };
  const headRow = rt.querySelector('thead tr') || rt.querySelector('tr');
  const head = [...headRow.children].map((c) => clean(c.textContent));
  const iRank = head.findIndex((h) => h.includes('着順'));
  const iNum = head.findIndex((h) => h.includes('馬番'));
  const iName = head.findIndex((h) => h.includes('馬名'));
  const top = [];
  for (const tr of rt.querySelectorAll('tr')) {
    const c = [...tr.children];
    if (c.length <= Math.max(iRank, iNum, iName)) continue;
    const rank = clean(c[iRank].textContent), num = clean(c[iNum].textContent);
    if (/^[123]$/.test(rank) && /^\\d{1,2}$/.test(num)) top.push({ rank: +rank, num: +num, name: clean(c[iName].textContent) });
  }
  top.sort((a, b) => a.rank - b.rank);
  const KINDS = { '単勝': 1, '複勝': 1, '枠連': 2, '枠単': 2, '馬連': 2, 'ワイド': 2, '馬単': 2, '3連複': 3, '3連単': 3 };
  const numbersOf = (td) => {
    const leaves = [...td.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => clean(e.textContent)).filter((s) => /^\\d{1,2}$/.test(s));
    if (leaves.length) return leaves.map(Number);
    return ((td.innerText || td.textContent || '').match(/\\d+/g) || []).map(Number);
  };
  const pay = {};
  for (const tr of document.querySelectorAll('tr')) {
    const th = tr.querySelector('th');
    if (!th) continue;
    const kind = clean(th.textContent).replace('３', '3').replace('三連', '3連').replace('馬複', '馬連').replace('枠複', '枠連');
    if (!(kind in KINDS) || pay[kind]) continue;
    const tds = tr.querySelectorAll('td');
    if (tds.length < 2) continue;
    const nums = numbersOf(tds[0]);
    const yens = ((tds[1].innerText || tds[1].textContent || '').match(/[\\d,]+(?=\\s*円)/g) || []).map((s) => +s.replace(/,/g, ''));
    const n = KINDS[kind], list = [];
    for (let i = 0; i < yens.length; i++) {
      const g = nums.slice(i * n, i * n + n);
      if (g.length === n) list.push({ nums: g, yen: yens[i] });
    }
    if (list.length) pay[kind] = list;
  }
  if (top.length < 3 || top[0].rank !== 1 || !pay['単勝']) return { ok: false, reason: 'notyet' };
  return { ok: true, top, pay };
})()`;
