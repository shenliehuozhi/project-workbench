/* 诊断：审批一条后，顶部橙色「待我审批」提醒是否实时重算（真实库副本，只读不改真实数据） */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8858, CDP = 9393;
const CHROME = 'C://Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-applive-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) { const end = Date.now()+ms; while(Date.now()<end){ if(await fn())return; await sleep(150);} throw new Error('超时:'+label); }
(async () => {
  let srv, chrome, ws;
  const cleanup=()=>{try{if(ws)ws.close();}catch(e){}try{if(chrome)chrome.kill();}catch(e){}try{if(srv)srv.kill();}catch(e){}try{fs.rmSync(TMP,{recursive:true,force:true});}catch(e){}};
  try {
    srv=spawn(process.execPath,[path.join(ROOT,'server','server.js')],{cwd:ROOT,env:Object.assign({},process.env,{PORT:String(PORT),WB_DATA_DIR:DATA}),stdio:'ignore'});
    await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:'+PORT+'/')).status<500;}catch(e){return false;}},'服务启动');
    chrome=spawn(CHROME,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--window-size=1584,1000','--remote-debugging-port='+CDP,'--user-data-dir='+path.join(TMP,'chrome'),'about:blank'],{stdio:'ignore'});
    await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:'+CDP+'/json/version')).ok;}catch(e){return false;}},'浏览器启动');
    const tab=await(await fetch('http://127.0.0.1:'+CDP+'/json/new?http://127.0.0.1:'+PORT+'/',{method:'PUT'})).json();
    ws=new WebSocket(tab.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
    let seq=0;const pending=new Map();
    ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pending.has(d.id)){pending.get(d.id)(d);pending.delete(d.id);}};
    const send=(method,params)=>new Promise(res=>{const id=++seq;pending.set(id,res);ws.send(JSON.stringify({id,method,params:params||{}}));});
    const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.result&&r.result.exceptionDetails)throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0,500));return r.result&&r.result.result&&r.result.result.value;};
    await send('Page.enable');await send('Runtime.enable');
    await waitFor(async()=>{try{return await ev(`document.readyState==='complete'&&!!(document.body&&document.body.dataset.boot&&document.body.dataset.db)`);}catch(e){return false;}},'页面 boot',60000);
    const out = await ev(`(async () => {
      const me=(DATA.people.find(p=>/徐子君/.test(p.name))||DATA.people[0]).id;
      localStorage.setItem('pwb_me_v1',me);
      state.view='review'; state.reviewDim='dispatch'; state.reviewFilter='all'; state.settleMonth='2026-10'; render();
      await new Promise(r=>setTimeout(r,600));
      const snap = () => { const bar=document.querySelector('[data-approve-alert]');
        return { n: bar?bar.dataset.approveAlert:'', total: dispatchApprovePlans().length,
          chips: Array.from(document.querySelectorAll('[data-approve-alert] .gap-chip')).map(x=>x.dataset.month),
          kpi: Array.from(document.querySelectorAll('.stat-card')).map(c=>c.textContent.replace(/\\s+/g,'').slice(0,14)),
          seg: Array.from(document.querySelectorAll('.filter-bar .seg button')).map(b=>b.textContent.trim()) }; };
      const before = snap();
      const p = dispatchApprovePlans()[0];
      const pid = p ? p.id : '';
      /* 用审批按钮批掉第一条（走最常用路径） */
      if (p) { window.askConfirm = async () => true; await setDispatchApprove(p, true); }
      await new Promise(r=>setTimeout(r,500));
      const afterBtn = snap();
      /* 再拿一条，用「派单下拉选已审批」路径 */
      const p2 = dispatchApprovePlans()[0];
      if (p2) {
        state.settleMonth = String(p2.date).slice(0,7); render();
        const sel = Array.from(document.querySelectorAll('.dispatch-table select[data-dispatch-flow]'))
          .find(s => s.dataset.review === p2.id);
        if (sel) { sel.value='approved'; await handleDispatchSelectChange(sel, p2); }
      }
      await new Promise(r=>setTimeout(r,500));
      const afterSelect = snap();
      return { before, pid, afterBtn, afterSelect, p2: p2?p2.id:'' };
    })()`);
    console.log(JSON.stringify(out, null, 2));
  } catch(e){ console.error('ERROR',e); process.exitCode=1; } finally{ cleanup(); }
})();
