import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React from 'react';
import { Route } from 'react-router-dom';
import ts from 'typescript';

const dataUrl=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const stateUrl=dataUrl('export const location={search:"",hash:""};export function useLocation(){return location;}export function AuthProvider({children}){return children;}export default function Placeholder(){return null;}');
const {location}=await import(stateUrl);
const routerUrl=dataUrl(`export * from '${import.meta.resolve('react-router-dom')}';export {useLocation} from '${stateUrl}';`);
const source=await readFile(new URL('../../src/App.tsx',import.meta.url),'utf8');
let js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/^import ['"].*\.css['"];?\s*$/gm,'');
for(const [name,url] of Object.entries({react:import.meta.resolve('react'),'react/jsx-runtime':import.meta.resolve('react/jsx-runtime'),'react-router-dom':routerUrl,'./components/home/Home':stateUrl,'./auth/AuthProvider':stateUrl,'./components/layout/SiteLayout':stateUrl,'./components/testing/TestingAccess':stateUrl}))js=js.replaceAll(`from "${name}"`,`from '${url}'`).replaceAll(`from '${name}'`,`from '${url}'`);
const {default:App}=await import(dataUrl(js));
function findRoute(node,path) {
  if(!React.isValidElement(node))return null;
  if(node.type===Route && node.props.path===path)return node;
  for(const child of React.Children.toArray(node.props.children)){const found=findRoute(child,path);if(found)return found;}
  return null;
}
test('legacy MVG page returns to member websites on the home graph',()=>{
  const redirect=findRoute(App(),'/mvg').props.element;
  assert.equal(redirect.props.to,'/?section=mvg');
  assert.equal(redirect.props.replace,true);
});
test('energy-drinks is the canonical route and legacy requests preserve brand and fragment',()=>{
  const tree=App();
  assert.ok(findRoute(tree,'/energy-drinks'));
  const legacy=findRoute(tree,'/redbull/*');
  assert.ok(legacy);
  for(const query of ['', '?brand=Monster','?brand=Local+%26+Lime']) {
    location.search=query;location.hash='#reviews';
    const redirect=legacy.props.element.type();
    assert.deepEqual(redirect.props.to,{pathname:'/energy-drinks',search:query,hash:'#reviews'});
    assert.equal(redirect.props.replace,true);
  }
});
