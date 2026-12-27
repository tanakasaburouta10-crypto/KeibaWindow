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
    // 0.4.0 で足した機能の確認
    const feat = await js(`(async () => {
      const o = {};
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      o.venueBar = [...document.querySelectorAll('#venueBar .chip')].map(b => b.innerText.replace(/\\s+/g, ' ') + ' [' + b.getAttribute('aria-pressed') + ']');
      o.results = [...document.querySelectorAll('#raceList .race')].map(e => e.querySelector('.who').innerText + ' => ' + e.querySelector('.res').innerText + ' || ' + e.querySelector('.res').title.replace(/\\n/g, ' / '));
      o.buttons = [...document.querySelectorAll('#raceList .race')].slice(0, 2).map(e => [...e.querySelectorAll('.post button')].map(b => b.innerText + (getComputedStyle(b).display === 'none' ? '(隠)' : '')).join(','));
      // 出馬表を開く
      [...document.querySelectorAll('#raceList .race')].find(e => e.innerText.includes('有馬記念')).querySelector('.post button').click();
      await wait(300);
      o.tabsAfterOpen = [...document.querySelectorAll('.tab')].map(e => e.className.includes('active') ? '*' + e.innerText : e.innerText);
      o.raceTab = window.__kw.state.tabs.filter(t => t.part === 'web');
      o.raceView = [...document.querySelectorAll('#cViews webview')].map(w => w.getAttribute('partition') + ' ' + w.getAttribute('src'));
      // 競馬場の絞り込み
      document.querySelectorAll('#venueBar .chip')[1].click();
      await wait(400);
      o.afterFilter = [...document.querySelectorAll('#raceList .race .who')].map(e => e.innerText);
      o.nextAfterFilter = document.getElementById('nRace').innerText;
      document.querySelectorAll('#venueBar .chip')[1].click();
      await wait(400);
      // 知らせる時刻
      document.getElementById('btnSettings').click();
      const a1 = document.getElementById('setA1'), a2 = document.getElementById('setA2');
      o.alertsBefore = [a1.value, a2.value, [...document.querySelectorAll('#raceList .race')].map(e => e.className).join('|')];
      a1.value = '3'; a2.value = '10'; a2.dispatchEvent(new Event('change'));
      await wait(400);
      o.alertsAfter = [a1.value, a2.value, window.__kw.state.alert1, window.__kw.state.alert2, [...document.querySelectorAll('#raceList .race')].map(e => e.className).join('|')];
      // 読み上げの文
      const st = document.getElementById('spText'); st.value = '{場}の{R}レース「{名}」、あと{分}分'; st.dispatchEvent(new Event('change'));
      o.speech = window.__kw.speechText({ venue: '中山', r: 11, name: '有馬記念' }, 10);
      o.voices = document.getElementById('spVoice').options.length + ' / ' + document.getElementById('spMsg').innerText;
      document.getElementById('spTest').click();
      // 配置
      const before = [window.__kw.state.left, window.__kw.state.right, window.__kw.state.videoH, window.__kw.state.videoFolded];
      document.getElementById('loName').value = 'テスト配置'; document.getElementById('loSave').click();
      const sel = document.getElementById('layoutSel');
      o.layoutOptions = [...sel.options].map(x => x.textContent);
      sel.value = '2'; sel.dispatchEvent(new Event('change'));
      await wait(300);
      o.layoutPat = [window.__kw.state.left, window.__kw.state.right, window.__kw.state.videoH, window.__kw.state.videoFolded];
      o.loList = document.getElementById('loList').innerText.replace(/\\s+/g, ' ');
      o.before = before;
      return o;
    })()`);
    fs.writeFileSync(path.join(out, 'feat.json'), JSON.stringify(feat, null, 1));
    // 0.5.0 で足した機能の確認（地方競馬、締切の時刻、投票の枠の切り替え、自分の音）
    const nar = await js(`(async () => {
      const o = {};
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const rowsText = () => [...document.querySelectorAll('#raceList .race')].map(e => e.querySelector('.who').innerText + ' ' + e.querySelector('.post span').innerText.replace(/\\s+/g, ' '));
      document.getElementById('orgNar').click();
      await wait(900);
      o.rows = rowsText();
      o.venueBar = [...document.querySelectorAll('#venueBar .chip')].map(b => b.innerText.replace(/\\s+/g, ' '));
      o.msg = document.getElementById('raceMsg').innerText;
      const d = document.getElementById('dlNar'); d.value = '4'; d.dispatchEvent(new Event('change'));
      await wait(400);
      o.rowsAfterDl = rowsText().filter(t => /高知|大井/.test(t));
      const kochi = [...document.querySelectorAll('#raceList .race')].find(e => e.innerText.includes('高知'));
      kochi.querySelector('.post button').click();
      await wait(300);
      o.narTab = window.__kw.state.tabs.filter(t => t.part === 'web').map(t => t.url);
      document.getElementById('vpSpat').click();
      await wait(400);
      o.vote = [...document.querySelectorAll('#iViews webview')].map(w => w.getAttribute('partition') + ' ' + w.getAttribute('src') + ' ' + w.className);
      document.getElementById('iCred').click();
      await wait(300);
      o.spat = [document.getElementById('iFill').hidden, document.getElementById('iCred').hidden, document.getElementById('iMsg').innerText, document.getElementById('vpSpat').getAttribute('aria-pressed'), document.getElementById('crTitle').innerText, [...document.querySelectorAll('#crFields label')].map(l => l.innerText).join('/')];
      document.getElementById('crClose').click();
      document.getElementById('vpIpat').click();
      await wait(300);
      o.ipat = [document.getElementById('iFill').hidden, document.getElementById('iMsg').innerText, [...document.querySelectorAll('#iViews webview')].map(w => w.className).join(',')];
      // 自分の音：短いWAVを作って保存・読み込み・消去
      const n = 800, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
      const str = (off, t) => [...t].forEach((c, i) => dv.setUint8(off + i, c.charCodeAt(0)));
      str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
      dv.setUint32(24, 8000, true); dv.setUint32(28, 16000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin(i / 3) * 8000), true);
      o.soundBad = await window.keiba.soundSave(1, 'だめ.exe', new Uint8Array([1, 2, 3]));
      o.soundSave = await window.keiba.soundSave(1, 'テスト音.wav', new Uint8Array(buf));
      const l = await window.keiba.soundLoad(1);
      o.soundLoad = { ok: l.ok, mime: l.mime, len: l.data ? l.data.length : 0 };
      // 画面から選んだときの流れ
      const dt = new DataTransfer(); dt.items.add(new File([buf], '選んだ音.wav', { type: 'audio/wav' }));
      const fi = document.getElementById('sndFile');
      document.getElementById('snd2').value = 'file'; document.getElementById('snd2').dispatchEvent(new Event('change'));
      fi.files = dt.files; fi.dispatchEvent(new Event('change'));
      await wait(800);
      o.pick = [window.__kw.state.sound.s2, window.__kw.state.sound.file2, !!window.__kw.customSound[2], document.getElementById('snd2Name').innerText, document.getElementById('sndMsg').innerText];
      window.__kw.state.sound.s1 = 'chime';
      const t0 = Date.now(); await window.__kw.playSound(1); o.toneMs = Date.now() - t0;
      o.soundClear = [await window.keiba.soundClear(1), await window.keiba.soundClear(2), (await window.keiba.soundLoad(1)).ok];
      o.sndOptions = [...document.getElementById('snd1').options].map(x => x.textContent);
      return o;
    })()`);
    fs.writeFileSync(path.join(out, 'nar.json'), JSON.stringify(nar, null, 1));
    await shot('shot-settings.png');
    await js(`(async () => { document.getElementById('setClose').click(); const sel = document.getElementById('layoutSel'); sel.value = '1'; sel.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 500)); })()`);
    await shot('shot-layout-video.png');
    await js(`(() => { const sel = document.getElementById('layoutSel'); sel.value = '0'; sel.dispatchEvent(new Event('change')); })()`);
    await wait(500);
    await shot('shot-main.png');
    // IDの保存まわり（にせの番号で確かめ、最後に消す）
    const cred = await js(`(async () => {
      const k = window.keiba, out = {};
      out.before = await k.credStatus('ipat');
      out.badInet = await k.credSave('ipat', { inetId: 'abc', memberNo: '', pars: '' });
      out.badPars = await k.credSave('ipat', { inetId: '', memberNo: '', pars: '12a4' });
      out.empty = await k.credSave('ipat', { inetId: '', memberNo: '', pars: '' });
      out.save = await k.credSave('ipat', { inetId: 'AB12CD34', memberNo: '12345678', pars: '9876' });
      out.after = await k.credStatus('ipat');
      const wv = document.querySelector('#iViews webview');
      out.fill = await k.credFill('ipat', wv.getWebContentsId());
      const cv = document.querySelector('#cViews webview');
      out.fillWrongPane = await k.credFill('ipat', cv.getWebContentsId());
      // SPAT4 は別のファイルに保存する
      out.spatBad = await k.credSave('spat4', { memberNo: '12ab', userId: '' });
      out.spatSave = await k.credSave('spat4', { memberNo: '1234567890', userId: 'user1234' });
      out.spatStatus = await k.credStatus('spat4');
      out.spatFillOnIpat = await k.credFill('spat4', wv.getWebContentsId());
      document.getElementById('iCred').click();
      await new Promise(r => setTimeout(r, 400));
      out.panelMsg = document.getElementById('crMsg').textContent;
      out.fillBtnDisabled = document.getElementById('iFill').disabled;
      return out;
    })()`);
    const credFilePath = path.join(require('electron').app.getPath('userData'), 'ipat-ids.bin');
    cred.fileHasPlain = fs.existsSync(credFilePath) ? /AB12CD34|12345678|9876/.test(fs.readFileSync(credFilePath).toString('latin1')) : 'nofile';
    await shot('shot-cred.png');
    cred.spatFileHasPlain = /1234567890|user1234/.test(fs.readFileSync(path.join(require('electron').app.getPath('userData'), 'spat4-ids.bin')).toString('latin1'));
    cred.clear = await js(`window.keiba.credClear('ipat')`);
    cred.final = await js(`window.keiba.credStatus('ipat')`);
    cred.spatStillSaved = await js(`window.keiba.credStatus('spat4')`);
    cred.spatClear = await js(`window.keiba.credClear('spat4')`);
    cred.spatFinal = await js(`window.keiba.credStatus('spat4')`);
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
