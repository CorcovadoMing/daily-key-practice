const test = require('node:test'), assert = require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs');
const box={module:{exports:{}}};
vm.runInNewContext(fs.readFileSync('index.html','utf8').split('// SCALE_PRACTICE_START')[1].split('// SCALE_PRACTICE_END')[0],box);
const {clickAudioSession,micCapture}=box.module.exports;
function phone({ua='iPhone Safari',initial='auto',platform,maxTouchPoints}={}) {
  const events=[]; let type=initial;
  const audioSession={get type(){return type;},set type(v){type=v;events.push(v);}};
  return {events,audioSession,userAgent:ua,platform,maxTouchPoints};
}
test('iPhone restores media playback after mic release, then releases it on stop',()=>{
 const device=phone(), s=clickAudioSession(device);
 s.click(true); s.input(true); s.click(true); s.input(false); s.click(false);
 assert.deepEqual(device.events,['playback','auto','playback','auto']);
});
test('capture first, mute/unmute, and stopping the beat while recording',()=>{
 const device=phone(), s=clickAudioSession(device);
 s.input(true); s.click(true); s.click(false); s.input(false);
 assert.deepEqual(device.events,[]);
 s.click(true); s.click(false); s.click(true); s.click(false);
 assert.deepEqual(device.events,['playback','auto','playback','auto']);
});
test('iPad desktop identification and feature-detected fallback without affecting Macs or Android',()=>{
 for(const [device,calls] of [[phone({ua:'Macintosh Safari',platform:'MacIntel',maxTouchPoints:5}),['playback','auto']],
  [phone({ua:'Macintosh Safari',platform:'MacIntel',maxTouchPoints:0}),[]],[phone({ua:'Android Chrome'}),[]]]) {
   const s=clickAudioSession(device);s.click(true);s.click(false);assert.deepEqual(device.events,calls);
 }
 for(const device of [{userAgent:'iPhone'},{userAgent:'iPhone',get audioSession(){throw new Error('unsupported');}}]){
   const s=clickAudioSession(device);assert.doesNotThrow(()=>{s.click(true);s.input(true);s.input(false);s.click(false);});
 }
});
test('preserve pre-existing mode and do not overwrite someone else’s later mode change',()=>{
 for (const initial of ['play-and-record','playback']) {
  const d=phone({initial}),s=clickAudioSession(d);s.click(true);s.input(true);s.input(false);s.click(false);
  assert.deepEqual(d.events,[]);assert.equal(d.audioSession.type,initial);
 }
 const d=phone(),s=clickAudioSession(d);s.click(true);d.audioSession.type='transient';s.click(false);
 assert.deepEqual(d.events,['playback','transient']);
});
function fixture(device) {
 const s=clickAudioSession(device), open=[]; let resolve,reject,read;
 const track={stop(){open.push('track-stop');this.readyState='ended';},readyState:'live'};
 const analyser={disconnect(){}};const source={connect(){},disconnect(){}};
 class Context {
  get state(){return 'running';}
  resume(){return Promise.resolve();}
  close(){return Promise.resolve();}
  createMediaStreamSource(){return source;}
  createAnalyser(){return analyser;}
 }
 const env={AudioContext:Context,isSecureContext:true,clearTimeout(){},clearInterval(){},setInterval(fn){read=fn;},
  navigator:{mediaDevices:{getUserMedia(){open.push(device.audioSession.type);return new Promise((a,b)=>{resolve=a;reject=b;});}}}};
 const mic=micCapture(env,()=>null,.0002,undefined,null,undefined,s.input);
 return {s,mic,track,open,read:()=>read(),allow:()=>resolve({getTracks:()=>[track],getAudioTracks:()=>[track]}),
  deny:()=>reject(Object.assign(new Error('blocked'),{name:'NotAllowedError'}))};
}
const tick=()=>new Promise(r=>setImmediate(r));
const subscriber={ready(){},frame(){},error(){}};
test('shared tuner/practice capture does not restore playback until the final consumer releases',async()=>{
 const d=phone(), f=fixture(d);f.s.click(true);const tuner=f.mic.subscribe(subscriber),practice=f.mic.subscribe(subscriber);
 assert.deepEqual(f.open,['auto']);f.allow();await tick();
 tuner();assert.equal(d.audioSession.type,'auto');assert.equal(f.track.readyState,'live');
 practice();assert.equal(f.track.readyState,'ended');assert.deepEqual(d.events,['playback','auto','playback']);
});
test('cancelled permission keeps browser routing until a late grant is stopped',async()=>{
 const d=phone(), f=fixture(d);f.s.click(true);f.mic.subscribe(subscriber)();assert.equal(d.audioSession.type,'auto');
 f.allow();await tick();assert.deepEqual(f.open,['auto','track-stop']);assert.equal(d.audioSession.type,'playback');
});
test('denied permission returns to playback without leaving the mic marked active',async()=>{
 const d=phone(), f=fixture(d);f.s.click(true);const release=f.mic.subscribe(subscriber);
 f.deny();await tick();release();assert.deepEqual(d.events,['playback','auto','playback']);
});

test('explicit input is shared with both tools; a mismatched route ends before analysis',async()=>{
 const events=[],requests=[],active=[];
 let actual='external',choice='external',track;
 const env={isSecureContext:true,AudioContext:class{
  get state(){return 'running';}resume(){return Promise.resolve();}close(){return Promise.resolve();}
  createMediaStreamSource(){events.push('analysis');return {connect(){},disconnect(){}};}
  createAnalyser(){return {disconnect(){}};}
 },setInterval(){},clearInterval(){},clearTimeout(){},navigator:{mediaDevices:{async getUserMedia(params){
  requests.push(params);track={label:'Test input',readyState:'live',stop(){this.readyState='ended';},
   getSettings(){return {deviceId:actual};}};
  return {getTracks:()=>[track],getAudioTracks:()=>[track]};
 }}}};
 const mic=micCapture(env,()=>null,.0002,undefined,null,undefined,()=>{},()=>choice,x=>active.push(x));
 const errors=[],sub={ready(){events.push('ready')},frame(){},error(x){errors.push(x)}};
 const one=mic.subscribe(sub);await tick();choice='other';
 const two=mic.subscribe(sub);await tick();
 assert.equal(requests.length,1);
 assert.equal(requests[0].audio.deviceId.exact,'external');
 assert.equal(requests[0].video,false);
 assert.equal(active[0].verified,true);
 assert.deepEqual(events,['analysis','ready','ready']);
 one();assert.equal(track.readyState,'live');two();assert.equal(track.readyState,'ended');
 actual='internal';mic.subscribe(sub);await tick();
 assert.equal(requests[1].audio.deviceId.exact,'other');
 assert.equal(track.readyState,'ended');assert.match(errors[0],/其他麥克風/);
 assert.deepEqual(events,['analysis','ready','ready']);
 choice='';mic.subscribe(sub);await tick();assert.equal(requests[2].audio.deviceId,undefined);
 assert.equal(active.at(-1).label,'Test input');
});


test('ended readyState without an event stops both consumers before reading frames',async()=>{
 const d=phone(),f=fixture(d),events=[];
 f.s.click(true);
 for(const label of ['tuner','practice'])f.mic.subscribe({
  ready(){events.push(label+' ready')},
  frame(){events.push(label+' frame')},
  error(message){assert.match(message,/麥克風已中斷/);events.push(label+' error');}
 });
 f.allow();await tick();
 const queued=f.track.onended;
 f.track.readyState='ended';f.read();queued();f.read();
 assert.deepEqual(events,['tuner ready','practice ready','tuner error','practice error']);
 assert.equal(d.audioSession.type,'playback');
 assert.equal(f.track.onended,null);
 assert.deepEqual(f.open,['auto','track-stop']);
});
