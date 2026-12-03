const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function processor(rate=48000){let P;const messages=[];const c={sampleRate:rate,currentTime:0,AudioWorkletProcessor:class{constructor(){this.port={postMessage:m=>messages.push({...m,time:c.currentTime})};}},registerProcessor:(n,p)=>P=p};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../metronome-worklet.js'),'utf8'),c);const p=new P();return {p,c,messages,send:d=>p.port.onmessage({data:d}),render(seconds){let peak=0;for(let i=0;i<seconds*rate/128;i++){let out=new Float32Array(128);p.process([],[[out]]);peak=Math.max(peak,...out.map(Math.abs));c.currentTime+=128/rate;}return peak;}};}
for(const rate of [44100,48000])test(`B audio timing, accent, gain and stop at ${rate}`,()=>{const x=processor(rate);x.send({type:'start',settings:{bpm:120,count:3,accent:2,volume:100}});const peak=x.render(1.1);assert.ok(peak>.60&&peak<=.65);assert.deepEqual(x.messages.map(m=>m.beat),[1,2,3]);assert.deepEqual(x.messages.map(m=>m.accented),[false,true,false]);assert.ok(x.messages.every(m=>m.at>=m.time&&m.at-m.time<128/rate));assert.ok(Math.abs(x.messages[1].at-x.messages[0].at-.5)<=1/rate);assert.ok(Math.abs(x.messages[1].time-x.messages[0].time-.5)<.004);assert.equal(x.p.frequency,850);x.send({type:'stop'});assert.equal(x.render(.8),0);assert.equal(x.messages.length,3);});
test('B settings changes, silence, restart and no missed-beat burst',()=>{const x=processor();x.send({type:'start'});x.render(.1);x.send({type:'configure',settings:{bpm:240,volume:0,count:2,accent:2},resetBeat:true});assert.equal(x.render(1.5),0);assert.ok(x.messages.slice(-3).every(m=>m.count===2));x.c.currentTime+=20;const count=x.messages.length;x.render(.002);assert.equal(x.messages.length,count+1);x.send({type:'stop'});x.send({type:'start',settings:{volume:100}});x.render(.1);assert.equal(x.messages.at(-1).beat,1);});
function controller({unsupported=false,reject=false,delayed=false,holdResume=false,device={}}={}){const elements={};const defaults={'metro-bpm':80,'metro-beats':4,'metro-accent':1,'metro-volume':100};const $=id=>elements[id]??=( {value:defaults[id],textContent:'',setAttribute(k,v){(writes[id]??={})[k]=v;},addEventListener(){},replaceChildren(){}} );let intervals=0,nodes=[],ramps=[],frequencies=[];let resolveModule,resolveResume,nTimer=0;const timers=new Map(),writes={};const resumePromise=holdResume?new Promise(r=>{resolveResume=r;}):Promise.resolve();const modulePromise=delayed?new Promise(r=>resolveModule=r):reject?Promise.reject(new Error('missing')):Promise.resolve();class Context{constructor(){this.state='running';this.currentTime=0;this.destination={};this.audioWorklet=unsupported?null:{addModule:()=>modulePromise};}resume(){if(holdResume)this.state='suspended';return resumePromise.then(()=>{this.state='running';});}addEventListener(){}createOscillator(){return {frequency:{},connect(){},disconnect(){},start(time){frequencies.push({value:this.frequency.value,time});},stop(){}};}createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(value,time){ramps.push({value,time});},exponentialRampToValueAtTime(){}},connect(){}};}}class Node{constructor(){this.messages=[];this.port={postMessage:m=>this.messages.push(m),close:()=>this.closed=true};nodes.push(this);}connect(){this.connected=true;}disconnect(){this.connected=false;}}
const m={module:{exports:{}}};vm.runInNewContext(html.split('// SCALE_PRACTICE_START')[1].split('// SCALE_PRACTICE_END')[0],m);
const c={window:{navigator:device,AudioContext:Context,AudioWorkletNode:Node,CelloScalePractice:m.module.exports},AudioWorkletNode:Node,$,setInterval:()=>{intervals++;return 1;},clearInterval:id=>{if(id)intervals=0;},setTimeout(fn,delay){timers.set(++nTimer,{fn,delay});return nTimer;},clearTimeout(id){timers.delete(id);},document:{createElement:()=>({})}};vm.runInNewContext(html.slice(html.indexOf('  const Context = window.AudioContext'),html.indexOf('  let tunerRelease'))+';globalThis.api={startMetro,stopMetro,metroSettings};',c);return {...c,$,nodes,ramps,frequencies,resolveModule,resolveResume,writes,watchdogs:()=>[...timers.values()].filter(x=>x.delay===4000),expire(){for(const [id,{fn,delay}] of timers)if(delay===4000){timers.delete(id);fn();}},intervals:()=>intervals};}
test('AudioWorklet is default with no user-facing A/B selector; stops and restarts alone',async()=>{assert.doesNotMatch(html,/id="metro-engine"/);const x=controller();await x.api.startMetro();assert.equal(x.intervals(),0);assert.equal(x.nodes[0].connected,true);x.api.stopMetro();assert.equal(x.nodes[0].connected,false);assert.equal(x.intervals(),0);await x.api.startMetro();assert.equal(x.nodes[1].connected,true);assert.equal(x.intervals(),0);});
for(const mode of ['unsupported','reject'])test(`AudioWorklet ${mode} uses internal fallback with honest message`,async()=>{const x=controller({[mode]:true});await x.api.startMetro();assert.equal(x.intervals(),1);assert.match(x.$('metro-status').textContent,/相容節拍模式/);x.api.stopMetro();assert.equal(x.intervals(),0);await x.api.startMetro();assert.equal(x.intervals(),1);assert.match(x.$('metro-status').textContent,/相容節拍模式/);});
test('cancel during module loading cannot start late audio',async()=>{const x=controller({delayed:true});const started=x.api.startMetro();await Promise.resolve();x.api.stopMetro();x.resolveModule();await started;assert.equal(x.intervals(),0);assert.ok(x.nodes.every(n=>!n.connected));});
test('B live BPM/volume changes forward settings, processor error stops cleanly',async()=>{const x=controller();await x.api.startMetro();x.$('metro-bpm').value=150;x.$('metro-bpm').onchange();assert.equal(x.nodes[0].messages.at(-1).settings.bpm,150);x.nodes[0].onprocessorerror();assert.equal(x.nodes[0].connected,false);assert.equal(x.intervals(),0);assert.match(x.$('metro-status').textContent,/再次按開始/);await x.api.startMetro();assert.equal(x.intervals(),1);assert.equal(x.nodes.length,1);assert.match(x.$('metro-status').textContent,/相容節拍模式/);});

const iphone = {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'};
const ipad = {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', platform:'MacIntel',maxTouchPoints:5};
for (const [name,device,level] of [
 ['iPhone Safari',iphone,.85],['iPad desktop Safari',ipad,.85],
 ['iPad mobile Safari',{userAgent:iphone.userAgent.replace('iPhone','iPad')},.85],
 ['Mac Safari',{...ipad,maxTouchPoints:0},.65],
 ['Android',{userAgent:'Android Chrome/130 Safari/537.36'},.65],
 ['iPhone Chrome',{userAgent:iphone.userAgent+' CriOS/130'},.65],
 ['iPhone Firefox',{userAgent:iphone.userAgent+' FxiOS/130'},.65],
 ['unknown',{},.65]
]) test(`${name}: Worklet and fallback share peak, slider, mute and accent`,async()=>{
 const primary=controller({device});await primary.api.startMetro();
 assert.equal(primary.nodes[0].messages.at(-1).settings.peakLevel,level);
 for(const volume of [0,25,50,100]) {
  const fallback=controller({device,unsupported:true});fallback.$('metro-volume').value=volume;
  await fallback.api.startMetro();
  assert.equal(fallback.ramps.length,volume?1:0);
  if(volume){assert.equal(fallback.ramps[0].value,level*volume/100);assert.equal(fallback.frequencies[0].value,1200);}
  const w=processor();w.send({type:'start',settings:{...primary.nodes[0].messages.at(-1).settings,volume}});
  const peak=w.render(.11);assert.ok(peak<=level*volume/100+1e-7);assert.ok(peak>=level*volume/100*.95);
  assert.equal(w.p.peak,level*volume/100);assert.equal(w.p.frequency,1200);
 }
});
for(const rate of [44100,48000])test(`iOS generated audio bounded, clocks unchanged at ${rate}`,()=>{
 for(const bpm of [30,80,240])for(const volume of [0,25,50,100]) {
  const base=processor(rate),ios=processor(rate);
  for(const [x,peakLevel] of [[base,.65],[ios,.85]])x.send({type:'start',settings:{bpm,count:4,accent:2,volume,peakLevel}});
  const b=base.render(2.2),i=ios.render(2.2);
  assert.deepEqual(ios.messages,base.messages);assert.equal(ios.p.frequency,base.p.frequency);
  assert.ok(Number.isFinite(i)&&i<1);assert.ok(i<=.85*volume/100+1e-7);
  if(volume)assert.ok(i>b*1.2);else assert.equal(i,0);
 }
});
test('audio asset cache bust and malformed peak clamping',()=>{
 assert.match(html,/metronome-worklet\.js\?v=20261204-tempo-phase/);
 for(const peakLevel of [4,Infinity,NaN,-1]) {const x=processor();x.send({type:'start',settings:{volume:200,peakLevel}});const peak=x.render(.2);assert.ok(Number.isFinite(peak)&&peak<=.85);}
});
test('six eighth-note clicks use independent 2+4 marks without changing tempo; zero accents is explicit',()=>{
 const x=processor();
 x.send({type:'start',settings:{count:6,bpm:240,accentMask:0b001010}});
 x.render(1.58);
 assert.deepEqual(x.messages.map(m=>m.beat),[1,2,3,4,5,6,1]);
 assert.deepEqual(x.messages.map(m=>m.accented),[false,true,false,true,false,false,false]);
 assert.ok(x.messages.slice(1).every((m,i)=>Math.abs(m.at-x.messages[i].at-.25)<=1/48000));
 x.send({type:'configure',settings:{accentMask:0}});
 x.render(1.6);
 assert.equal(x.messages[7].beat,2);
 assert.ok(x.messages.slice(7).every(m=>!m.accented));
});
test('meter picker and real accent control send a mask; changing accents preserves beat phase',async()=>{
 const x=controller();await x.api.startMetro();
 const buttons=x.$('metro-accents');
 assert.equal((buttons.innerHTML.match(/data-unit="4"/g)||[]).length,4);
 x.$('metro-beats').value=6;x.$('metro-beats').onchange();
 assert.equal(x.$('metro-bpm-label').textContent,'♪ BPM');
 assert.equal((buttons.innerHTML.match(/data-unit="8"/g)||[]).length,6);
 const marks={};
 for(const i of [0,1,3]){
   const node={dataset:{beat:String(i)},setAttribute:(key,value)=>marks[i]=value};
   buttons.onclick({target:{closest:()=>node}});
 }
 assert.deepEqual(marks,{0:'false',1:'true',3:'true'});
 const last=x.nodes[0].messages.at(-1);
 assert.equal(last.settings.accentMask,0b001010);assert.equal(last.resetBeat,false);
 x.$('metro-beats').value=2;x.$('metro-beats').onchange();
 assert.equal(x.nodes[0].messages.at(-1).settings.accentMask,0b10);
 assert.equal(x.nodes[0].messages.at(-1).resetBeat,true);
 assert.doesNotMatch(html,/id="metro-beat"/);
});

const nextTurn=()=>new Promise(r=>setImmediate(r));
test('a stalled audio resume restores Retry and clears owned playback; a late resume cannot sound',async()=>{
 const changes=[];let route='auto';
 const device={userAgent:'iPhone Safari',audioSession:{get type(){return route;},set type(v){changes.push(v);route=v;}}};
 const x=controller({holdResume:true,device}),start=x.api.startMetro();
 assert.equal(x.writes['metronome-open']['aria-pressed'],'true');
 assert.equal(route,'playback');
 assert.equal(x.watchdogs().length,1,'bounded audio start installed before browser settles');
 x.expire();await start;
 assert.equal(x.writes['metronome-open']['aria-pressed'],'false');
 assert.match(x.$('metro-status').textContent,/逾時.*再試/);
 assert.deepEqual(changes,['playback','auto']);
 x.resolveResume();await nextTurn();
 assert.equal(x.nodes.length,0);assert.equal(x.intervals(),0);
 await x.api.startMetro();assert.equal(x.nodes.filter(n=>n.connected).length,1);x.api.stopMetro();
});
test('a stalled Worklet loads only one fallback, and never connects a late node',async()=>{
 const x=controller({delayed:true}),start=x.api.startMetro();await nextTurn();
 assert.equal(x.watchdogs().length,1,'bounded engine load');
 x.expire();await start;
 assert.equal(x.intervals(),1);assert.match(x.$('metro-status').textContent,/相容節拍模式/);
 x.resolveModule();await nextTurn();
 assert.equal(x.nodes.length,0);assert.equal(x.intervals(),1);x.api.stopMetro();assert.equal(x.intervals(),0);
});
test('cancelling startup removes its watchdog without notifying or starting a late playback',async()=>{
 const x=controller({holdResume:true}),start=x.api.startMetro();assert.equal(x.watchdogs().length,1);
 x.api.stopMetro();await start;assert.equal(x.watchdogs().length,0);
 x.resolveResume();await nextTurn();
 assert.equal(x.$('metro-status').textContent,'');assert.equal(x.nodes.length,0);
});

for (const rate of [44100,48000]) for (const [before,after] of [[30,240],[240,30]]) test(`live BPM ${before}→${after} preserves fraction and beat order at ${rate} Hz`,()=>{
 const x=processor(rate),near=(a,b)=>assert.ok(Math.abs(a-b)<=1/rate+1e-9,`${a} versus ${b}`);
 x.send({type:'start',settings:{bpm:before,count:4,accentMask:3}});
 x.render(.027);x.send({type:'configure',settings:{bpm:after}});
 x.render(.036);near(x.messages[0].at,.05);
 x.send({type:'configure',settings:{bpm:before}});x.render(.062);
 const now=x.c.currentTime, fraction=(x.p.next-now)*before/60;
 assert.ok(fraction>0&&fraction<1);
 const expected=now+fraction*60/after;
 x.send({type:'configure',settings:{bpm:after}});
 near(x.p.next,expected);
 x.send({type:'configure',settings:{volume:0,accentMask:2}});
 near(x.p.next,expected);
 x.render((expected-now)+60/after+.02);
 assert.deepEqual(x.messages.map(m=>m.beat),[1,2,3]);
 assert.deepEqual(x.messages.map(m=>m.accented),[true,true,false]);
 near(x.messages[1].at,expected);near(x.messages[2].at-x.messages[1].at,60/after);
});

test('both metronome engines read only committed numeric edits and live slider changes',async()=>{
  for(const unsupported of [false,true]){
    const x=controller({unsupported});await x.api.startMetro();
    x.$('metro-bpm').value='2';assert.equal(x.api.metroSettings().bpm,80);
    x.$('metro-bpm').value='160';assert.equal(x.api.metroSettings().bpm,80);
    x.$('metro-bpm').onchange();
    assert.equal(x.api.metroSettings().bpm,160);assert.equal(x.$('metro-slider').value,160);
    x.$('metro-slider').value='110';x.$('metro-slider').oninput();
    assert.equal(x.api.metroSettings().bpm,110);assert.equal(x.$('metro-bpm').value,110);
    x.$('metro-bpm').value='400';x.$('metro-bpm').onchange();
    assert.equal(x.api.metroSettings().bpm,240);
    if(!unsupported)assert.deepEqual(x.nodes[0].messages.slice(-3).map(x=>x.settings.bpm),[160,110,240]);
    x.api.stopMetro();
  }
});
