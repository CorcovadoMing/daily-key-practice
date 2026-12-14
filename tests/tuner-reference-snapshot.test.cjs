const test=require('node:test'), A=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8');
const segment=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+a.length));
const flush=()=>new Promise(ok=>setImmediate(ok));
function make({swift=true}={}){
 const elements=new Map(), events=[],packets=[];let listener;
 const c={performance:{now:()=>0},tunerDetector:swift?'swift':'existing',detectorRevision:0,swiftReady:swift,swiftFailed:false,lastSignal:0,lastTunerReading:null,pending:false,tunerRunning:false,tunerGeneration:0,tunerRelease:null,swiftClick:()=>false,clickIsAudible:()=>false,
 $:id=>{if(!elements.has(id))elements.set(id,{dataset:{},value:'442',setAttribute(){}});return elements.get(id);},
 swiftBatches:raw=>new Promise((ok,fail)=>packets.push({ok,fail,raw})), capture:{subscribe(x){listener=x;return()=>{};}},
 smooth:{reset(){},push:x=>x},pitchReading:(hz,ref)=>({hz,ref,name:hz<300?'A3':'A4'}),
 renderTuner(r=null,hold=false){if(!hold)c.lastTunerReading=r;events.push(hold?'held':r);},
 prepareSwift(){c.$('tuner-panel').dataset.feedback='listening';},tunerNotice:msg=>events.push(msg)};
 vm.runInNewContext(segment('  const normalizeA4','  const ignoreClick')+segment('  function tunerFeedback','  function closeTool')+';this.start=startTuner;this.stop=stopTuner;this.reference=a4Reference;',c);
 c.start();listener.ready();const input=c.$('tuner-a');
 return {c,events,packets,edit(v){input.value=String(v);input.onchange();},tick(now,hz){listener.frame({now,frequency:hz,readSwift:true});},result(){return c.lastTunerReading;},status(){return c.$('tuner-panel').dataset.feedback;}};
}
test('old asynchronous detections cannot repopulate after changing reference, including changing it away and back',async()=>{
 const f=make();f.tick(100,221);await flush();A.equal(f.packets.length,1);
 f.edit(435);f.edit(442);f.packets[0].ok([{now:100,frequency:221}]);await flush();
 A.equal(f.result(),null);A.equal(f.status(),'listening');
 f.tick(110,435);await flush();A.equal(f.packets.length,2);
 f.packets[1].ok([{now:110,frequency:435}]);await flush();
 A.equal(f.result().hz,435);A.equal(f.result().ref,442);A.equal(f.status(),'live');
});
test('late Swift error under old reference is ignored; same-reference commit does not discard valid result',async()=>{
 const f=make();f.tick(100,221);await flush();
 f.edit(435);f.packets[0].fail(Error('superseded'));await flush();A.equal(f.status(),'listening');
 f.tick(112,217.5);await flush();f.edit('0435');f.packets[1].ok([{now:112,frequency:217.5}]);await flush();
 A.equal(f.result().ref,435);A.equal(f.result().hz,217.5);
});
test('traditional tuner accepts first frame after reference change without waiting for old cadence',()=>{
 const f=make({swift:false});f.tick(100,221);A.equal(f.result().ref,442);
 f.edit(435);A.equal(f.result(),null);f.tick(105,217.5);A.equal(f.result().ref,435);
});
