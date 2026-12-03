const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
module.exports=(async()=>{
  const server=createServer((req,res)=>{
    const file=join(process.cwd(),new URL(req.url,'http://localhost').pathname.replace(/^\/experimental\//,'')||'index.html');
    try{res.setHeader('content-type',file.endsWith('.js')?'text/javascript':'text/html');res.end(readFileSync(file));}
    catch{res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try{
    browser=await chromium.launch({headless:true,...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});
    const origin='http://127.0.0.1:'+server.address().port;
    const mode=process.argv[2];
    for(const [width,height] of [[320,700],[390,844],[568,256],[768,1024],[1280,800]])for(const colorScheme of ['light','dark']){
      const page=await browser.newPage({viewport:{width,height},colorScheme,reducedMotion:'reduce'});
      await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      await page.addInitScript(()=>localStorage.setItem('daily-key-practice:experimental:key-note:major-0','既有 C 練習'));
      await page.goto(origin+'/experimental/',{waitUntil:'domcontentloaded'});
      if((await page.locator('html').getAttribute('data-appearance')==='dark')!==(colorScheme==='dark'))await page.locator('#appearance-toggle').click();
      const focus=()=>page.evaluate(()=>document.activeElement.id);
      for(const [trigger,field,panel,next] of [['metro-settings','metro-bpm','metronome-panel','metro-slider'],['tuner-settings','tuner-a','tuner-preferences',null]]){
        const button=page.locator('#'+trigger), popup=page.locator('#'+panel);
        await button.focus();
        await page.keyboard.press('Enter');
        assert.ok(await popup.isVisible());
        const entered=await focus();
        if(mode!=='measure'){
          const input=page.locator('#'+field),oldValue=+(await input.inputValue());
          await page.keyboard.press('ArrowUp');
          assert.equal(+(await input.inputValue()),oldValue+1);
        }
        await page.keyboard.press('Tab');
        const tab=await focus();
        const outside=!next;
        if(outside)await page.locator('#history-settings summary').evaluate(summary=>{
          if(document.activeElement!==summary)throw Error('Tab did not reach history');
          summary.addEventListener('keydown',e=>{
            if(e.key==='Escape'&&e.isTrusted&&!e.defaultPrevented)summary.dataset.ownEscape='yes';
          },{once:true});
        });
        await page.keyboard.press('Escape');
        assert.equal(await popup.isVisible(),false);
        if(outside){
          const summary=page.locator('#history-settings summary');
          assert.equal(await summary.evaluate(e=>document.activeElement===e),true,'Escape must keep focus on the outside history control.');
          assert.equal(await summary.getAttribute('data-own-escape'),'yes','The outside history control still receives its Escape.');
        }else assert.equal(await focus(),trigger);
        await button.click();
        assert.notEqual(await focus(),field,'Touch/pointer opening should not summon a numeric keyboard.');
        const boxes=await popup.boundingBox();
        assert.ok(boxes.y>=0 && boxes.x>=0 && boxes.x+boxes.width<=width);
        await page.mouse.click(width-4,4);
        assert.equal(await popup.isVisible(),false);
        await button.focus();
        await page.keyboard.press('Space');
        assert.ok(await popup.isVisible());
        if(mode!=='measure')assert.equal(await focus(),field);
        await page.keyboard.press('Escape');
        assert.equal(await focus(),trigger);
        console.log(width,height,colorScheme,trigger,entered,tab);
        if(mode!=='measure'){
          assert.equal(entered,field);
          if(next)assert.equal(tab,next);
        }
      }
      if(width<=390){
        await page.locator('#metro-settings').focus();
        await page.keyboard.press('Enter');
        for(let i=0;i<20&&!await page.locator('footer .footer-feedback').evaluate(e=>document.activeElement===e);i++){
          await page.keyboard.press('Tab');
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        }
        assert.equal(await page.locator('footer .footer-feedback').evaluate(e=>document.activeElement===e),true);
        assert.equal(await page.locator('#metronome-panel').isVisible(),false,'Do not leave the dock over keyboard focus.');
        assert.equal(await page.locator('footer .footer-feedback').evaluate(e=>{
          const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return e===hit||e.contains(hit);
        }),true,'Reveal the focused control without moving focus.');
      }
      // A nonmodal dock stays open while a keyboard user visits other regions.
      // In that case a foreground native dialog must own the very first Escape.
      await page.locator('#history-settings summary').focus();
      await page.keyboard.press('Enter');
      const tunerSettings=page.locator('#tuner-settings');
      const notes=page.locator('dialog.practice-notes-overview');
      const openNoteOverDock=async()=>{
        await tunerSettings.focus();await page.keyboard.press('Enter');
        for(let i=0;i<32&&(await focus())!=='practice-stats-note-open';i++)await page.keyboard.press('Shift+Tab');
        assert.equal(await focus(),'practice-stats-note-open');
        await page.keyboard.press('Enter');
        assert.ok(await notes.isVisible());
        assert.equal(await tunerSettings.getAttribute('aria-expanded'),'true');
      };
      await openNoteOverDock();
      await page.keyboard.press('Escape');
      await notes.waitFor({state:'detached',timeout:2000});
      assert.equal(await focus(),'practice-stats-note-open');
      assert.equal(await tunerSettings.getAttribute('aria-expanded'),'false');
      await openNoteOverDock();
      await notes.getByRole('button',{name:'編輯 C 大調 筆記'}).focus();
      await page.keyboard.press('Enter');
      const draft=notes.locator('textarea');
      await draft.fill('未儲存的練習筆記');
      await page.keyboard.press('Escape');
      await notes.getByText('請先儲存或取消編輯。',{exact:true}).waitFor();
      assert.equal(await draft.inputValue(),'未儲存的練習筆記');
      assert.equal(await tunerSettings.getAttribute('aria-expanded'),'false');
      await page.close();
    }
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
