const assert = require('node:assert/strict');

module.exports = async function checkNoteOverviewQuota(browser, base) {
  const page = await browser.newPage({viewport:{width:320,height:548},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  try {
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    const key='daily-key-practice:experimental:key-note:major-1';
    await page.addInitScript(key=>{
      const original=Storage.prototype.setItem;
      for(let index=0;index<8;index++)original.call(localStorage,'daily-key-practice:experimental:key-note:minor-'+index,'原有筆記。'.repeat(7));
      window.noteQuotaTestFailed=true;
      Storage.prototype.setItem=function(name,value){
        if(name===key&&window.noteQuotaTestFailed)throw new DOMException('Quota exceeded','QuotaExceededError');
        return original.call(this,name,value);
      };
    },key);
    await page.goto(base+'/experimental/');
    await page.addStyleTag({content:'html{font-size:200%!important}'});
    await page.locator('#history-settings > summary').tap();
    await page.locator('#practice-stats-note-open').tap();
    const dialog=page.locator('.practice-notes-overview');
    await dialog.getByRole('button',{name:'新增筆記',exact:true}).tap();
    await dialog.getByRole('combobox',{name:'調性'}).selectOption('major-1');
    const draft='保留未儲存的練習筆記',input=dialog.locator('textarea'),save=dialog.getByRole('button',{name:'儲存筆記',exact:true});
    await input.fill(draft);
    await save.tap();
    const status=dialog.getByText('無法儲存，請先複製筆記保留。',{exact:true});
    assert.equal(await status.getAttribute('role'),'status');
    assert.equal(await status.evaluate(e=>{
      const r=e.getBoundingClientRect(),d=e.closest('dialog').getBoundingClientRect();
      return r.top>=Math.max(0,d.top)-1&&r.bottom<=Math.min(innerHeight,d.bottom)+1;
    }),true);
    assert.equal(await save.evaluate(e=>e===document.activeElement),true);
    assert.equal(await input.inputValue(),draft);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.evaluate(e=>e.open),true);
    assert.equal(await input.inputValue(),draft);
    await page.evaluate(()=>window.noteQuotaTestFailed=false);
    await save.tap();
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),draft);
    assert.match(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')), /^編輯 D♭ 大調 筆記$/);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({kind:'note-overview-save-failure',width:320,zoom:200,passed:true}));
  } finally {
    await page.close();
  }
};
