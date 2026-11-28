const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

class Node {
  constructor(tag){this.tag=tag;this.attrs={};this.children=[];}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(key,value){this.attrs[key]=String(value);}
  addEventListener(){}
  querySelector(tag){return this.children.find(child=>child.tag===tag);}
}
const context={window:{},document:{createElementNS:(_,tag)=>new Node(tag)}};
const renderer=process.env.DKP_RENDERER||path.join(__dirname,'..','fingerboard.js');
vm.runInNewContext(fs.readFileSync(renderer,'utf8'),context);
const {chartSVG}=context.window.CelloFingerboard;
const key=['C',0,'C D E F G A B'];
const move={direction:'up',previewMap:'{"43":{"s":0,"f":4}}',changed:[43],selectedMidi:43};
const render=({selected=null,original=null,pending={},confirmed={},drafts=[move],arpeggio=false}={})=>{
  const upMap=JSON.stringify(pending);
  return chartSVG('major',key,'up',2,{upMap},{selectedMidi:selected,
    originalMap:original===null?null:JSON.stringify(original),confirmedMap:JSON.stringify(confirmed),
    select(){},chooseString(){}},drafts,false,arpeggio);
};
const note=(svg,midi)=>svg.children.find(n=>n.attrs['data-midi']===String(midi));
const coord=(n)=>[n.attrs.cx,n.attrs.cy];
const origin=(svg)=>svg.children.filter(n=>n.tag==='g'&&n.attrs['aria-hidden']==='true')
  .map(n=>coord(n.querySelector('circle')));
const pink=(svg)=>svg.children.filter(n=>n.tag==='circle'&&n.attrs.stroke==='#ce5078').map(coord);
const count=(svg)=>[Boolean(note(svg,43)),origin(svg).length,pink(svg).length];

test('remote string move retains identical origin and destination after another pitch is selected',()=>{
  for(const arpeggio of [false,true]){
    const idle=render({arpeggio});
    const editing=render({arpeggio,selected:48,original:{}});
    const originalNote=note(render({arpeggio,drafts:[]}),43).querySelector('circle');
    assert.deepEqual(count(idle),[false,1,1]);
    assert.deepEqual(count(editing),[false,1,1]);
    assert.deepEqual(origin(editing),[coord(originalNote)]);
    assert.deepEqual(pink(editing),pink(idle));
    assert.equal(note(editing,48).attrs['aria-pressed'],'true');
  }
});

test('separate pending edits remain solid; remote cancel and confirm remove remote overlays',()=>{
  const local={48:{s:0,f:3}};
  const editing={selected:48,original:{},pending:local};
  const both=render(editing);
  assert.equal(note(both,48).attrs['aria-pressed'],'true');
  assert.equal(note(both,43),undefined);
  const cancel=render({...editing,drafts:[]});
  assert.deepEqual(coord(note(cancel,43).querySelector('circle')),origin(render())[0]);
  assert.deepEqual(pink(cancel),[]);
  const confirmed={43:{s:0,f:4},...local};
  const saved=render({pending:confirmed,confirmed,drafts:[]});
  assert.deepEqual(coord(note(saved,43).querySelector('circle')),pink(render())[0]);
  assert.deepEqual(count(saved),[true,0,0]);
});

test('same pitch keeps its local hit target when selected or previously staged, including a staged reset',()=>{
  assert.deepEqual(count(render({selected:43,original:{}})),[true,1,1]);
  const edited={43:{s:0,f:2}};
  assert.equal(count(render({selected:48,original:{},pending:edited}))[0],true);
  const original={43:{s:1,f:2}};
  assert.equal(count(render({selected:48,original,confirmed:original}))[0],true);
});

test('remote finger-only changes and selection-only previews do not hide a note',()=>{
  const selection={...move,previewMap:'{}',changed:[]};
  const fingerOnly={...move,previewMap:'{"43":{"s":1,"f":3}}'};
  const options={selected:48,original:{}};
  assert.deepEqual(count(render({...options,drafts:[selection]})),[true,0,0]);
  assert.deepEqual(count(render({...options,drafts:[fingerOnly]})),[true,0,1]);
});
