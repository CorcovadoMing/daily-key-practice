const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.split('  const takePitchStats=')[1].split('  function pitchAudit(')[0];
const calc=vm.runInNewContext(source.trim().replace(/;$/,''));
const analyze=(...args)=>JSON.parse(JSON.stringify(calc(...args)));
const target=[{midi:43,direction:'up'},{midi:45,direction:'up'},{midi:46,direction:'up'},{midi:43,direction:'down'}];
const base=[{id:1,values:[-18,null,22,27]},{id:2,values:[-18,0,21,39]},{id:3,values:[32,null,NaN,null]}];
test('uses per-round observations, not averaged sustained samples or missing as zero',()=>{
 const p=analyze(target,base);
 a.deepEqual(p.notes.map(q=>[q.n,q.medianCents,q.madCents]),[[3,-18,0],[1,0,null],[2,21.5,.5],[2,33,6]]);
 a.equal(p.ranges.find(x=>x.group==='up:2').n,6);
 a.equal(p.ranges.find(x=>x.group==='down:2').n,2);
});
test('paired direction only on same pitch with both values in the same round; unique contact',()=>{
 const p=analyze(target,base);
 a.deepEqual(p.paired,[{midi:43,up:0,down:3,delta:{n:2,medianCents:51,madCents:6,low:0,high:2}}]);
 a.equal(analyze([...target,{midi:43,direction:'down'}],[]).paired.length,0);
});
test('planned crossing grouped only from exact reviewed fingering; skip gaps and cross-direction adjacency',()=>{
 const plan={source:'confirmed/visible plan',slots:target.map((x,i)=>({...x,plan:{reviewed:true,string:i===0?'C':'G',anchor:2}}))};
 const r=analyze(target,base,plan);
 a.deepEqual(r.transitions.map(x=>[x.group,x.n,x.medianCents]),[['up:planned-crossing',1,18],['up:same-position',1,21]]);
 const unknown=analyze(target,base,{...plan,slots:[...plan.slots.slice(0,-1),{midi:44}]});
 a.equal(unknown.transitions[0].group,'up:unknown');
 const mismatch=structuredClone(plan); mismatch.slots[2].direction='down';
 a.equal(analyze(target,base,mismatch).transitions[0].group,'up:unknown');
 const revised=structuredClone(plan); revised.slots[2].plan.anchor=4;
 a.equal(analyze(target,base,revised).transitions[1].group,'up:unknown');
 revised.slots[2].edge={from:1,shift:true,reviewed:true};
 a.equal(analyze(target,base,revised).transitions[1].group,'up:planned-shift');
});
test('empty fields are explicitly absent, and artifacts never infer unknown plans',()=>{
 const r=analyze(target,[{id:1,values:[Infinity,-51,20,null]},{id:1,values:[0,0,0,0]}]);
 a.equal(r.rounds,0);
 a.equal(r.notes[0].n,0);
 a.equal(r.notes[0].medianCents,null);
 a.equal(r.transitions[0].n,0);
 a.equal(r.transitions[0].group,'up:unknown');
});
