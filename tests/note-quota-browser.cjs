const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),A=require('node:assert/strict');
const root=process.env.DKP_ROOT||process.cwd();
(async()=>{
 const server=http.createServer((q,r)=>{let f=new URL(q.url,'http://test').pathname.replace(/^\/experimental\//,'')||'index.html';
  try{r.setHeader('content-type',f.endsWith('.js')?'text/javascript':'text/html');r.end(fs.readFileSync(path.join(root,f)));}
  catch{r.writeHead(404);r.end();}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let b;
 try{b=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{});const host='http://127.0.0.1:'+server.address().port;
 const cases=[[320,548,'light',200],[390,844,'dark',100],[690,360,'dark',200],[768,1024,'light',200],[1280,850,'dark',100]];
 for(const [width,height,colorScheme,zoom] of cases){
 const p=await b.newPage({viewport:{width,height},hasTouch:width<800,isMobile:width<800,colorScheme,reducedMotion:'reduce'});
 await p.route('**/*',r=>r.request().url().startsWith(host+'/')?r.continue():r.abort());
 await p.addInitScript(()=>{
  const d=new Date(),day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const ns='daily-key-practice:experimental:',key=ns+'key-note:major-0';
  localStorage.setItem(ns+'v1',JSON.stringify({version:1,sessions:{[day]:{date:day,createdAt:Date.now(),majorIds:[0],minorIds:[0],doneIds:[]}},personalHistory:[],classroomHistory:[],fingerings:{},preferences:{majorCount:1,minorCount:1}}));
  localStorage.setItem(key,'留下的原本筆記');
  const set=Storage.prototype.setItem;window.failNoteSave=true;
  Storage.prototype.setItem=function(k,v){if(window.failNoteSave&&k===key)throw new DOMException('Quota exceeded','QuotaExceededError');return set.call(this,k,v);};
 });
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(host+'/experimental/',{waitUntil:'domcontentloaded'});
 if((await p.locator('html').getAttribute('data-appearance')==='dark')!==(colorScheme==='dark'))await p.locator('#appearance-toggle').click();
 if(zoom===200)await p.addStyleTag({content:'html{font-size:200%!important}'});
 const opener=p.locator('.key-card[data-key-id="major-0"] .student-note-button'),dialog=p.locator('dialog.student-note-dialog'),input=dialog.locator('textarea');
 const activate=sel=>width<800?sel.tap({timeout:4000}):sel.click({timeout:4000});
 await activate(opener);
 await input.fill('下一次在換把前先慢一遍');
 const saved=()=>p.evaluate(()=>localStorage.getItem('daily-key-practice:experimental:key-note:major-0'));
 const save=dialog.getByRole('button',{name:'儲存筆記',exact:true});
 await activate(save);
 const report=await dialog.getByRole('status').textContent(),privacy=await dialog.getByText('只保存在這個瀏覽器',{exact:false}).count();
 A.equal(await input.inputValue(),'下一次在換把前先慢一遍');A.equal(await saved(),'留下的原本筆記');
 A.equal(await dialog.isVisible(),true);
 if(process.env.BASELINE==='1'){A.equal(report,'');A.equal(privacy,0);console.log('REPRODUCED: missing live alert and removed privacy copy',{width,height});await p.close();continue;}
 A.match(report,/無法儲存/);A.equal(privacy,1);
 await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
 A.equal(await dialog.getByRole('status').evaluate(e=>{const r=e.getBoundingClientRect(),d=e.closest('dialog').getBoundingClientRect();return r.top>=Math.max(0,d.top)-1&&r.bottom<=Math.min(innerHeight,d.bottom)+1;}),true);
 await p.keyboard.press('Escape');A.equal(await dialog.isVisible(),true);A.match(await dialog.getByRole('status').textContent(),/無法儲存/);
 A.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 await p.evaluate(()=>window.failNoteSave=false);await activate(save);
 await dialog.waitFor({state:'detached'});
 A.equal(await saved(),'下一次在換把前先慢一遍');A.equal(await opener.evaluate(e=>e===document.activeElement),true);
 A.deepEqual(errors,[]);
 await activate(opener);
 A.equal(await input.inputValue(),'下一次在換把前先慢一遍');
 await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 console.log('PASS: draft retained, privacy still visible, status updated, retry saved, focus restored',{width,height,colorScheme,zoom});
 await p.close();}
 }finally{await b?.close(); await new Promise(ok=>server.close(ok));}
})().catch(e=>{console.error(e);process.exitCode=1});
