import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
async function sourceUrl(path, imports = {}) {
  const source = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
  let js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText.replace(/^import ['"].*\.css['"];?\s*$/gm, '');
  for (const [name, url] of Object.entries({ 'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'), ...imports })) js = js.replaceAll(`from "${name}"`, `from '${url}'`).replaceAll(`from '${name}'`, `from '${url}'`);
  return dataUrl(js);
}
const fixtureUrl = dataUrl(`
  export const store = { slots:[], cursor:0, effects:[], cleanups:[], events:[], draftWrites:0, catalogError:false, reviewsError:false,
    auth:{user:null,username:null,loading:false}, access:{allowed:false,checking:false,error:'',check(){}}, params:new URLSearchParams() };
  const changed = (a,b) => !a || a.length!==b.length || a.some((value,index)=>value!==b[index]);
  export function useState(initial) {
    const index=store.cursor++;
    if(!(index in store.slots))store.slots[index]=typeof initial==='function'?initial():initial;
    return [store.slots[index],value=>{store.slots[index]=typeof value==='function'?value(store.slots[index]):value;}];
  }
  export function useRef(initial) { return useState(()=>({current:initial}))[0]; }
  export function useCallback(callback,deps) {
    const index=store.cursor++, previous=store.slots[index];
    if(!previous||changed(previous.deps,deps))store.slots[index]={deps,callback};
    return store.slots[index].callback;
  }
  export function useEffect(callback,deps) {
    const index=store.cursor++, previous=store.slots[index];
    if(!previous||changed(previous.deps,deps)) {
      store.slots[index]={deps};
      store.effects.push(()=>{previous?.cleanup?.();const cleanup=callback();store.slots[index].cleanup=cleanup;if(cleanup)store.cleanups.push(cleanup);});
    }
  }
  export function useAuth(){return store.auth;}
  export function useRedbullAccess(){return store.access;}
  export const Link='a';
  export function useLocation(){return {pathname:'/energy-drinks',search:store.params.size?'?'+store.params.toString():''};}
  export function useSearchParams(){return [store.params,update=>{store.params=update(store.params);}];}
  export const supabase={from(table){
    const query={operation:'read',payload:null,start:0,end:499,
      select(){return this;},order(){return this;},range(start,end){this.start=start;this.end=end;return this;},abortSignal(){return this;},eq(){return this;},
      upsert(payload){this.operation='upsert';this.payload=payload;return this;},delete(){this.operation='delete';return this;},
      then(resolve,reject){
        store.events.push({table,operation:this.operation,payload:this.payload});
        const rows=this.operation!=='read'?[{redbull_id:'drink-1'}]:table==='redbull'
          ?[{id:'drink-1',name:'Mango drink',brand:'Monster',flavour:'Mango',source_url:null,image_url:null,image_path:null}]
          :[{user_id:'alice',redbull_id:'drink-1',rating:9,opinion:'Tasty mango',users:{username:'Alice'}}];
        const fail=this.operation==='read'&&(table==='redbull'?store.catalogError:store.reviewsError);
        return Promise.resolve({data:fail?null:rows.slice(this.start,this.end+1),error:fail?{code:'42501',message:'permission denied for table '+table}:null}).then(resolve,reject);
      }
    };return query;
  }};
`);
const { store } = await import(fixtureUrl);
const dataModule = await sourceUrl('src/components/redbull/redbullData.ts');
const authModule = await sourceUrl('src/auth/authUtils.ts');
const { default: Redbull } = await import(await sourceUrl('src/components/redbull/Redbull.tsx', {
  react:fixtureUrl, 'react-router-dom':fixtureUrl, '../../auth/authContext':fixtureUrl,
  '../../lib/supabase':fixtureUrl, '../../auth/authUtils':authModule, './useRedbullAccess':fixtureUrl,
  '../layout/navigation':dataUrl("export const BEFORE_SITE_NAVIGATION='before-site-navigation';"),
  './redbullData':dataModule, './DrinkCard':dataUrl("export default 'drink-card';"),
  './DrinkDetails':dataUrl("export default 'drink-details';"), './AddDrinkForm':dataUrl("export default 'add-drink-form';"),
}));
function find(node, predicate) {
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  return [node.props?.children].flat(Infinity).map(child => find(child, predicate)).find(Boolean);
}
function setup(t, user, allowed) {
  const originals = Object.fromEntries(['window','localStorage'].map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){},removeEventListener(){},confirm(){return true;}}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(){return null;},setItem(){store.draftWrites++;}}});
  Object.assign(store,{slots:[],cursor:0,effects:[],cleanups:[],events:[],draftWrites:0,catalogError:false,reviewsError:false,
    auth:{user,username:user?'Alice':null,loading:false},access:{allowed,checking:false,error:'',check(){}},params:new URLSearchParams('brand=Monster')});
  t.after(()=>{
    store.cleanups.forEach(cleanup=>cleanup());
    for(const [key,value] of Object.entries(originals)) {if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}
  });
  const draw=()=>{
    store.cursor=0;
    const access=Redbull();
    const catalog=access.type(access.props);
    return catalog.type(catalog.props);
  };
  const flush=async()=>{store.effects.splice(0).forEach(effect=>effect());await new Promise(setImmediate);};
  return {draw,flush};
}

for (const [label,user,allowed] of [['guest',null,false],['unconfirmed',{id:'alice'},false],['blocked',{id:'alice'},false],['pending',{id:'alice'},null]]) {
  test(`${label} visitors browse loaded drinks and reviews without write access`, async t=>{
    const {draw,flush}=setup(t,user,allowed);
    draw();await flush();
    let tree=draw();
    const card=find(tree,node=>node.type==='drink-card');
    assert.equal(card.props.drink.name,'Mango drink');
    assert.equal(card.props.average,9);
    assert.ok(store.events.some(event=>event.table==='redbull'&&event.operation==='read'));
    assert.ok(store.events.some(event=>event.table==='redbull_rating'&&event.operation==='read'));
    if(!user)assert.equal(find(tree,node=>node.props?.className==='save-button redbull-add-toggle'),undefined);
    else assert.equal(find(tree,node=>node.props?.className==='save-button redbull-add-toggle').props.disabled,true);
    card.props.onOpen();tree=draw();
    let details=find(tree,node=>node.type==='drink-details');
    assert.ok(details.props.reviewAccess);
    assert.equal(details.props.results.alice.opinion,'Tasty mango');
    details.props.onRating(0);details.props.onOpinion('forbidden');details.props.onSave();details.props.onDelete();
    await new Promise(setImmediate);
    details=find(draw(),node=>node.type==='drink-details');
    assert.equal(details.props.entry.rating,user?9:'');
    assert.equal(details.props.dirty,false);
    assert.equal(store.events.filter(event=>event.operation!=='read').length,0);
    assert.equal(find(draw(),node=>node.type==='add-drink-form'),undefined);
    if(!user)assert.equal(store.draftWrites,0,'guests never persist a private rating draft');
  });
}

test('eligible accounts can save their own review and lose editing controls when access is revoked',async t=>{
  const {draw,flush}=setup(t,{id:'alice'},true);
  draw();await flush();
  let tree=draw();
  find(tree,node=>node.type==='drink-card').props.onOpen();
  let details=find(draw(),node=>node.type==='drink-details');
  assert.equal(details.props.reviewAccess,undefined);
  details.props.onRating(0);
  details=find(draw(),node=>node.type==='drink-details');
  assert.equal(details.props.entry.rating,0);
  details.props.onSave();await new Promise(setImmediate);
  assert.deepEqual(store.events.find(event=>event.operation==='upsert').payload,{user_id:'alice',redbull_id:'drink-1',rating:0,opinion:'Tasty mango'});
  tree=draw();find(tree,node=>node.props?.className==='save-button redbull-add-toggle').props.onClick();
  assert.ok(find(draw(),node=>node.type==='add-drink-form'));
  store.access.allowed=false;
  tree=draw();
  assert.equal(find(tree,node=>node.type==='add-drink-form'),undefined);
  assert.ok(find(tree,node=>node.type==='drink-details').props.reviewAccess);
  assert.ok(find(tree,node=>node.type==='drink-card'),'revoking writes must leave the catalog visible');
});

test('denied guest reviews do not hide drinks or pretend that no reviews exist, and retry recovers',async t=>{
  const {draw,flush}=setup(t,null,false);
  store.reviewsError=true;
  draw();await flush();
  let tree=draw();
  const card=find(tree,node=>node.type==='drink-card');
  assert.ok(card);
  assert.equal(card.props.ratingState,'unavailable');
  const retry=find(tree,node=>node.props?.children==='Retry reviews');
  assert.ok(retry);
  store.reviewsError=false;
  retry.props.onClick();await new Promise(setImmediate);
  tree=draw();
  assert.equal(find(tree,node=>node.type==='drink-card').props.average,9);
  assert.equal(find(tree,node=>node.type==='drink-card').props.ratingState,undefined);
});

test('guest catalog errors have a working retry and empty searches can clear both filters',async t=>{
  const {draw,flush}=setup(t,null,false);
  store.catalogError=true;
  draw();await flush();
  let tree=draw();
  assert.equal(find(tree,node=>node.type==='drink-card'),undefined);
  const retry=find(tree,node=>node.props?.children==='Try again');
  assert.ok(retry);
  store.catalogError=false;
  retry.props.onClick();await new Promise(setImmediate);
  tree=draw();
  assert.ok(find(tree,node=>node.type==='drink-card'));
  find(tree,node=>node.props?.id==='search-drinks').props.onChange({target:{value:'no matching drink'}});
  tree=draw();
  assert.equal(find(tree,node=>node.type==='drink-card'),undefined);
  find(tree,node=>node.props?.children==='Clear filters').props.onClick();
  tree=draw();
  assert.ok(find(tree,node=>node.type==='drink-card'));
  assert.equal(store.params.has('brand'),false);
});
