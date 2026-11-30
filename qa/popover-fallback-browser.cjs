const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const A=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const folder=process.argv[2]||process.cwd(),server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1'),f=u.pathname.endsWith('/')?'index.html':path.basename(u.pathname);
  if(!/^(index\.html|fingerboard(?:-editor)?\.js|fingering-presets\.js|classroom\.js|firebase-config\.js|metronome-worklet\.js)$/.test(f)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',f.endsWith('.js')?'text/javascript':'text/html');res.end(fs.readFileSync(path.join(folder,f)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let b;
 try{
 b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined});
 for(const [width,mode,failure] of [[320,'light','throw'],[390,'dark','skip'],[768,'light',false],[1280,'dark','cancel']]){
  const p=await b.newPage({viewport:{width,height:850},colorScheme:mode,reducedMotion:'reduce'});await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  if(failure)await p.addInitScript(kind=>{
   if(kind==='throw')HTMLElement.prototype.showPopover=function(){throw new DOMException('rejected test fixture','InvalidStateError');};
   else if(kind==='skip')HTMLElement.prototype.showPopover=()=>{};
   else document.addEventListener('beforetoggle',event=>{
    if(event.target.classList?.contains('scale-action-popover')&&event.newState==='open')event.preventDefault();
   },true);
  },failure);
  await p.goto(origin+'/experimental/');
  await p.locator('#draw-button').click();
  const card=p.locator('.key-card').first(),scale=card.locator('.scale-exercise');
  await scale.waitFor({state:'attached'});
  if(!(await scale.isVisible()))await card.locator('.key-title').click();
  for(const id of ['scale-demo-chevron','scale-start-chevron']){
   const trigger=scale.locator('.'+id).first();const panel=p.locator('#'+await trigger.getAttribute('aria-controls'));
   await trigger.focus();await trigger.press('Enter');
   const state=await panel.evaluate(e=>({visible:getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0,native:e.matches(':popover-open'),popover:e.hasAttribute('popover'),focused:e.contains(document.activeElement),x:e.getBoundingClientRect().left,w:e.getBoundingClientRect().width}));
   console.log(width,mode,failure,id,JSON.stringify(state));
   A.equal(await trigger.getAttribute('aria-expanded'),'true');
   A.ok(state.visible&&state.focused,'visible settings must agree with expanded semantics and accept focus');
   A.equal(state.native,!failure);
   A.equal(state.popover,!failure,'a rejected native popup must leave the manual fallback mode');
   A.ok(state.x>=0&&state.x+state.w<=width+1,'settings stay inside the viewport');
   await p.keyboard.press('Escape');A.equal(await trigger.getAttribute('aria-expanded'),'false');A.ok(!(await panel.isVisible()));
   A.ok(await trigger.evaluate(e=>document.activeElement===e));
   await trigger.press('Space');A.ok(await panel.isVisible());
   await p.mouse.click(2,2);A.equal(await trigger.getAttribute('aria-expanded'),'false');
  }
  await p.close();
 }
 }finally{await b?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
