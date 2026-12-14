const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class E{
 constructor(){this.children=[];this.dataset={};this.attr=new Map();this.textContent='';this.classList={toggle(){}};}
 get firstElementChild(){return this.children[0]??null;}
 get nextElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1]??null;}
 append(...items){for(const x of items)this.insertBefore(x,null);}
 remove(){const p=this.parent;if(!p)return;p.children.splice(p.children.indexOf(this),1);this.parent=null;}
 insertBefore(x,next){x.remove();x.parent=this;this.children.splice(next===null?this.children.length:this.children.indexOf(next),0,x);}
 setAttribute(k,v){this.attr.set(k,v);}
 getAttribute(k){return this.attr.get(k);}
 hasAttribute(k){return this.attr.has(k);}
 removeAttribute(k){this.attr.delete(k);}
 addEventListener(k,cb){this[k]=cb;}
}
test('a classroom checkmark reuses both shortcut lists and does not remove the focused button',()=>{
 const html=fs.readFileSync('index.html','utf8'),ls0=new E(),ls1=new E(),rail=new E(),calls=[];
 const nodes={'#floating-practice-nav':rail,'#floating-practice-list':ls0,'#bottom-practice-nav':ls1};
 const cx={q:k=>nodes[k],keyName:(mode,n)=>['C','D','G'][n],document:{createElement:()=>new E()},jumpToPractice:id=>calls.push(id)};
 const f=html.slice(html.indexOf('    function renderPracticeNavigation('),html.indexOf('    function disclosureMotion('));
 vm.runInNewContext(f+';this.update=renderPracticeNavigation;',cx);
 const a0='major-0',a1='major-1',a2='major-2',keys=[a0,a1,a2];
 cx.update(keys,new Set(),a0);
 const kept=[ls0.children[1],ls1.children[1]];
 for(const e of kept)e.remove=()=>a.fail('the focused shortcut must not be removed or reinserted');
 cx.update(keys,new Set([a0]),a1);
 a.equal(ls0.children[1],kept[0]);a.equal(ls1.children[1],kept[1]);
 a.equal(ls0.children[0].getAttribute('aria-label'),'跳轉並展開 C 大調，已完成');
 a.equal(ls0.children[0].firstElementChild.textContent,'✓');
 a.equal(ls1.children[1].getAttribute('aria-current'),'true');
 a.equal(ls1.children[0].hasAttribute('aria-current'),false);
 kept[1].click();a.deepEqual(calls,[a1]);
 cx.update([a1,a2],new Set(),a2);
 a.equal(ls1.children[0],kept[1]);
 a.deepEqual(ls0.children.map(x=>x.dataset.practiceId),[a1,a2]);
});
