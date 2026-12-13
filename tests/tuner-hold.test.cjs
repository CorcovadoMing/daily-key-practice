const test=require('node:test'),a=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),crypto=require('crypto'),html=fs.readFileSync('index.html','utf8');
const code=html.split('// AUDIO_TOOLS_START')[1].split('// AUDIO_TOOLS_END')[0],sandbox={module:{exports:{}},Float32Array,Float64Array,Math,Number};vm.runInNewContext(code,sandbox);
function fixture(){const bands=['low-red','low-yellow','center','high-yellow','high-red'].map(segment=>({dataset:{segment},classList:{toggle(k,on){this.active=on;}}})),elements={'tuner-panel':{dataset:{}},'tuner-cents':{getAttribute(k){return this[k]??null;},setAttribute(k,v){this[k]=v}},'tuner-note':{},'tuner-needle':{style:{},dataset:{}},'tuner-meter':{dataset:{},querySelectorAll:()=>bands}},ctx={$:id=>elements[id],tunerVisual:sandbox.module.exports.tunerVisual};vm.runInNewContext(html.slice(html.indexOf('  let lastTunerReading ='),html.indexOf('  function sizeTools('))+';this.render=renderTuner;',ctx);return{elements,bands,render:ctx.render};}
test('silence holds exact note/cents/needle/band but is not live; stop clears; restart snaps',()=>{const{elements:e,bands,render}=fixture();render(null,true);a.equal(e['tuner-panel'].dataset.readingState,'empty');render({cents:17,name:'A4'});const before=JSON.stringify([e['tuner-note'].textContent,e['tuner-cents'].textContent,e['tuner-needle'].style.left,bands.map(b=>b.classList.active)]);for(let i=0;i<20;i++)render(null,true);a.equal(JSON.stringify([e['tuner-note'].textContent,e['tuner-cents'].textContent,e['tuner-needle'].style.left,bands.map(b=>b.classList.active)]),before);a.equal(e['tuner-panel'].dataset.readingState,'held');a.equal(e['tuner-meter'].dataset.active,'false');a.match(e['tuner-cents']['aria-label'],/上次/);render({cents:-23,name:'A3'});a.equal(e['tuner-panel'].dataset.readingState,'live');a.equal(e['tuner-needle'].style.transition,'none');render();render(null,true);a.equal(e['tuner-panel'].dataset.readingState,'empty');a.equal(e['tuner-note'].textContent,'—');a.equal(e['tuner-needle'].style.visibility,'hidden');});
test('held filter, stale callbacks and reviewed metronome wiring stay pinned',()=>{
 a.match(html,/#tuner-panel\[data-reading-state="held"\] \.audio-meter-wrap\{filter:grayscale\(1\)\}/);
 a.match(html,/frame\(raw\) \{[^\n]*\n[^\n]*\n\s*if \(generation !== tunerGeneration \|\| !tunerRunning\) return;/);
 const metro=html.slice(html.indexOf('  function legacyMetro()'),html.indexOf('  let tunerRelease'))
  .replace('metronome-worklet.js?v=20261126-066','metronome-worklet.js?v=ab1')
  .replace('metronome-worklet.js?v=20261204-tempo-phase','metronome-worklet.js?v=20261127-accents1')
  .replace('volume / 100 * metroPeakLevel, nextBeat','volume / 100 * 0.65, nextBeat');
 a.equal(crypto.createHash('sha256').update(metro).digest('hex'),'ba2a8927f7c9d5ca48f1d9fad1452ac967017dfaf8d8ed0f581ed01777ac0790');
});
test('A4 calibration invalidates only a reading from a different reference',()=>{
 const input={value:'0442'},calls=[],c={lastTunerReading:{reference:442},tunerRunning:true,
  $:()=>input,
  smooth:{reset:()=>calls.push('reset')},renderTuner:()=>calls.push('clear'),tunerFeedback:value=>calls.push(value)};
 const calibration=html.slice(html.indexOf('  const normalizeA4'),html.indexOf('  const ignoreClick'));
 vm.runInNewContext(calibration+';this.reference=a4Reference;'+html.slice(html.indexOf("  $('tuner-a').onchange"),html.indexOf('  function closeTool')),c);
 a.equal(c.reference(),442);
 input.value='4';a.equal(c.reference(),442,'typing a partial reference must not retune');
 input.value='435';a.equal(c.reference(),442,'a complete but uncommitted value must not retune');
 input.value='0442';
 input.onchange();a.equal(input.value,442);a.deepEqual(calls,['reset']);
 input.value='435';input.onchange();a.equal(input.value,435);a.equal(c.reference(),435);a.deepEqual(calls,['reset','reset','clear','listening']);
 c.tunerRunning=false;c.lastTunerReading=null;input.value='2';input.onchange();
 a.equal(input.value,430);a.deepEqual(calls,['reset','reset','clear','listening','reset']);
});
test('tempo edits keep the last committed speed when blank and only reconfigure on valid changes',()=>{
 const number={value:'80'},range={value:'80'},calls=[];
 const ctx={$:id=>id==='metro-bpm'?number:range,configureWorklet:()=>calls.push('configure'),metroUI:()=>calls.push('ui')};
 const helper=html.slice(html.indexOf('  const normalizeMetroBpm'),html.indexOf('  const bpm ='));
 const bind=html.slice(html.indexOf('  function commitMetroBpm'),html.indexOf("  $('metro-beats').onchange"));
 vm.runInNewContext(helper+bind,ctx);
 number.value='112';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[112,112,2]);
 number.value='';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[112,112,2]);
 number.value='1e';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[112,112,2]);
 number.value='129.6';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[130,130,4]);
 range.value='131';range.oninput();
 a.deepEqual([number.value,range.value,calls.length],[131,131,6]);
 number.value='999';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[240,240,8]);
 number.value='0';number.onchange();
 a.deepEqual([number.value,range.value,calls.length],[30,30,10]);
});


test('identical readouts keep note and cents nodes, but held/live semantics still change',()=>{
 const {elements:e,render}=fixture(),writes={note:0,cents:0,aria:0,state:0};
 const prop=(o,key,q)=>{let x=o[key];Object.defineProperty(o,key,{get:()=>x,set:v=>{x=v;writes[q]++;}});};
 const n=e['tuner-note'],c=e['tuner-cents'],p=e['tuner-panel'];
 prop(n,'textContent','note');prop(c,'textContent','cents');prop(c,'aria-label','aria');prop(p.dataset,'readingState','state');
 render({cents:5.01,name:'A3',reference:442});
 for(let i=0;i<100;i++)render({cents:5.02,name:'A3',reference:442});
 a.deepEqual(writes,{note:1,cents:1,aria:1,state:1});
 render(null,true);for(let i=0;i<20;i++)render(null,true);
 a.deepEqual(writes,{note:1,cents:1,aria:2,state:2});
 a.match(c['aria-label'],/上次音分/);
 render({cents:5.01,name:'A3',reference:442});
 a.deepEqual(writes,{note:1,cents:1,aria:3,state:3});
 render({cents:-8,name:'D3',reference:442});
 a.deepEqual(writes,{note:2,cents:2,aria:3,state:3});
 render();
 a.deepEqual(writes,{note:3,cents:3,aria:3,state:4});
 a.equal(n.textContent,'—');a.equal(c.textContent,'—');
});
