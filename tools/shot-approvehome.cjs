/* 概览页的「待我审批」常驻提醒截图核对（真实库副本，不写真实数据） */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8857, CDP = 9392;
const CHROME = 'C://Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-apphome-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await sleep(150); } throw new Error('等待超时:' + label); }
(async () => {
  let srv, chrome, ws;
  const cleanup = () => { try { if (ws) ws.close(); } catch(e){} try { if (chrome) chrome.kill(); } catch(e){} try { if (srv) srv.kill(); } catch(e){} try { fs.rmSync(TMP, {recursive:true,force:true}); } catch(e){} };
  try {
    srv = spawn(process.execPath, [path.join(ROOT,'server','server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/')).status < 500; } catch(e){ return false; } }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-size=1584,1000','--remote-debugging-port='+CDP,'--user-data-dir='+path.join(TMP,'chrome'),'about:blank'], { stdio:'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:'+CDP+'/json/version')).ok; } catch(e){ return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:'+CDP+'/json/new?http://127.0.0.1:'+PORT+'/', {method:'PUT'})).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
    let seq=0; const pending=new Map();
    ws.onmessage=m=>{const d=JSON.parse(m.data); if(d.id&&pending.has(d.id)){pending.get(d.id)(d);pending.delete(d.id);}};
    const send=(method,params)=>new Promise(res=>{const id=++seq;pending.set(id,res);ws.send(JSON.stringify({id,method,params:params||{}}));});
    const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true}); if(r.result&&r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0,500)); return r.result&&r.result.result&&r.result.result.value;};
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1584,height:1000,deviceScaleFactor:1,mobile:false});
    await waitFor(async()=>{try{return await ev(`document.readyState==='complete' && !!(document.body&&document.body.dataset.boot&&document.body.dataset.db)`);}catch(e){return false;}},'页面 boot',60000);
    const info = await ev(`(async () => {
      const me = (DATA.people.find(p => /徐子君/.test(p.name)) || DATA.people[0]).id;
      localStorage.setItem('pwb_me_v1', me);
      state.view = 'dashboard'; render();
      await new Promise(r => setTimeout(r, 700));
      const bar = document.querySelector('[data-approve-alert]');
      return { bar: !!bar, n: bar ? bar.dataset.approveAlert : '', text: bar ? bar.textContent.replace(/\\s+/g,' ').trim().slice(0, 160) : '',
        settle: !!document.querySelector('.settle-reminder') };
    })()`);
    console.log(JSON.stringify(info, null, 2));
    fs.mkdirSync(path.join(ROOT,'.shots'),{recursive:true});
    const shot = await send('Page.captureScreenshot',{format:'png'});
    const out = path.join(ROOT,'.shots','approve-home.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data,'base64'));
    console.log('shot → ' + out);
  } catch(e) { console.error('ERROR', e); process.exitCode=1; } finally { cleanup(); }
})();
