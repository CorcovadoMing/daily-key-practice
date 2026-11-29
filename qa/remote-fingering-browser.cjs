// Run with local Auth + RTDB emulators. No Firebase mocks or production requests.
// node qa/remote-fingering-browser.cjs <base-ref> <evidence-dir> [candidate-root]
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [base, dir, candidate = '.'] = process.argv.slice(2);
assert(base && dir, 'usage: remote-fingering-browser.cjs <base-ref> <evidence-dir> [candidate-root]');
const root = path.resolve(candidate), evidence = path.resolve(dir);
const sdkDir = process.env.FIREBASE_SDK_DIR || evidence;
const project = 'demo-dkp-3040', namespace = project + '-default-rtdb';
const auth = 'http://127.0.0.1:19099', db = 'http://127.0.0.1:19000';
const upstream = 'https://www.gstatic.com/firebasejs/12.19.0/';
const sdk = new Map(['app', 'auth', 'database'].map(name => {
  const file = 'firebase-' + name + '.js';
  return [upstream + file, fs.readFileSync(path.join(sdkDir, file))];
}));
const source = ['index.html', 'classroom.js', 'firebase-config.js', 'fingerboard.js', 'fingering-presets.js', 'fingerboard-editor.js', 'metronome-worklet.js'];
const report = { base: execFileSync('git', ['rev-parse', base], {cwd:root, encoding:'utf8'}).trim(), project, variants:{} };
for(const [name, get] of [
  ['baseline', file => execFileSync('git', ['show', `${report.base}:${file}`], { cwd:root })],
  ['candidate', file => fs.readFileSync(path.join(root, file))]
]) {
  const files = Object.fromEntries(source.map(file => [file, get(file)]));
  const sourceSha256 = Object.fromEntries(Object.entries(files).map(([file, bytes])=>[file,createHash('sha256').update(bytes).digest('hex')]));
  report.variants[name] = { files, sourceSha256, rendererSha256:sourceSha256['fingerboard.js'], stages:{}, errors:[], authUids:[], sockets:[] };
}
report.changedSourceFiles = source.filter(file=>report.variants.baseline.sourceSha256[file] !== report.variants.candidate.sourceSha256[file]);
const versionOnly = b => b.toString()
  .replace(/20\d{6}-\d{3}-experimental/g, 'release-version')
  .replace(/fingerboard\.js\?v=20\d{6}-\d{3}/g, 'fingerboard.js?v=renderer-version');
assert.equal(versionOnly(report.variants.baseline.files['index.html']),
             versionOnly(report.variants.candidate.files['index.html']),
             'website entry may differ only in release labels and renderer cache key');
assert.deepEqual(report.changedSourceFiles.filter(f=>f!=='index.html'),['fingerboard.js'],
                 'expected only the renderer to differ at runtime');
function classroom(bytes) {
  const inject = (text, anchor, line) => {
    assert.equal(text.split(anchor).length, 2, `SDK hook not unique: ${anchor}`);
    return text.replace(anchor, `${anchor}\n    ${line}`);
  };
  let text = bytes.toString();
  text = inject(text, 'const auth = authSdk.getAuth(app);', `authSdk.connectAuthEmulator(auth, ${JSON.stringify(auth)}, {disableWarnings:true});`);
  return inject(text, 'database = dbSdk.getDatabase(app);', 'dbSdk.connectDatabaseEmulator(database, "127.0.0.1", 19000);');
}
const config = { apiKey:'demo-api-key', authDomain:project+'.firebaseapp.com', projectId:project, databaseURL:`https://${namespace}.firebaseio.com`, appId:'1:1234567890:web:0000000000000000' };
const server = http.createServer((req, res) => {
  try {
    const [, variant, raw] = new URL(req.url, 'http://127.0.0.1').pathname.split('/');
    const file = raw || 'index.html';
    const bytes = report.variants[variant]?.files[file];
    if (!bytes) { res.writeHead(404).end(); return; }
    let body = bytes;
    if(file === 'classroom.js') body = classroom(bytes);
    if(file === 'firebase-config.js') body = `window.DAILY_KEY_FIREBASE_CONFIG = ${JSON.stringify(config)};`;
    res.writeHead(200, {'Content-Type':file.endsWith('.js')?'text/javascript':'text/html', 'Cache-Control':'no-store'}).end(body);
  } catch (err) { res.writeHead(500).end(err.message); }
});

async function rtdb(key, values) {
  const res = await fetch(`${db}/${key}.json?ns=${namespace}`, {
    headers:{Authorization:'Bearer owner', 'Content-Type':'application/json'},
    ...(values === undefined ? {} : {method:'PATCH',body:JSON.stringify(values)})
  });
  const body = await res.text();
  assert(res.ok, `emulator REST ${key}: ${res.status} ${body}`);
  return JSON.parse(body);
}
async function until(test, label, ms = 8000) {
  const deadline = Date.now() + ms;
  let result;
  do {
    if ((result = await test())) return result;
    await new Promise(r => setTimeout(r, 75));
  } while (Date.now() < deadline);
  assert.fail('Timed out: ' + label);
}
const scale = '.key-card[data-key-id="major-0"] .fingerboard-section .cello-fb-direction:visible';
const note = (p, midi) => p.locator(`${scale} .cello-fb-note[data-midi="${midi}"]`);
const editor = p => p.locator(`${scale} .cello-inline-editor`);
const clickFinger = (p, f) => editor(p).getByRole('button', {name:String(f), exact:true}).click();
const select = (p, midi) => note(p,midi).locator('circle').first().click();
const save = p => editor(p).locator('.cello-inline-save').click();
const discard = async p => {
  await p.locator(`${scale} h4`).click();
  await p.locator('.cello-leave-dialog[open] .cello-leave-discard').click();
};
async function snapshot(p) {
  return p.locator(scale).evaluate(section => {
    const svg=section.querySelector('svg.cello-fb-svg');
    const attrs=e=>Object.fromEntries([...e.attributes].map(a=>[a.name,a.value]));
    const notes=Object.fromEntries([...svg.querySelectorAll('.cello-fb-note')].map(n=>[n.dataset.midi,{
      title:n.querySelector('title')?.textContent, finger:n.querySelector('text')?.textContent, circle:attrs(n.querySelector('circle')), attrs:attrs(n)
    }]));
    const overlays=[...svg.querySelectorAll(':scope > [pointer-events="none"]')].map(e=>({tag:e.localName,attrs:attrs(e),text:e.textContent,children:[...e.children].map(c=>({tag:c.localName,attrs:attrs(c),text:c.textContent}))}));
    const editor=!section.querySelector('.cello-inline-editor').hidden;
    return {viewBox:svg.getAttribute('viewBox'),notes,overlays, heading:section.querySelector('h4').textContent,
      editor, staged:editor?section.querySelector('.cello-inline-status').textContent:null};
  });
}
async function run(name, origin) {
  const result = report.variants[name], browsers=[];
  let pages=[];
  try {
    // Each launch is a separate Chromium process/profile, not merely a new tab.
    for(let i=0;i<2;i++) browsers.push(await chromium.launch({headless:true, executablePath:process.env.CHROMIUM || undefined}));
    result.chromium = browsers.map(b=>b.version());
    for(let i=0;i<2;i++) {
      const p=await browsers[i].newPage({viewport:{width:1024,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
      pages.push(p);
      p.setDefaultTimeout(8500);
      const record=(kind,text)=>result.errors.push({client:i,kind,text});
      p.on('pageerror',e=>record('pageerror',e.message));
      p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')record(m.type(),m.text());});
      p.on('websocket', ws=>result.sockets.push({client:i,url:ws.url()}));
      p.on('response',async response=>{
        if(response.url().startsWith(auth) && response.url().includes('accounts:signUp')) {
          try { result.authUids[i]=(await response.json()).localId; } catch(e) { record('auth response', e.message); }
        }
      });
      await p.route('**/*', route=>{
        const url=route.request().url();
        if(sdk.has(url)) return route.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:sdk.get(url)});
        if([origin,auth,db].some(host=>url.startsWith(host+'/'))) return route.continue();
        return route.abort();
      });
      await p.routeWebSocket('**/*', ws=>{
        if(ws.url().startsWith(db.replace(/^http/,'ws')+'/')) ws.connectToServer();
        else ws.close({code:1008,reason:'Only the local database emulator is allowed'});
      });
      await p.goto(`${origin}/${name}/`);
      await p.locator('#classroom-disclosure > summary').click();
    }
    const [a,b]=pages;
    await a.locator('#room-create').click();
    const room=await until(async()=>{
      const code=await a.locator('#room-code-number').textContent();
      return /^\d{6}$/.test(code)?code:false;
    },'create room: '+name,18000);
    result.room=room;
    const day=await a.evaluate(()=>new Date().toLocaleDateString('sv-SE'));
    const fixture={majorCount:1,minorCount:0,showScale:true,session:{date:day,createdAt:Date.now(),majorIds:[0]}};
    await rtdb('rooms/'+room,fixture);
    assert.equal((await rtdb('rooms/'+room)).session.date,day);
    await b.locator('#room-open-join').click();
    await b.locator('#room-code-input').fill(room);
    await b.locator('#room-join').click();
    await b.waitForFunction(id=>document.querySelector('#room-code-number').textContent===id,room);
    await until(async()=>Object.keys(await rtdb('roomPresence/'+room)||{}).length===2,'two emulator presence entries');
    assert.equal(new Set(result.authUids.filter(Boolean)).size,2,'two separate emulator Auth UIDs');
    assert(result.sockets.some(s=>s.client===0) && result.sockets.some(s=>s.client===1),'both browsers have RTDB sockets');
    for(const p of pages) {
      await p.locator('.key-card[data-key-id="major-0"] .key-expand').click();
      await p.locator('.key-card[data-key-id="major-0"] .fingerboard-section > summary').click();
    }
    const roomMap=async()=>JSON.parse((await rtdb('rooms/'+room))?.fingerings?.['major-0']?.upMap||'{}');
    const drafts=async()=>Object.values(await rtdb('roomEdits/'+room)||{});
    const waitDraft=async count=>until(async()=> (await drafts()).length===count,`${count} persisted drafts`);
    const waitRemote=async (p, present)=>until(async()=>Boolean(await p.locator(`${scale} .cello-fb-remote-label`).count())===present,`remote label = ${present}`);
    const saveStage=async (stage, shot=['B'])=>{
      const data={A:await snapshot(a),B:await snapshot(b),roomMap:await roomMap(),drafts:await drafts()};
      result.stages[stage]=data;
      for(const client of shot) {
        const p=client==='A'?a:b;
        await p.locator(`${scale} .cello-fb-viewport`).screenshot({path:path.join(evidence,`${name}-${stage}-${client}.png`),animations:'disabled'});
      }
      console.log(`${name} ${stage}: ${Object.keys(data.roomMap).length} confirmed, ${data.drafts.length} draft(s)`);
      return data;
    };
    const initial=await saveStage('01-initial');
    function checkShift(view, midi, initialView, localView, expectSolid) {
      const {cx,cy}=initialView.notes[midi].circle;
      const dest=localView.notes[midi].circle;
      const at=(attrs, pos)=>attrs.cx===pos.cx&&attrs.cy===pos.cy;
      assert.equal(Boolean(view.notes[midi]),expectSolid,`solid for MIDI ${midi}`);
      if(expectSolid) assert(at(view.notes[midi].circle,{cx,cy}));
      assert.equal(view.overlays.filter(o=>o.tag==='g'&&o.children.some(c=>
        c.tag==='circle'&&c.attrs['stroke-dasharray']==='4 3'&&at(c.attrs,{cx,cy}))).length,1,'one dashed origin');
      assert.equal(view.overlays.filter(o=>o.tag==='circle'&&
        o.attrs.stroke==='#ce5078'&&at(o.attrs,dest)).length,1,'one pink destination');
    }
    await select(a,40);
    await waitDraft(1); await waitRemote(b,true);
    await saveStage('02-select-only');
    await select(a,52);
    // E3 defaults to the D string; move it to the G string, then set a finger.
    await editor(a).getByRole('button',{name:/^G 弦/}).click();
    await clickFinger(a,2);
    await until(async()=>JSON.parse((await drafts())[0]?.previewMap||'{}')[52]?.f===2,'moved preview written');
    await until(async()=> (await note(b,52).count())===0,'observer moved preview rendered');
    const shifted=await saveStage('03-remote-shift');
    assert.deepEqual(shifted.roomMap,{});
    assert.equal(shifted.B.notes[52],undefined,'a remote-moved note is not a second editable target in the idle observer');
    await select(b,48);
    const selected=await saveStage('03b-select-different-note');
    assert.equal(selected.B.notes[48].attrs['aria-pressed'],'true');
    checkShift(selected.B,52,initial.B,selected.A,false);
    const otherString=editor(b).getByRole('button',{name:/^C 弦/});
    assert.equal(await otherString.getAttribute('aria-pressed'),'false');
    await otherString.click();
    await clickFinger(b,3);
    await waitDraft(2); await waitRemote(a,true);
    await until(async()=>{
      const d=(await drafts()).find(entry=>entry.owner===result.authUids[1]);
      return JSON.parse(d?.previewMap||'{}')[48]?.f===3;
    },'different-note shift written');
    await until(async()=> (await snapshot(a)).overlays.some(o=>o.attrs.stroke==='#ce5078'),'other shift rendered');
    const different=await saveStage('04-different-notes',['A','B']);
    assert(different.A.editor && different.B.editor,'remote edit must not close local editor');
    assert.equal(different.A.notes[52].attrs['aria-pressed'],'true');
    assert.equal(different.B.notes[48].attrs['aria-pressed'],'true');
    checkShift(different.A,48,initial.A,different.B,false);
    checkShift(different.B,52,initial.B,different.A,false);
    await discard(b); await waitDraft(1); await waitRemote(a,false);
    await until(async()=> (await snapshot(a)).notes[48]?.title===initial.A.notes[48].title,'peer sees restored note');
    const oneCancelled=await saveStage('04b-one-discarded',['A','B']);
    assert.equal(oneCancelled.A.notes[52].finger,'2');
    assert.deepEqual(oneCancelled.A.notes[48],initial.A.notes[48]);
    checkShift(oneCancelled.B,52,initial.B,oneCancelled.A,false);
    await discard(a); await waitDraft(0); await waitRemote(b,false);
    const cancelled=await saveStage('05-discarded');
    assert.deepEqual(cancelled.roomMap,{});
    assert.deepEqual(cancelled.B.notes,initial.B.notes,'discard restores the confirmed drawing');
    await select(b,52);
    await clickFinger(b,4);
    await select(a,52);
    await editor(a).getByRole('button',{name:/^G 弦/}).click();
    await clickFinger(a,2);
    await waitDraft(2); await waitRemote(a,true); await waitRemote(b,true);
    await until(async()=>{
      const byOwner=Object.fromEntries((await drafts()).map(d=>[d.owner,JSON.parse(d.previewMap)[52]?.f]));
      return byOwner[result.authUids[0]]===2 && byOwner[result.authUids[1]]===4;
    },'both same-note previews updated');
    const overlap=await saveStage('06-same-note',['A','B']);
    assert(overlap.A.editor && overlap.B.editor,'same-note editing remains possible for both browsers');
    assert.equal(overlap.A.notes[52].finger,'2');
    assert.equal(overlap.B.notes[52].finger,'4');
    await save(a);
    await until(async()=> (await roomMap())[52]?.f===2,'first commit');
    await waitDraft(1); await waitRemote(b,false);
    assert(await editor(b).isVisible(),'first commit preserves other local editor');
    await saveStage('07-first-confirmed',['A','B']);
    await save(b);
    await until(async()=> (await roomMap())[52]?.f===4,'second commit');
    await waitDraft(0); await waitRemote(a,false);
    await Promise.all(pages.map(p=>until(async()=> (await snapshot(p)).notes[52]?.finger==='4','confirmed drawing')));
    const confirmed=await saveStage('08-last-confirmed',['A','B']);
    assert.equal(confirmed.A.notes[52].title,confirmed.B.notes[52].title);
    await select(a,52);
    await editor(a).getByRole('button',{name:/^G 弦/}).click();
    await clickFinger(a,2);
    await select(b,48);
    await editor(b).getByRole('button',{name:/^C 弦/}).click();
    await clickFinger(b,3);
    await waitDraft(2);
    await save(a);
    await until(async()=> (await roomMap())[52]?.f===2,'different-note first commit');
    await waitDraft(1); await waitRemote(b,false);
    assert.equal((await snapshot(b)).notes[48].finger,'3','peer draft survives unrelated confirmation');
    if(name==='candidate'){
      await until(async()=> (await snapshot(b)).notes[52]?.finger==='2','B sees unrelated confirmed note during open edit');
    }
    const mid=await saveStage('09-different-first-confirmed',['A','B']);
    assert.equal(mid.B.notes[48].finger,'3');
    assert.equal(mid.B.notes[52].finger,name==='candidate'?'2':'4');
    assert.equal(mid.B.overlays.length,1,'only the local moved note has a ghost');
    assert.match(mid.B.staged,/暫存 1 個音的修改/);

    await save(b);
    await waitDraft(0); await waitRemote(a,false);
    await Promise.all(pages.map(p=>until(async()=>{
      const {notes,overlays}=await snapshot(p);
      return notes[52]?.finger==='2'&&notes[48]?.finger==='3'&&!overlays.length;
    },'both edits confirmed with no overlays')));
    const both=await saveStage('10-different-both-confirmed',['A','B']);
    assert.deepEqual(both.roomMap,{48:{s:0,f:3},52:{s:1,f:2}});
    assert.deepEqual(both.A.notes,both.B.notes);
    // Undo uses a saved local state. It must not bring back an unrelated
    // pitch's old confirmed value, or accidentally stage it for saving.
    await select(b,48);
    await clickFinger(b,1);
    await select(a,52);
    await clickFinger(a,3);
    await save(a);
    await until(async()=> (await roomMap())[52]?.f===3,'third unrelated confirmation');
    await waitDraft(1); await waitRemote(b,false);
    await editor(b).locator('.cello-inline-undo').click();
    const undone=await saveStage('11-undo-after-confirmation',['A','B']);
    assert.match(undone.B.staged,/暫存 0 個音的修改/);
    assert.equal(undone.B.notes[48].finger,'3');
    assert.equal(undone.B.notes[52].finger,name==='candidate'?'3':'2');
    assert.equal(await editor(b).locator('.cello-inline-save').isDisabled(),true);
    await b.locator(`${scale} h4`).click();
    await waitDraft(0);
    await until(async()=> (await snapshot(b)).notes[52]?.finger==='3','both pages after undo and exit');

    assert.deepEqual(result.errors.filter(e=>e.kind==='pageerror'),[]);
    result.passed=true;
  } catch (err) {
    result.failure=err.stack;
    for(const [i,p] of pages.entries()) {
      await p.screenshot({path:path.join(evidence,`${name}-failure-${i}.png`),timeout:3000}).catch(()=>{});
      result[`status${i}`]=await p.locator('#room-status, #room-join-status').allTextContents().catch(()=>[]);
    }
    console.error(err);
  } finally {
    await Promise.all(browsers.map(b=>b.close()));
  }
}
(async()=>{
  fs.mkdirSync(evidence,{recursive:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    for(const name of ['baseline','candidate']) await run(name,`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    const {baseline,candidate}=report.variants;
    for(const variant of [baseline,candidate]) delete variant.files;
    report.changed={};
    for(const [stage, previous] of Object.entries(baseline.stages)) {
      const next=candidate.stages[stage];
      if(!next) continue;
      report.changed[stage]=Object.fromEntries(['A','B'].map(client=>[client,
        Object.keys(previous[client]).filter(field=>JSON.stringify(previous[client][field])!==JSON.stringify(next[client][field]))]));
    }
    fs.writeFileSync(path.join(evidence,'comparison.json'),JSON.stringify(report,null,2)+'\n');
    if(!baseline.passed || !candidate.passed) process.exitCode=1;
    console.log(JSON.stringify(report.changed));
  }
})().catch(e=>{console.error(e);process.exitCode=1});
