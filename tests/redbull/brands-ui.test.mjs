import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import ts from 'typescript';

const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
async function sourceUrl(path, imports = {}) {
  const source = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
  let js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText.replace(/^import ['"].*\.css['"];?\s*$/gm, '');
  for (const [name, url] of Object.entries({ react: import.meta.resolve('react'), 'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'), 'react-router-dom': import.meta.resolve('react-router-dom'), ...imports })) js = js.replaceAll(`from "${name}"`, `from '${url}'`).replaceAll(`from '${name}'`, `from '${url}'`);
  return dataUrl(js);
}
const stateUrl = dataUrl(`
  export const calls = [];
  export const brandReads = [];
  export const brandRows = [];
  export const uploads = { needed:true, reservationError:null, createError:null, uploadError:null, events:[] };

  export const supabase = { from(table) {
    return { select(columns) { brandReads.push({table,columns}); return this; }, order() { return this; }, range(start,end) { this.start=start; this.end=end; return this; }, async abortSignal(signal) { return {data:brandRows.slice(this.start,this.end+1),error:signal.aborted?new Error('aborted'):null}; } };
  }, storage: { from() { return {
    async upload(path,file,options) { uploads.events.push({type:'upload',path,options}); return {error:uploads.uploadError}; },
    async remove(paths) { uploads.events.push({type:'remove',paths}); return {error:null}; }
  }; } }, async rpc(name, args) {
    calls.push({name, args});
    uploads.events.push({type:name});
    if(name==='reserve_energy_drink_upload') return {data:uploads.needed,error:uploads.reservationError};
    if(name==='release_energy_drink_upload') return {data:null,error:null};
    return { data: { drink: {id:args.p_id, name:args.p_name, brand:args.p_brand, flavour:args.p_flavour}, rating: {rating:args.p_rating, opinion:args.p_opinion} }, error: uploads.createError };
  } };
  export function useAuth() { return { user: { id: 'alice' }, username: 'Alice', loading: false }; }
  export function useRedbullAccess() { return { allowed: true }; }
  export default function Placeholder() { return null; }
`);
const { calls, brandReads, brandRows, uploads } = await import(stateUrl);
const authUtilsUrl = await sourceUrl('src/auth/authUtils.ts');
const dataModule = await sourceUrl('src/components/redbull/redbullData.ts');
const serviceUrl = await sourceUrl('src/components/redbull/redbullService.ts', { '../../lib/supabase': stateUrl, './redbullData': dataModule });
const { createRedbullEntry, listDrinkBrands } = await import(serviceUrl);
const formUrl = await sourceUrl('src/components/redbull/AddDrinkForm.tsx', { './redbullService': serviceUrl, './redbullData': dataModule });
const { default: AddDrinkForm } = await import(formUrl);
const imageUrl = await sourceUrl('src/components/redbull/DrinkImage.tsx', { '../../lib/supabase': stateUrl, './redbullData': dataModule });
const cardUrl = await sourceUrl('src/components/redbull/DrinkCard.tsx', { './DrinkImage': imageUrl, './redbullData': dataModule });
const detailUrl = await sourceUrl('src/components/redbull/DrinkDetails.tsx', { './DrinkImage': imageUrl, './redbullData': dataModule });
const { default: DrinkCard } = await import(cardUrl);
const { default: DrinkDetails } = await import(detailUrl);
const { default: Redbull } = await import(await sourceUrl('src/components/redbull/Redbull.tsx', {
  '../../auth/authContext': stateUrl, '../layout/navigation': dataUrl("export const BEFORE_SITE_NAVIGATION = 'before-site-navigation';"),
  '../../lib/supabase': stateUrl, '../../auth/authUtils': authUtilsUrl,
  './useRedbullAccess': stateUrl, './redbullData': dataModule, './AddDrinkForm': formUrl, './DrinkCard': cardUrl, './DrinkDetails': detailUrl,
}));

test('new drink form offers preset brands and a custom option', () => {
  const html = renderToStaticMarkup(React.createElement(AddDrinkForm, { userId: 'alice', onCreated() {}, onClose() {}, onDirty() {} }));
  assert.match(html, /Add an energy drink/);
  assert.match(html, /<label for="new-drink-brand">Brand/);
  assert.match(html, /value="Red Bull" selected=""/);
  assert.match(html, /value="Monster"/);
  assert.match(html, /value="custom">Custom brand…/);
  assert.match(html, /5 new drinks and 10 image upload attempts per 24 hours/);
});

const uploadDraft={name:'Uploaded drink',brand:'Monster',flavour:'Lemon',sourceUrl:'',imageUrl:'',rating:8,opinion:'Good'};
test('image uploads reserve durable capacity first and reuse already stored images', async()=>{
  uploads.events.length=0;calls.length=0;
  const file=new File(['image contents'],'can.png',{type:'image/png'});
  await createRedbullEntry('upload-id','alice',uploadDraft,file,()=>{});
  assert.deepEqual(uploads.events.map(event=>event.type),['reserve_energy_drink_upload','upload','create_redbull_entry']);
  assert.match(calls[0].args.p_path,/^alice\/upload-id\/[a-f0-9]{64}\.png$/);
  assert.deepEqual(uploads.events[1].options,{contentType:'image/png',upsert:false});
  assert.equal(calls[1].args.p_image_path,calls[0].args.p_path);
  uploads.events.length=0;uploads.needed=false;
  try {
    await createRedbullEntry('upload-id','alice',uploadDraft,file,()=>{});
    assert.deepEqual(uploads.events.map(event=>event.type),['reserve_energy_drink_upload','create_redbull_entry']);
  } finally {uploads.needed=true;}
});
test('quota rejection stops uploads and failed creation releases before image cleanup', async()=>{
  uploads.events.length=0;
  const file=new File(['image contents'],'can.png',{type:'image/png'});
  uploads.reservationError={message:'energy_drink_upload_limit'};
  try {
    await assert.rejects(createRedbullEntry('upload-id','alice',uploadDraft,file,()=>{}),{message:'energy_drink_upload_limit'});
    assert.deepEqual(uploads.events.map(event=>event.type),['reserve_energy_drink_upload']);
  } finally {uploads.reservationError=null;}
  uploads.events.length=0;uploads.createError={message:'energy_drink_create_limit'};
  try {
    await assert.rejects(createRedbullEntry('upload-id','alice',uploadDraft,file,()=>{}),{message:'energy_drink_create_limit'});
    assert.deepEqual(uploads.events.map(event=>event.type),['reserve_energy_drink_upload','upload','create_redbull_entry','release_energy_drink_upload','remove']);
  } finally {uploads.createError=null;}
});

test('renamed catalog renders a labeled all-brands filter', () => {
  const html = renderToStaticMarkup(React.createElement(StaticRouter, { location: '/energy-drinks' }, React.createElement(Redbull)));
  assert.match(html, /Energy Drink Rater/);
  assert.match(html, /<h1 class="energy-rater-page-title">Energy Drink Rater<\/h1>/);
  assert.match(html, /class="catalog-toolbar" aria-label="Drink filters"/);
  assert.doesNotMatch(html, /energy-rater-branding|energy-rater-logo|json-header|hero-copy/);
  assert.match(html, /for="filter-drink-brand">Drink brand/);
  assert.match(html, /value="" selected="">All brands/);
  assert.doesNotMatch(html, /value="monster"|value="hell"/);
});

test('creation forwards the normalized custom brand and rejects invalid brands before RPC', async () => {
  calls.length=0;
  const draft = {name:'New drink',brand:'  Local   Energy  ',flavour:'Lemon',sourceUrl:'',imageUrl:'',rating:10,opinion:'Good'};
  const result = await createRedbullEntry('drink-id','alice',draft,null,()=>{});
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'create_redbull_entry');
  assert.equal(calls[0].args.p_brand,'Local Energy');
  assert.equal(result.drink.brand,'Local Energy');
  await assert.rejects(createRedbullEntry('other-id','alice',{...draft,brand:''},null,()=>{}));
  assert.equal(calls.length,1);
});

const sampleDrink = { id:'sample',name:'Monster Mango Loco',brand:'Monster',flavor:'Mango',image_url:'https://example.test/can.png',image_path:null,url:null };
const detailProps = { drink:sampleDrink,average:9,entry:{rating:0,opinion:'My draft'},results:{alice:{username:'Alice',rating:9,opinion:'Full review text'}},saved:true,dirty:true,disabled:false,saving:false,loading:false,error:'',message:'',storageError:false,
  onClose(){},onRating(){},onOpinion(){},onClear(){},onSave(){},onDelete(){},onRetry(){} };
test('compact tiles expose a modal action and summary without inline rating forms', () => {
  const html = renderToStaticMarkup(React.createElement(DrinkCard, { drink:sampleDrink,average:9,onOpen(){} }));
  assert.match(html, /aria-label="Open details for Monster Mango Loco" aria-haspopup="dialog"/);
  assert.match(html, /src="https:\/\/example.test\/can.png"/);
  assert.match(html, /Average 9.0 out of 10/);
  assert.doesNotMatch(html, /View &amp; rate|Your score|Not rated yet|Unsaved changes/);
  assert.match(html, /class="drink-tile-brand" title="Monster">Monster/);
  assert.ok(html.indexOf('drink-tile-flavour') < html.indexOf('drink-tile-brand'));
  assert.doesNotMatch(html, /textarea|existing-results-list|rating-row/);
});
test('details retain full reviews, every score including zero, and the editable draft', () => {
  const html = renderToStaticMarkup(React.createElement(DrinkDetails,detailProps));
  assert.match(html, /<dialog[^>]+aria-labelledby=/);
  assert.match(html, /Full review text/);
  assert.ok(html.indexOf('drink-detail-summary') < html.indexOf('aria-label="Drink reviews"'));
  assert.ok(html.indexOf('aria-label="Drink reviews"') < html.indexOf('aria-label="Your review"'));
  assert.ok(html.indexOf('<ul') < html.indexOf('<textarea'));
  assert.match(html, /<ul tabindex="0" class="existing-results-list"/);
  assert.equal((html.match(/aria-label="Rate Monster Mango Loco \d+ out of 10"/g) ?? []).length,11);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length,1);
  assert.match(html, /<textarea[^>]*>My draft<\/textarea>/);
  assert.match(html, /Save review/);
  assert.match(html, /Delete my rating/);
  assert.match(html, /Unsaved changes stay in your draft/);
});
test('details display rating-load recovery and saving feedback', () => {
  const html = renderToStaticMarkup(React.createElement(DrinkDetails,{...detailProps,disabled:true,saving:true,error:'Unable to load ratings.',message:'Please wait…'}));
  assert.match(html, /Unable to load ratings/);
  assert.match(html, /Try again/);
  assert.match(html, /Saving…/);
  assert.match(html, /Please wait…/);
});

const dialogHookUrl = dataUrl(`
  export const effects = [];
  export const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  let id = 0;
  export function useId() { return 'dialog-test-' + id++; }
  export function useRef() { return { current: dialog }; }
  export function useEffect(callback) { effects.push(callback); }
`);
const { effects: dialogEffects, dialog } = await import(dialogHookUrl);
const { default: ControlledDetails } = await import(await sourceUrl('src/components/redbull/DrinkDetails.tsx', { react:dialogHookUrl, './DrinkImage':imageUrl, './redbullData':dataModule }));
test('detail panel opens natively, handles Escape, and restores page scrolling on cleanup', t => {
  const previous = globalThis.document;
  globalThis.document = { body:{style:{overflow:'scroll'}} };
  t.after(() => { if(previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  let closed = 0, prevented = false;
  const element = ControlledDetails({...detailProps,onClose(){closed++;}});
  const cleanup = dialogEffects.pop()();
  assert.equal(dialog.open,true);
  assert.equal(document.body.style.overflow,'hidden');
  element.props.onCancel({preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(closed,1);
  cleanup();
  assert.equal(dialog.open,false);
  assert.equal(document.body.style.overflow,'scroll');
});

test('public brand discovery paginates and deduplicates custom names', async () => {
  brandRows.push(...Array.from({length:500},()=>({brand:'Monster'})),{brand:'Red Bull'},{brand:'local energy'},{brand:'Local Energy'});
  const brands = await listDrinkBrands(new AbortController().signal);
  assert.deepEqual(brands,['local energy','Monster','Red Bull']);
  assert.equal(brandReads.length,2);
  assert.ok(brandReads.every(read=>read.table==='redbull' && read.columns==='brand'));
});

const catalogReactUrl = dataUrl(`
  export * from '${import.meta.resolve('react')}';
  import * as React from '${import.meta.resolve('react')}';
  export function useState(initial) {
    return React.useState(Array.isArray(initial) && !initial.length ? [${JSON.stringify(sampleDrink)}] : initial);
  }
`);
const { default: FilteredRater } = await import(await sourceUrl('src/components/redbull/Redbull.tsx', {
  react:catalogReactUrl,'../../auth/authContext':stateUrl,'../layout/navigation':dataUrl("export const BEFORE_SITE_NAVIGATION='before-site-navigation';"),
  '../../lib/supabase':stateUrl,'../../auth/authUtils':authUtilsUrl,'./useRedbullAccess':stateUrl,'./redbullData':dataModule,'./AddDrinkForm':formUrl,'./DrinkCard':cardUrl,'./DrinkDetails':detailUrl,
}));
test('brand URL selects the matching catalog option', () => {
  const html=renderToStaticMarkup(React.createElement(StaticRouter,{location:'/energy-drinks?brand=Monster'},React.createElement(FilteredRater)));
  assert.match(html,/value="monster" selected="">Monster/);
});

const guestUrl=dataUrl('export function useAuth(){return {user:null,loading:false};} export function useRedbullAccess(){return {allowed:false};}');
const {default:GuestRater}=await import(await sourceUrl('src/components/redbull/Redbull.tsx',{
  '../../auth/authContext':guestUrl,'../layout/navigation':dataUrl("export const BEFORE_SITE_NAVIGATION='before-site-navigation';"),'../../lib/supabase':stateUrl,'../../auth/authUtils':authUtilsUrl,'./useRedbullAccess':guestUrl,'./redbullData':dataModule,'./AddDrinkForm':formUrl,'./DrinkCard':cardUrl,'./DrinkDetails':detailUrl,
}));
test('guest catalog shows a plain participation message without extra account links',()=>{
  const html=renderToStaticMarkup(React.createElement(StaticRouter,{location:'/energy-drinks?brand=Local+%26+Lime'},React.createElement(GuestRater)));
  assert.match(html,/Find a drink/);
  assert.match(html,/Drink brand/);
  assert.match(html,/Only logged-in users can rate drinks, add opinions or add drinks/);
  assert.doesNotMatch(html,/href="\/(login|signup)/);
  assert.doesNotMatch(html,/redbull-gate-page|redbull-add-toggle|Everyone with a verified account can browse/);
});

test('read-only details keep reviews and retry available without rating or opinion controls', () => {
  const prompt = React.createElement('p', null, 'Only logged-in users can rate drinks or add opinions.');
  const html = renderToStaticMarkup(React.createElement(DrinkDetails, { ...detailProps, reviewAccess:prompt, error:'Unable to load ratings.' }));
  assert.match(html, /Full review text/);
  assert.match(html, /Alice/);
  assert.match(html, /Only logged-in users can rate drinks or add opinions/);
  assert.doesNotMatch(html, /href="\/(login|signup)/);
  assert.match(html, /Try again/);
  assert.doesNotMatch(html, /textarea|class="rating-button(?:[ "])|Save review|Delete my rating|My draft/);
});
