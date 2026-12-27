'use strict';
// netkeibaの開催一覧のページから、レースのIDと発走時刻を取り出すスクリプト（ページの中で実行する）
module.exports = `(() => {
  let lis = [...document.querySelectorAll('li.RaceList_DataItem')];
  if (!lis.length) {
    lis = [...document.querySelectorAll('li')].filter(
      (li) => li.querySelector('a[href*="race_id="]') && !li.querySelector('li'));
  }
  const out = [], seen = new Set();
  for (const li of lis) {
    const a = li.querySelector('a[href*="race_id="]');
    if (!a) continue;
    const m = (a.getAttribute('href') || '').match(/race_id=(\\d{12})/);
    if (!m || seen.has(m[1])) continue;
    const text = (li.innerText || li.textContent || '').replace(/\\s+/g, ' ').trim();
    const t = text.match(/(\\d{1,2}):(\\d{2})/);
    if (!t) continue;
    const el = li.querySelector('.ItemTitle, .RaceList_ItemTitle');
    let name = el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
    if (name.includes('\\uFFFD')) name = '';
    seen.add(m[1]);
    out.push({ id: m[1], time: t[1].padStart(2, '0') + ':' + t[2], name });
  }
  return out;
})()`;