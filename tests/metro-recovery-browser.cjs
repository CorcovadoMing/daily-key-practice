const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
module.exports=(async()=>{
 const server=http.createServer((request,response)=>{
  const name=path.basename(new URL(request.url,'http://localhost').pathname)||'index.html';
  if(!/^(index\.html|fingering-presets\.js|fingerboard(?:-editor)?\.js|classroom\.js|firebase-config\.js|metronome-worklet\.js)$/.test(name)){
   response.statusCode=404;return response.end();
  }
  response.setHeader('content-type',name.endsWith('.js')?'text/javascript':'text/html');
  response.end(fs.readFileSync(path.join(__dirname,'..',name)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;let browser;
 try {
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});
  for(const [width,mode] of [[320,'resume'],[390,'worklet']]){
   const page=await browser.newPage({viewport:{width,height:850},isMobile:true,hasTouch:true,reducedMotion:'reduce',userAgent:'iPhone Safari'});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
   await page.addInitScript(type=>{
    const A=window.AudioContext,native=A.prototype.resume;let owns='auto';
    window.routeChanges=[];window.notesStarted=0;
    Object.defineProperty(navigator,'audioSession',{value:{get type(){return owns;},set type(v){owns=v;routeChanges.push(v);}}});
    if(type==='resume')A.prototype.resume=function(){
     if(!window.releaseResume)return new Promise((ok,fail)=>{
      window.releaseResume=()=>native.call(this).then(ok,fail);
     });
     return native.call(this);
    };
    else{
     const read=Object.getOwnPropertyDescriptor(BaseAudioContext.prototype,'audioWorklet').get;
     Object.defineProperty(BaseAudioContext.prototype,'audioWorklet',{get(){
      const target=read.call(this);
      return {addModule:url=>new Promise((ok,fail)=>{
       window.releaseModule=()=>target.addModule(url).then(ok,fail);
      })};
     }});
    }
    const oscillator=A.prototype.createOscillator;
    A.prototype.createOscillator=function(...args){window.notesStarted++;return oscillator.apply(this,args);};
    const node=window.AudioWorkletNode;
    window.AudioWorkletNode=class extends node{constructor(...args){super(...args);window.workletsStarted=(window.workletsStarted||0)+1;}};
   },mode);
   await page.goto(base+'/index.html');
   if(mode==='worklet')await page.locator('#appearance-toggle').click();
   const button=page.locator('#metronome-open'),status=page.locator('#metro-status');
   const rect=await button.boundingBox();
   await button.tap();
   assert.equal(await button.getAttribute('aria-pressed'),'true');
   await page.waitForFunction(m=>typeof window[m]==='function',mode==='resume'?'releaseResume':'releaseModule');
   if(mode==='resume'){
    await page.waitForFunction(()=>document.querySelector('#metronome-open').getAttribute('aria-pressed')==='false',{},{timeout:7000});
    assert.match(await status.innerText(),/逾時.*再試/);
    assert.equal(await status.isVisible(),true);
    assert.deepEqual(await page.evaluate(()=>routeChanges),['playback','auto']);
    await page.evaluate(()=>releaseResume());
    assert.deepEqual(await page.evaluate(()=>[notesStarted,window.workletsStarted||0]),[0,0]);
    await button.tap();
    await page.waitForFunction(()=>window.workletsStarted===1);
   }else{
    await page.waitForFunction(()=>document.querySelector('#metro-status').textContent.includes('相容節拍模式'),{},{timeout:7000});
    await page.waitForFunction(()=>notesStarted>0);
    await page.evaluate(()=>releaseModule());
    assert.equal(await page.evaluate(()=>window.workletsStarted||0),0);
   }
   assert.equal(await button.getAttribute('aria-pressed'),'true');
   assert.deepEqual(await button.boundingBox(),rect);
   await button.tap();assert.equal(await button.getAttribute('aria-pressed'),'false');
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({kind:'metro-recovery',width,mode,passed:true}));
   await page.close();
  }
 } finally {await browser?.close(); await new Promise(resolve=>server.close(resolve));}
})();
if(require.main===module)module.exports.catch(error=>{console.error(error);process.exitCode=1;});
