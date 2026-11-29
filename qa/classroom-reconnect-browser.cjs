// Real browser app, with only the Firebase boundary simulated. No live reads or writes.
// node qa/classroom-reconnect-browser.cjs <base-ref> <screenshots>
const a=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [base,dir]=process.argv.slice(2);
const bridge=`async function loadFirebase(){firebase=window.testSdk;database={};editorUserId='fixture';}`;
const fixture=`
 const listeners=new Map(); const now={majorCount:1,minorCount:1,showScale:false}; let current=now,writes=0;
 window.DAILY_KEY_FIREBASE_CONFIG={apiKey:'test',authDomain:'test',databaseURL:'test',appId:'test',projectId:'test'};
 window.testSdk={
  ref:(_,path)=>path,push:ref=>({path:ref+'/dummy',key:'dummy'}),get:async()=>({val:()=>current}),
  onValue(ref,fn){listeners.set(ref,fn);fn({val:()=>ref==='.info/connected'?true:ref==='rooms/000123'?current:null});return()=>listeners.delete(ref);},
  onDisconnect:()=>({remove:async()=>{},cancel:async()=>{}}),set:async()=>{},remove:async()=>{},
  async runTransaction(ref,update){writes++;const next=update(current);if(!next)return {committed:false};current=next;return {committed:true};}
 };
 window.emit=(path,v)=>{if(path==='rooms/000123')current=v;listeners.get(path)?.({val:()=>v});};
 window.fixtureRoom=now;window.fixtureWrites=()=>writes;`;
(async()=>{
 fs.mkdirSync(dir,{recursive:true});
 const assets=['index.html','classroom.js','firebase-config.js','fingerboard.js','fingerboard-editor.js','fingering-presets.js','metronome-worklet.js'];
 const server=http.createServer((req,res)=>{
  const [name,f='index.html']=new URL(req.url,'http://localhost').pathname.split('/').filter(Boolean);
  if(!assets.includes(f)||!['before','after'].includes(name)){res.writeHead(404).end();return;}
  let data=(name==='before'?execFileSync('git',['show',base+':'+f]):fs.readFileSync(f)).toString();
  if(f==='classroom.js')data=data.replace(/async function loadFirebase\(\) \{[\s\S]*?\n\}/,bridge);
  if(f==='firebase-config.js')data=fixture;
  res.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':'text/javascript'}).end(data);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined});
  for(const name of ['before','after'])for(const [width,colorScheme] of [[320,'light'],[390,'dark'],[900,'light'],[1300,'dark']]){
   const p=await browser.newPage({viewport:{width,height:850},colorScheme,reducedMotion:'reduce',serviceWorkers:'block'});
   const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
   await p.goto(origin+'/'+name+'/#room=000123');
   await p.locator('#room-copy:visible').waitFor();
   const status=p.locator('#room-status'), set=(key,v)=>p.evaluate(([k,x])=>emit(k,x),[key,v]);
   a.equal(await status.textContent(),'');
   await set('.info/connected',false);a.match(await status.textContent(),/等待網路/);
   await set('.info/connected',true);a.equal(await status.textContent(),'');
   await set('rooms/000123',null);a.match(await status.textContent(),/不存在/);
   await set('.info/connected',false);await set('.info/connected',true);
   a.match(await status.textContent(),name==='after'?/不存在/:/^$/);
   a.equal(await p.evaluate(()=>classroomSync.changeCount('major',1)),false);
   a.equal(await p.evaluate(()=>fixtureWrites()),name==='after'?0:1);
   await p.locator('#classroom-disclosure').screenshot({path:path.join(dir,`${name}-${width}-${colorScheme}.png`)});
   await p.locator('#room-leave').click();
   a.equal(new URL(p.url()).hash,'');
   a.equal(await status.textContent(),'');
   a.deepEqual(errors,[]);
   console.log(JSON.stringify({name,width,colorScheme,retainedMissingStatus:name==='after'}));
   await p.close();
  }
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
