'use strict';
// netkeibaの開催一覧のページ（中央・地方）から、レースのIDと発走時刻、競馬場ごとの天気と馬場を取り出すスクリプト（ページの中で実行する）
module.exports = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  let lis = [...document.querySelectorAll('li.RaceList_DataItem')];
  if (!lis.length) {
    lis = [...document.querySelectorAll('li')].filter(
      (li) => li.querySelector('a[href*="race_id="]') && !li.querySelector('li'));
  }
  const rows = [], seen = new Set();
  for (const li of lis) {
    const a = li.querySelector('a[href*="race_id="]');
    if (!a) continue;
    const m = (a.getAttribute('href') || '').match(/race_id=(\\d{12})/);
    if (!m || seen.has(m[1])) continue;
    const text = clean(li.innerText || li.textContent);
    const t = text.match(/(\\d{1,2}):(\\d{2})/);
    if (!t) continue;
    const el = li.querySelector('.ItemTitle, .RaceList_ItemTitle');
    let name = el ? clean(el.textContent) : '';
    if (name.includes('\\uFFFD')) name = '';
    seen.add(m[1]);
    rows.push({ id: m[1], time: t[1].padStart(2, '0') + ':' + t[2], name });
  }
  const venues = [], seenV = new Set();
  for (const dl of document.querySelectorAll('dl')) {
    const dt = dl.querySelector('dt');
    const a = dl.querySelector('a[href*="race_id="]');
    if (!dt || !a) continue;
    const m = (a.getAttribute('href') || '').match(/race_id=(\\d{12})/);
    if (!m) continue;
    const code = m[1].slice(4, 6);
    if (seenV.has(code)) continue;
    seenV.add(code);
    const text = clean(dt.innerText || dt.textContent);
    const img = dt.querySelector('img[alt]');
    const pm = text.match(/\\d+\\s*回\\s*(\\S+?)\\s*\\d+\\s*日目/);
    venues.push({
      code,
      name: pm ? pm[1] : '',
      weather: img ? clean(img.getAttribute('alt')) : '',
      turf: (text.match(/芝[^:：]*[:：]\\s*([良稍重不])/) || [])[1] || '',
      dirt: (text.match(/ダ[^:：]*[:：]\\s*([良稍重不])/) || [])[1] || '',
    });
  }
  // 地方のページは競馬場ごとに分かれているので、ほかの競馬場の番号も返す
  const tabs = [...new Set([...document.querySelectorAll('a[href*="kaisai_id="]')]
    .map((a) => ((a.getAttribute('href') || '').match(/kaisai_id=(\\d{10})/) || [])[1]).filter(Boolean))];
  return { rows, venues, tabs };
})()`;
