'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '../filetransfer.js'), 'utf8');
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
let passed = 0;
function harness() {
  const originals = new Map(), batches = new Map(), state = new Map(), calls = [];
  const options = {};
  const context = { Blob, File, Uint8Array, ArrayBuffer, TextEncoder, crypto: crypto.webcrypto,
    FullBackup: {MAX_BYTES:512*1024*1024}, location: {origin:'http://localhost:12345'},
    localStorage: {getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)}, module:{exports:{}} };
  context.fetch = async (url, init={}) => {
    const method = init.method || 'GET'; calls.push({url,method});
    const send = (body, status=200) => new Response(JSON.stringify(body), {status,headers:{'Content-Type':'application/json'}});
    const f = /^\/api\/files\/(license|attachment|img)\/([^/]+)(\/info)?$/.exec(url);
    const upload = /^\/api\/migration\/batches\/([^/]+)\/files\/([^/]+)\/([^/]+)$/.exec(url);
    if (f || upload) {
      const kind=f?f[1]:upload[2], id=f?f[2]:upload[3], key=kind+':'+id;
      if (method==='PUT') {
        const bytes=Buffer.from(init.body), sha256=hash(bytes);
        assert.equal(init.headers['X-Content-SHA256'],sha256);
        if(options.denied)return send({error:'denied'},403);
        if(originals.has(key)&&originals.get(key).sha256!==sha256)return send({error:'冲突'},409);
        const rec={kind,id,sha256,size:bytes.length,bytes};originals.set(key,rec);
        if(upload)batches.get(upload[1]).files.push({kind,id,sha256,size:bytes.length});
        if(options.lostUpload){options.lostUpload=false;throw new Error('network');}
        return send({ok:true,...rec,bytes:undefined});
      }
      const record=originals.get(key);if(!record)return send({error:'missing'},404);
      if(f[3])return send({...record,bytes:undefined,sha256:options.badInfo?'bad':record.sha256});
      return new Response(options.badRead?'corrupt':record.bytes,{headers:{'Content-Type':'text/plain'}});
    }
    if(url==='/api/migration/batches'&&method==='POST'){
      const body=JSON.parse(init.body);const b={id:body.id,state:'uploading',files:[]};batches.set(b.id,b);return send(b);
    }
    const b=/^\/api\/migration\/batches\/([^/]+)(\/commit)?$/.exec(url);
    if(b){
      const batch=batches.get(b[1]);if(!batch)return send({error:'missing'},404);
      if(b[2]){
        if(options.conflict)return send({error:'数据版本冲突'},409);
        batch.state='committed';batch.version=2;
        if(options.lostCommit){options.lostCommit=false;throw new Error('network');}
      }
      return send(batch);
    }
    throw new Error('unexpected '+method+' '+url);
  };
  vm.createContext(context);vm.runInContext(source,context);
  return {api:context.module.exports,originals,batches,state,calls,options};
}
async function test(name,fn){await fn();passed++;console.log('PASS '+name);}
(async()=>{
  await test('原件写入包含SHA256，成功后读取元数据及原字节校验',async()=>{
    const h=harness(),blob=new Blob(['original']);await h.api.put('license','id_test',blob);
    assert.equal(await(await h.api.get('license','id_test')).text(),'original');
    assert.deepEqual(h.calls.slice(0,3).map(x=>x.method),['PUT','GET','GET']);
  });
  await test('同编号异内容拒绝覆盖，不转存浏览器',async()=>{
    const h=harness();await h.api.put('attachment','id',new Blob(['old']));
    await assert.rejects(()=>h.api.put('attachment','id',new Blob(['new'])),/冲突/);
    assert.equal(h.originals.get('attachment:id').bytes.toString(),'old');
  });
  await test('上传响应丢失先读回确认，没有再次上传',async()=>{
    const h=harness();h.options.lostUpload=true;await h.api.put('attachment','id',new Blob(['original']));
    assert.equal(h.calls.filter(x=>x.method==='PUT').length,1);
  });
  await test('读回与元数据错误都不报告成功',async()=>{
    for(const flag of ['badInfo','badRead']){const h=harness();h.options[flag]=true;await assert.rejects(()=>h.api.put('license','id',new Blob(['original'])));}
  });
  await test('路径类型校验在网络请求前拦截',async()=>{
    const h=harness();await assert.rejects(()=>h.api.get('license','../bad'));await assert.rejects(()=>h.api.get('other','id'));assert.equal(h.calls.length,0);
  });
  await test('文件批次提交响应丢失后查询状态，不重复提交',async()=>{
    const h=harness();h.options.lostCommit=true;
    const result=await h.api.migrate([{kind:'license',id:'id',name:'x',mime:'text/plain',bytes:new Uint8Array([1,2])}],1,null,false);
    assert.equal(result.state,'committed');assert.equal(h.api.pending(),null);
    assert.equal(h.calls.filter(x=>x.url.endsWith('/commit')).length,1);
  });
  await test('上传响应丢失保留批次，继续时同编号幂等登记后提交',async()=>{
    const h=harness();h.options.lostUpload=true;const files=[{kind:'attachment',id:'id',name:'x',bytes:new Uint8Array([1])}];
    await assert.rejects(()=>h.api.migrate(files,1,null,false),/批次登记结果未知/);
    const id=h.api.pending().id;await assert.rejects(()=>h.api.migrate(files,1,null,false),/未完成批次/);
    await h.api.migrate(files,1,null,true);assert.equal(h.batches.size,1);assert.equal(h.batches.get(id).state,'committed');
  });
  await test('CAS冲突保留批次与原件，未更新成功状态',async()=>{
    const h=harness();h.options.conflict=true;
    await assert.rejects(()=>h.api.migrate([{kind:'attachment',id:'id',name:'x',bytes:new Uint8Array([1])}],1,null,false),/版本冲突/);
    assert(h.api.pending());assert.equal(h.originals.size,1);assert.equal([...h.batches.values()][0].state,'uploading');
  });
  await test('内存暂存也导出原字节，不清理源对象',async()=>{
    const h=harness(),memory={id:new Blob(['memory'],{type:'text/plain'})};
    const result=await h.api.collect([{kind:'license',db:null,memory}],[]);
    assert.equal(result.memoryCount,1);assert.equal(result.files.length,1);assert.equal(Buffer.from(result.files[0].bytes).toString(),'memory');assert(memory.id);
  });
  console.log('FileTransfer: '+passed+' 项通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
