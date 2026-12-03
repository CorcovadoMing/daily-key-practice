const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=(async()=>{
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const file=/^\/experimental\/(?:index\.html|fingerboard\.js|fingering-presets\.js|metronome-worklet\.js)?$/.test(url.pathname)
    ?path.join(process.cwd(),path.basename(url.pathname)||'index.html'):null;
  const f=file?.endsWith('/experimental')?path.join(process.cwd(),'index.html'):file;
  if(!f||!fs.existsSync(f))return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':f.endsWith('.js')?'text/javascript':'text/html'});fs.createReadStream(f).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});
  for(const width of [320,390,768,1280]) for(const colorScheme of ['light','dark']) for(const fallback of [false,true]){
   const page=await browser.newPage({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500,colorScheme,reducedMotion:'reduce'});
   await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   if(fallback)await page.addInitScript(()=>{HTMLElement.prototype.showPopover=function(){throw new DOMException('native refused in fixture','InvalidStateError');};});
   await page.goto(origin+'/experimental/');
   if((await page.locator('html').getAttribute('data-appearance')==='dark')!==(colorScheme==='dark'))await page.locator('#appearance-toggle').click();
   const tap=n=>width<500?n.tap():n.click();
   await tap(page.locator('#draw-button'));
   const card=page.locator('.key-card').first();
   const trigger=card.locator('.scale-practice[data-practice-kind=scale] .scale-start-chevron');
   if(!await trigger.isVisible())await tap(card.locator('.key-title'));
   await tap(trigger);
   const panel=page.locator('#'+await trigger.getAttribute('aria-controls'));
   await panel.waitFor({state:'visible'});
   assert.equal(await panel.evaluate(p=>p.matches(':popover-open')),!fallback);
   const slur=panel.locator('select');
   await slur.selectOption('4');
   const read=()=>trigger.evaluate(t=>{
    const p=document.getElementById(t.getAttribute('aria-controls')),a=t.getBoundingClientRect(),r=p.getBoundingClientRect();
    return {anchor:a.top,expanded:t.getAttribute('aria-expanded'),y:scrollY,h:innerHeight,top:r.top,bottom:r.bottom,focus:document.activeElement.id};
   });
   const open=await read();assert.ok(open.top>=0&&open.bottom<=open.h);assert.equal(open.expanded,'true');
   // Keep the popup while 20 CSS pixels of its trigger remain in view.
   await page.evaluate(o=>scrollTo(0,o.y+o.anchor-o.h+20),open);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const partial=await read();assert.ok(partial.anchor<partial.h&&partial.anchor>partial.h-24);assert.equal(partial.expanded,'true');
   const outside=card.locator('.scale-practice[data-practice-kind=scale] .scale-practice-button');
   // Non-modal focus can already be in a different control when the anchor leaves.
   if(width>=500)await outside.evaluate(e=>e.focus({preventScroll:true}));
   else await panel.locator('input:checked').focus();
   // Move the actual document and let its native scroll event drive the
   // application. Injected swipe/wheel delivery differs across CI compositors.
   // Trusted touch/wheel is checked separately; this gate is geometry and focus.
   const panelOwnedFocus=await panel.evaluate(p=>p.contains(document.activeElement));
   if(width<500)assert.equal(panelOwnedFocus,true,'The popup must own focus before leaving its anchor.');
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
   await page.waitForFunction(()=>scrollY<3,null,{timeout:5000});
   await panel.waitFor({state:'hidden',timeout:5000});
   const away=await read();assert.ok(away.anchor>=away.h);assert.equal(away.expanded,'false');assert.ok(away.y<3);
   if(width>=500)assert.equal(await outside.evaluate(e=>document.activeElement===e),true,'Keep existing outside focus on dismissal.');
   else assert.equal(await trigger.evaluate(e=>document.activeElement===e),true,'Return owned focus to its trigger without scrolling.');
   // Reopen by keyboard from the actual trigger; review persisted setting, then Esc.
   await trigger.scrollIntoViewIfNeeded();await trigger.focus();await page.keyboard.press('Enter');
   await panel.waitFor({state:'visible'});
   assert.equal(await slur.inputValue(),'4');
   await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
   assert.equal(await trigger.evaluate(t=>document.activeElement===t),true);
   console.log(JSON.stringify({width,colorScheme,fallback,open,partial,away,slur:'4'}));
   await page.close();
  }
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
