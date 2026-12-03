// Real personal practice, no network dependencies or simulated DOM.
// node qa/fingering-focus-browser.cjs [site-checkout]
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const A=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=process.argv[2]||process.env.DIR||process.cwd();
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1'),f=url.pathname.endsWith('/')?'index.html':path.basename(url.pathname);
  if(!/^(index\.html|fingerboard(?:-editor)?\.js|fingering-presets\.js|classroom\.js|firebase-config\.js|metronome-worklet\.js)$/.test(f)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',f.endsWith('.js')?'text/javascript':'text/html');res.end(fs.readFileSync(path.join(root,f)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;let b;
 try{b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM});
 for(const width of (process.env.QUICK?[390]:[320,390,768,1280]))for(const mode of (process.env.QUICK?['light']:['light','dark'])){
  const p=await b.newPage({viewport:{width,height:850},colorScheme:mode,reducedMotion:'reduce',hasTouch:width<=390});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await p.addInitScript(()=>{Math.random=()=>0;});
  for(const exercise of ['scale','arpeggio']){
   await p.goto(origin+'/experimental/');
   await p.locator('#draw-button').click();
   const card=p.locator('.key-card').first(), box=card.locator(exercise==='scale'?'.fingerboard-section':'.arpeggio-fingerboard');
   if(!(await box.isVisible()))await card.locator('.key-title').click();
   await box.locator('summary').first().click();
   const all=box.locator('.cello-fb-note:visible');
   const midi=await all.evaluateAll(rows=>rows.find(r=>/^[234]$/.test(r.querySelector('text')?.textContent))?.getAttribute('data-midi'));
   A.ok(midi,'visible editable marker');
   const E=box.locator('.cello-fb-note[data-midi="'+midi+'"]:visible').first();
   const get=()=>p.evaluate(()=>{const x=document.activeElement,r=x.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {covered:!x.contains(top),tag:x.tagName,cls:typeof x.className==='string'?x.className:x.getAttribute('class'),midi:x.getAttribute('data-midi'),v:x.textContent.slice(0,70),visible:r.top>=-1&&r.bottom<=innerHeight+1,scroll:scrollY};});
   await E.focus();const before=await get();
   await p.keyboard.press('Enter');const select=await get();
   await p.keyboard.press('Tab');const next=await get();
   const choice=box.locator('.cello-inline-finger:visible').filter({hasText:/^1$/}).first();
   await choice.focus();await p.keyboard.press('Enter');const alter=await get();
   const save=box.locator('.cello-inline-save:visible');
   await save.focus();await p.keyboard.press('Enter');const result=await get();
   const didSave=await box.locator('.cello-fb-changed:visible').count();
   const row={width,mode,exercise,before,select,alter,result,didSave,errors};console.log(JSON.stringify(row));
   if(process.env.SCREEN&&width===390)
    await p.screenshot({path:process.env.SCREEN+'-'+mode+'-'+exercise+'.png'});
   if(process.env.MODE!=='before'){
    A.equal(select.midi,midi);A.equal(alter.cls,'cello-inline-finger');A.equal(alter.v,'1');A.equal(result.midi,midi);A.ok(didSave>0);A.ok(select.visible&&alter.visible&&result.visible);A.ok(!alter.covered&&!result.covered);A.equal(next.cls,'cello-fb-note');A.deepEqual(errors,[]);
   }
  }
  await p.close();
 }
 }finally{await b?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
