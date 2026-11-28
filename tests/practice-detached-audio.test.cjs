const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function load(name){const ctx={module:{exports:{}},window:{}};vm.runInNewContext(html.split('// '+name+'_START')[1].split('// '+name+'_END')[0],ctx);return ctx.module.exports;}
const {detectPitch,pitchReading}=load('AUDIO_TOOLS'),{trackNotes,align}=load('SCALE_PRACTICE');
const hz=midi=>442*2**((midi-69)/12);
const keys=[[36,38,40,41,43,45,47,48,47,45,43,41,40,38,36],[43,45,47,48,50,52,54,55,54,52,50,48,47,45,43]];
function motif(notes,ms,spacing,{noiseOnly=false,omitted=-1}={}){
 return t=>{
  const i=Math.floor(t/spacing),p=t-i*spacing;if(t<0||i>=notes.length||i===omitted||p>=ms)return 0;
  const f=hz(notes[i]),sec=p/1000,attack=Math.min(1,p/7,(ms-p)/8),gain=Math.max(0,attack);
  const motion=.14*Math.sin(2*Math.PI*f*sec)+.16*Math.sin(4*Math.PI*f*sec+.4)+.05*Math.sin(6*Math.PI*f*sec+.3)+.037*Math.sin(10*Math.PI*f*sec);
  // Fixed aperiodic attack; no input-dependent score logic.
  const seed=(Math.floor(t*2048)<<3)^0xbad7ee;
  const n=(((Math.imul(seed^(seed>>>7),0xcc90c113)>>>7)&4095)/2048-1);
  return (noiseOnly?0:gain*motion)+n*(.008*gain+.074*Math.max(0,1-p/7));
 };
}
function listen(render,rate,offset,duration){
 const buf=new Float32Array(Math.round(rate*.053)),track=trackNotes({stableMs:24,minFrames:2,releaseMs:65}),out=[];
 for(let t=offset;t<duration;t+=27){
   for(let i=0;i<buf.length;i++)buf[i]=render(t-(buf.length-i-1)/rate*1000);
   const f=detectPitch(buf,rate),r=f?pitchReading(f,442):null,evt=track(r,t);
   if(evt)out.push(evt);
 }
 return out;
}
// Pedagogical reference: detached on-string playing intentionally leaves
// space; this fixture measures heard pitches, not a physical bow gesture.
// https://www.ailbhemcdonagh.com/teaching/cello-basics/20-staccato
for(const [name,notes,ms] of [['low-C',keys[0],115],['G',keys[1],90]]){
 test(`traditional pitch follows detached ${name} ${ms}ms notes without filling a missing apex`,()=>{
  const spacing=ms+43,duration=notes.length*spacing+140,expected=notes.map(midi=>({midi}));
  for(const rate of [44100,48000])for(const offset of [0,7,14,21]){
   const read=options=>listen(motif(notes,ms,spacing,options),rate,offset,duration);
   const heard=read({});
   assert.deepEqual(heard.map(x=>x.midi),notes,`${rate} Hz / ${offset}ms`);
   assert.equal(align(expected,heard).complete,true);
   const omitted=read({omitted:7});
   assert.deepEqual(omitted.map(x=>x.midi),notes.filter((_,i)=>i!==7));
   assert.equal(align(expected,omitted).complete,false);
   assert.deepEqual(read({noiseOnly:true}),[]);
  }
 });
}
