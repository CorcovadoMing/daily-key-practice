'use strict';
const assert=require('node:assert/strict');
const storageKey='daily-key-practice:experimental:v1';
const readState=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey);
const keyCard=(page,id)=>page.locator(`.key-card[data-key-id="${id}"]`);
const complete=(page,id)=>keyCard(page,id).locator('.key-complete').click();
const historyActions=(page,kind)=>page.locator(`#${kind}-history-list .history-replay`);

async function withFixture(browser,base,width,scenario){
  const context=await browser.newContext({viewport:{width,height:850},isMobile:width<500,
    hasTouch:width<500,reducedMotion:'reduce',serviceWorkers:'block'});
  try{
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      const localAssets=/^\/experimental\/(?:index\.html|fingerboard\.js|fingering-presets\.js|metronome-worklet\.js)?$/;
      return url.origin===base&&localAssets.test(url.pathname)?route.continue():route.abort();
    });
    await context.routeWebSocket('**/*',socket=>socket.close());
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    // Seed once in a fresh context, never on reload (including if the app loses v1).
    await page.addInitScript(key=>{
      if(sessionStorage.getItem('scale-history-fixture'))return;
      sessionStorage.setItem('scale-history-fixture','1');
      const now=new Date(),at=date=>date.getTime();
      const day=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
      const today=day(now),yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1,12);
      const record=(id,when,majorIds,doneIds)=>({id,date:day(when),createdAt:at(when),drawnAt:at(when),majorIds,minorIds:[],doneIds});
      const active=record('today',now,[0],[]);
      const selected=record('selected',yesterday,[1,2,3],['major-1']);
      const sibling=record('same-day-sibling',new Date(at(yesterday)-60_000),[1,2,3],['major-1','major-3']);
      const finished=record('finished',new Date(at(yesterday)-120_000),[4,5],['major-4','major-5']);
      const classroom={...record('classroom-history',yesterday,[6],[]),roomId:'654321'};
      const session=({id,...row})=>({...row,historyId:id});
      localStorage.setItem(key,JSON.stringify({version:1,preferences:{majorCount:1,minorCount:0},fingerings:{},
        sessions:{[today]:session(active),[selected.date]:session(sibling)},
        personalHistory:[active,selected,sibling,finished],classroomHistory:[classroom]}));
    },storageKey);
    page.setDefaultTimeout(6000);
    await page.goto(base+'/experimental/');
    await scenario(page);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({kind:scenario.name,width,passed:true}));
  }finally{await context.close();}
}

async function fingeringRestoreSelectedResetAllUndoDiscard(page){
  const card=keyCard(page,'major-0'),board=card.locator('.scale-exercise .fingerboard-section');
  const panel=board.locator('.cello-fb-direction').first();
  const editor=panel.locator('.cello-inline-editor');
  const note=midi=>panel.locator(`.cello-fb-note[data-midi="${midi}"]`);
  const select=midi=>note(midi).press('Enter');
  const labels=()=>Promise.all([38,40].map(midi=>note(midi).locator('title').textContent()));
  const savedMap=async()=>JSON.parse((await readState(page)).fingerings['major-0']?.upMap||'{}');
  const openBoard=async()=>{
    if(await card.locator('.key-expand').getAttribute('aria-expanded')==='false')await card.locator('.key-expand').click();
    if(!await board.evaluate(el=>el.open))await board.locator('summary').click();
  };
  const change=async midi=>{
    await select(midi);
    await editor.locator('.cello-inline-finger[aria-pressed="false"]').first().click();
  };
  await openBoard();
  const defaults=await labels();
  await change(38);
  const first=await labels();
  assert.notEqual(first[0],defaults[0]);
  await change(40);
  const custom=await labels();
  assert.equal(custom[0],first[0]);
  assert.notEqual(custom[1],defaults[1]);
  assert.deepEqual(await savedMap(),{},'batch edits are staged');
  await editor.locator('.cello-inline-save').click();
  const original=await savedMap();
  assert.deepEqual(Object.keys(original),['38','40']);

  await openBoard();
  await select(38);
  await editor.locator('.cello-inline-restore-selected').click();
  assert.deepEqual(await labels(),[defaults[0],custom[1]],'restore only the selected note');
  assert.deepEqual(await savedMap(),original);
  await editor.locator('.cello-inline-undo').click();
  assert.deepEqual(await labels(),custom,'undo restores the selected edit');
  await editor.locator('.cello-inline-reset').click();
  assert.deepEqual(await labels(),defaults,'reset all stages both notes');
  assert.equal(await editor.isVisible(),true,'reset stays in editor');
  assert.deepEqual(await savedMap(),original,'staged reset cannot write');
  await editor.locator('.cello-inline-undo').click();
  assert.deepEqual(await labels(),custom,'one undo restores the whole batch');
  await editor.locator('.cello-inline-reset').click();
  await editor.locator('.cello-inline-undo').press('Escape');
  await card.locator('.cello-leave-discard').click();
  await editor.waitFor({state:'hidden'});
  assert.deepEqual(await labels(),custom,'discard restores confirmed view');
  assert.deepEqual(await savedMap(),original);

  await select(38);
  await editor.locator('.cello-inline-restore-selected').click();
  await editor.locator('.cello-inline-save').click();
  await page.reload();
  await openBoard();
  assert.deepEqual(await savedMap(),{'40':original['40']});
  assert.deepEqual(await labels(),[defaults[0],custom[1]]);
  await select(40);
  await editor.locator('.cello-inline-reset').click();
  await editor.locator('.cello-inline-save').click();
  await page.reload();
  await openBoard();
  assert.deepEqual(await savedMap(),{});
  assert.deepEqual(await labels(),defaults,'confirmed reset survives reload');
}

async function personalResumeOverwritesOnlySelectedAndReplayDoesNotPersist(page){
  const history=historyActions(page,'personal');
  const showHistory=async()=>{
    const details=page.locator('#history-settings');
    if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  };
  const progress=async(expected)=>assert.equal(await page.locator('#progress-text').textContent(),expected);
  const before=await readState(page);
  const checkStored=async doneIds=>{
    const now=await readState(page);
    assert.deepEqual(now.personalHistory,before.personalHistory.map(row=>row.id==='selected'?{...row,doneIds}:row),
      'only the selected historical ID can change, even with identical date/keys');
    assert.deepEqual(now.sessions,before.sessions,'do not replace either day’s active draw');
    assert.deepEqual(now.classroomHistory,before.classroomHistory);
  };
  await showHistory();
  assert.match(await history.nth(1).getAttribute('aria-label'),/^繼續/);
  await history.nth(1).click();
  await progress('1／3');
  await complete(page,'major-2');
  await checkStored(['major-1','major-2']);
  await page.reload();
  await checkStored(['major-1','major-2']);
  await progress('2／3');
  assert.equal(await keyCard(page,'major-2').locator('.key-complete').getAttribute('aria-pressed'),'true');
  assert.equal(await keyCard(page,'major-3').locator('.key-complete').getAttribute('aria-pressed'),'false');
  await complete(page,'major-3');
  await page.reload();
  await progress('3／3');
  await checkStored(['major-1','major-2','major-3']);
  await showHistory();
  assert.match(await history.nth(1).getAttribute('aria-label'),/^重練/);
  await history.nth(1).click();
  await progress('0／3');
  await complete(page,'major-2');
  await progress('1／3');
  await checkStored(['major-1','major-2','major-3']);
  await page.reload();
  await checkStored(['major-1','major-2','major-3']);
  await progress('0／1');
  assert.equal(await keyCard(page,'major-0').isVisible(),true,'temporary replay must not replace the saved session');
}

async function connectedClassroomBlocksHistoryResumeAndReplay(page){
  // Only the application-facing room snapshot is simulated, not Firebase or auth.
  await page.evaluate(()=>{
    window.roomCalls=[];
    window.classroomSync=new Proxy({},{get:(_,method)=>(...args)=>window.roomCalls.push([method,args])});
    const now=Date.now();
    window.DailyKeyPractice.setClassroomRoom('123456',{majorCount:1,minorCount:0,
      session:{date:'2026-01-01',createdAt:now,majorIds:[7],minorIds:[],doneIds:['major-7']}});
  });
  const rawState=()=>page.evaluate(key=>localStorage.getItem(key),storageKey);
  const before=await rawState(),dialog=page.locator('#history-unavailable-dialog');
  await page.locator('#history-settings summary').click();
  for(const [kind,index,label] of [['personal',1,'繼續'],['personal',3,'重練'],['classroom',0,'繼續']]){
    const action=historyActions(page,kind).nth(index);
    assert.ok((await action.getAttribute('aria-label')).startsWith(label));
    await action.click();
    await dialog.waitFor({state:'visible'});
    assert.equal(await dialog.evaluate(el=>el.matches(':modal')),true);
    assert.equal(await dialog.getByRole('heading').textContent(),'課堂連線時無法繼續或重現練習');
    await dialog.getByRole('button',{name:'關閉提示'}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await rawState(),before,'blocked actions cannot persist anything');
    assert.deepEqual(await page.evaluate(()=>window.roomCalls),[],'blocked actions cannot call room sync');
    assert.equal(await keyCard(page,'major-7').isVisible(),true);
    assert.equal(await page.locator('#progress-text').textContent(),'1／1');
  }
  await page.reload();
  assert.equal(await rawState(),before,'blocked attempts leave both histories intact after reload');
  assert.equal(await keyCard(page,'major-0').isVisible(),true);
}

module.exports=async(browser,base)=>{
  for(const width of [390,1280]){
    for(const scenario of [fingeringRestoreSelectedResetAllUndoDiscard,
      personalResumeOverwritesOnlySelectedAndReplayDoesNotPersist,connectedClassroomBlocksHistoryResumeAndReplay]){
      await withFixture(browser,base,width,scenario);
    }
  }
};
