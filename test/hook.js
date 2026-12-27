'use strict';
// 動作確認用。配布するexeには入れない。
const fs = require('fs');
const path = require('path');
module.exports = (getWin) => {
  const out = process.env.KEIBA_TEST;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Linuxの確認環境には鍵の保管庫が無いので、確認のときだけ簡易の暗号化を使う（Windowsでは使わない）
  try { require('electron').safeStorage.setUsePlainTextEncryption(true); } catch (e) { /* Linux以外では無い */ }
  (async () => {
    await wait(7000);
    const win = getWin();
    const shot = async (name) => fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code, true);
    await shot('shot1.png');
    const info1 = await js(`({
      races: [...document.querySelectorAll('#raceList .race')].map(e => e.className + ' | ' + e.innerText.replace(/\\s+/g,' ')),
      next: document.getElementById('next').className + ' | ' + document.getElementById('next').innerText.replace(/\\s+/g,' '),
      tabs: [...document.querySelectorAll('.tab')].map(e => e.innerText.replace(/\\s+/g,' ')),
      webviews: [...document.querySelectorAll('webview')].map(w => ({p: w.getAttribute('partition'), src: w.getAttribute('src'), cls: w.className, ready: !!w._ready})),
      errs: [...document.querySelectorAll('.err')].map(e => e.hidden ? '' : e.innerText),
      msg: document.getElementById('raceMsg').innerText,
      unit: {
        manual: window.__kw.parseManual('中山 11R 15:40 有馬記念\\n阪神12R 16:05\\n京都　3 Ｒ 9:05 テスト\\nだめな行'),
        rows: window.__kw.rowsFromFetch([{id:'202606050811',time:'15:40',name:'有馬記念'},{id:'202699050811',time:'15:40'},{id:'x',time:'1'}]),
        rem: [window.__kw.fmtRemain(754000), window.__kw.fmtRemain(3725000), window.__kw.fmtRemain(-5)],
        url: [window.__kw.normalizeUrl('youtube.com/watch?v=abc'), window.__kw.normalizeUrl('http://a.b'), window.__kw.normalizeUrl('javascript:alert(1)'), window.__kw.isLoginLike('https://claude.ai/login?x'), window.__kw.isLoginLike('https://claude.ai/chat/abc')],
      }
    })`);
    fs.writeFileSync(path.join(out, 'info1.json'), JSON.stringify(info1, null, 1));
    // IDの保存まわり（にせの番号で確かめ、最後に消す）
    const cred = await js(`(async () => {
      const k = window.keiba, out = {};
      out.before = await k.credStatus();
      out.badInet = await k.credSave({ inetId: 'abc', memberNo: '', pars: '' });
      out.badPars = await k.credSave({ inetId: '', memberNo: '', pars: '12a4' });
      out.empty = await k.credSave({ inetId: '', memberNo: '', pars: '' });
      out.save = await k.credSave({ inetId: 'AB12CD34', memberNo: '12345678', pars: '9876' });
      out.after = await k.credStatus();
      const wv = document.querySelector('#iViews webview');
      out.fill = await k.credFill(wv.getWebContentsId());
      const cv = document.querySelector('#cViews webview');
      out.fillWrongPane = await k.credFill(cv.getWebContentsId());
      document.getElementById('iCred').click();
      await new Promise(r => setTimeout(r, 400));
      out.panelMsg = document.getElementById('crMsg').textContent;
      out.fillBtnDisabled = document.getElementById('iFill').disabled;
      return out;
    })()`);
    const credFilePath = path.join(require('electron').app.getPath('userData'), 'ipat-ids.bin');
    cred.fileHasPlain = fs.existsSync(credFilePath) ? /AB12CD34|12345678|9876/.test(fs.readFileSync(credFilePath).toString('latin1')) : 'nofile';
    await shot('shot-cred.png');
    cred.clear = await js(`window.keiba.credClear()`);
    cred.final = await js(`window.keiba.credStatus()`);
    cred.fileGone = !fs.existsSync(credFilePath);
    await js(`document.getElementById('crClose').click()`);
    fs.writeFileSync(path.join(out, 'cred.json'), JSON.stringify(cred, null, 1));
    if (process.env.KEIBA_TEST_URL) {
      await js(`(() => { const i = document.getElementById('cUrl'); i.value = ${JSON.stringify(process.env.KEIBA_TEST_URL)}; i.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'}));
        const v = document.getElementById('vUrl'); v.value = ${JSON.stringify(process.env.KEIBA_TEST_URL)}; v.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'})); })()`);
      await wait(12000);
      await shot('shot2.png');
      const info2 = await js(`({
        webviews: [...document.querySelectorAll('webview')].map(w => ({p: w.getAttribute('partition'), ready: !!w._ready, url: (() => { try { return w.getURL(); } catch (e) { return 'ERR ' + e.message; } })(), title: (() => { try { return w.getTitle(); } catch (e) { return ''; } })()})),
        errs: [...document.querySelectorAll('.err')].map(e => e.hidden ? '' : e.innerText),
        cUrl: document.getElementById('cUrl').value, vUrl: document.getElementById('vUrl').value,
        saved: JSON.parse(localStorage.getItem('kw.state.v1') || '{}'),
      })`);
      fs.writeFileSync(path.join(out, 'info2.json'), JSON.stringify(info2, null, 1));
      await js(`document.getElementById('vOpenExt').click()`);
      await wait(1500);
      const info3 = await js(`({ mute: document.getElementById('vMute').textContent, btn: document.getElementById('vOpenExt').textContent })`);
      fs.writeFileSync(path.join(out, 'info3.json'), JSON.stringify(info3));
      await shot('shot3.png');
    }
    require('electron').app.quit();
  })().catch((e) => { console.error('HOOK ERROR', e); require('electron').app.exit(1); });
};
