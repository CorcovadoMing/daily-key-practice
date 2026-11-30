const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const A=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=process.argv[2]||process.cwd();
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1'),f=url.pathname.endsWith('/')?'index.html':path.basename(url.pathname);
  if(!/^(index\.html|fingerboard(?:-editor)?\.js|fingering-presets\.js|classroom\.js|firebase-config\.js|metronome-worklet\.js)$/.test(f)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',f.endsWith('.js')?'text/javascript':'text/html');res.end(fs.readFileSync(path.join(root,f)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let b;
 try{
 b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined});
 for(const [width,mode] of [[320,'light'],[390,'dark'],[768,'light'],[1280,'dark']]){
  const p=await b.newPage({viewport:{width,height:850},colorScheme:mode});
  await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await p.addInitScript(()=>{
   Math.random=()=>0;
   navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('local permission fixture','NotAllowedError'));
  });
  await p.goto(origin+'/experimental/');
  await p.locator('#draw-button').click();
  const card=p.locator('.key-card').first(), scale=card.locator('.scale-exercise');
  await scale.waitFor({state:'attached'});
  if(!(await scale.isVisible()))await card.locator('.key-title').click();
  const status=scale.locator('.scale-practice-status'),demo=scale.locator('.scale-practice-demo-status');
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('Accessibility.enable');
  const idFor=async locator=>{
   const marker='status-fixture-'+(await locator.getAttribute('class')).split(' ').at(-1);
   await locator.evaluate((e,id)=>e.id=id,marker);
   const {root}=await cdp.send('DOM.getDocument'),{nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#'+marker});
   const {node}=await cdp.send('DOM.describeNode',{nodeId});return node.backendNodeId;
  };
  const ax=async id=>(await cdp.send('Accessibility.getPartialAXTree',{backendNodeId:id,fetchRelatives:false})).nodes[0];
  const sId=await idFor(status),dId=await idFor(demo);
  const inspect=await Promise.all([ax(sId),ax(dId)]);
  console.log(width,mode,'empty status ignored:',inspect.map(x=>x.ignored));
  A.ok(inspect.every(node=>!node.ignored&&node.role.value==='status'),'empty regions must be accessible before the first message');
  A.ok(inspect.every(node=>node.properties.some(x=>x.name==='live'&&x.value.value==='polite')));
  for(const el of [status,demo])A.equal(await el.evaluate(e=>e.getBoundingClientRect().height),1);
  const button=scale.getByRole('button',{name:/^開始.*練習/}).first();
  await button.focus();await button.press('Enter');
  await p.waitForFunction(()=>document.querySelector('#status-fixture-scale-practice-status').textContent.length>0);
  await p.waitForFunction(()=>document.querySelector('#status-fixture-scale-practice-status').textContent.includes('麥克風')&&!document.querySelector('#status-fixture-scale-practice-status').textContent.includes('等待'));
  A.ok(await button.evaluate(e=>document.activeElement===e),'a capture error must not steal focus');
  A.equal((await ax(sId)).nodeId,inspect[0].nodeId);
  A.ok((await status.evaluate(e=>e.getBoundingClientRect().height))>1);
  await p.evaluate(()=>{window.AudioContext=undefined;window.webkitAudioContext=undefined;});
  const demoButton=scale.getByRole('button',{name:/^先聽一次/}).first();
  await demoButton.focus();await demoButton.press('Enter');
  await p.waitForFunction(()=>document.querySelector('#status-fixture-scale-practice-demo-status').textContent.includes('無法播放'));
  A.ok(await demoButton.evaluate(e=>document.activeElement===e),'a demo error must not steal focus');
  A.equal((await ax(dId)).nodeId,inspect[1].nodeId);
  A.ok((await demo.evaluate(e=>e.getBoundingClientRect().height))>1);
  await p.close();
 }
 }finally{await b?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
