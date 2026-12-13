import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import ts from 'typescript';

const dataUrl = text => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
async function sourceUrl(path, imports = {}) {
  const source = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
  let js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText
    .replace(/^import ['"].*\.css['"];?\s*$/gm, '');
  for (const [name, url] of Object.entries({ react: import.meta.resolve('react'), 'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'), 'react-router-dom': import.meta.resolve('react-router-dom'), ...imports })) {
    js = js.replaceAll(`from "${name}"`, `from '${url}'`).replaceAll(`from '${name}'`, `from '${url}'`);
  }
  return dataUrl(js);
}
const fixtureUrl = dataUrl(`
  export const state = { user: null, username: null, loading: false, recovery: false, error: null };
  export const useAuth = () => state;
  export const supabase = {};
  export const randomAvatar = () => ({ src: '/media/mrbrodinha_default.png' });
  export const randomAvatarAnimation = () => 'float';
  export const lisbonDate = () => '2026-12-13';
`);
const utilsUrl = await sourceUrl('src/auth/authUtils.ts');
const controlsUrl = await sourceUrl('src/auth/AccountControls.tsx', { './authContext': fixtureUrl, './authUtils': utilsUrl });
const { default: AccountControls } = await import(controlsUrl);
const imports = { './authContext': fixtureUrl, '../lib/supabase': fixtureUrl, './authUtils': utilsUrl, './AccountControls': controlsUrl, './avatars': fixtureUrl };
const { default: AuthPage } = await import(await sourceUrl('src/auth/AuthPage.tsx', imports));
const { default: AuthReturn } = await import(await sourceUrl('src/auth/AuthReturn.tsx', imports));
const { default: AccountPage } = await import(await sourceUrl('src/auth/AccountPage.tsx', imports));
const { default: StudioCloudPanel } = await import(await sourceUrl('src/components/brodle/creator/StudioCloudPanel.tsx', { '../lib/melodyLibrary': fixtureUrl }));
const render = (component, path) => renderToStaticMarkup(React.createElement(StaticRouter, { location: path }, component));
const accountLinks = html => [...html.matchAll(/href="(\/(?:login|signup)\?[^\"]*)"/g)].map(([, href]) => new URL(href.replaceAll('&amp;', '&'), 'https://site.test'));

test('one header login/signup pair preserves brand selection and known page destinations', () => {
  for (const [path, next] of [
    ['/energy-drinks?brand=Local+%26+Lime', '/energy-drinks?brand=Local+%26+Lime'],
    ['/redbull?brand=Monster', '/energy-drinks?brand=Monster'],
    ['/brodle?date=2026-12-12', '/brodle'],
    ['/brodle/create?new=1', '/brodle/create'],
    ['/brodle/create/classic', '/brodle/create/classic'],
    ['/brodle/melodies', '/brodle/melodies'], ['/brodle/admin', '/brodle/admin'],
  ]) {
    const links = accountLinks(render(React.createElement(AccountControls), path));
    assert.deepEqual(links.map(url => url.pathname), ['/login', '/signup']);
    for (const link of links) assert.equal(link.searchParams.get('next'), next);
  }
});

test('auth page switching stays in the header, preserves safe destinations and avoids self-links', () => {
  for (const mode of ['login', 'signup', 'forgot']) {
    const path = '/' + (mode === 'forgot' ? 'forgot-password' : mode) + '?next=' + encodeURIComponent('/energy-drinks?brand=Monster');
    const body = render(React.createElement(AuthPage, { mode }), path);
    assert.equal(accountLinks(body).length, 0, 'auth cards have no duplicate entry links');
    assert.match(body, /<form /);
    if (mode === 'login') assert.match(body, /type="submit"[^>]*>Log in<\/button>/);
    if (mode === 'signup') assert.match(body, /type="submit"[^>]*>Create account<\/button>/);
    const links = accountLinks(render(React.createElement(AccountControls), path));
    assert.deepEqual(links.map(url => url.pathname), mode === 'login' ? ['/signup'] : mode === 'signup' ? ['/login'] : ['/login', '/signup']);
    for (const link of links) assert.equal(link.searchParams.get('next'), '/energy-drinks?brand=Monster');
  }
  const unsafe = accountLinks(render(React.createElement(AccountControls), '/login?next=https%3A%2F%2Fevil.test'));
  assert.equal(unsafe[0].searchParams.get('next'), '/account');
});

test('guest profile and classic melody restrictions use plain messages', () => {
  const profile = render(React.createElement(AccountPage), '/account');
  assert.match(profile, /Only logged-in users can view their profile/);
  assert.equal(accountLinks(profile).length, 0);
  const classic = render(React.createElement(StudioCloudPanel, { cloud: { user: null, record: null }, valid: false }), '/brodle/create/classic');
  assert.match(classic, /Only logged-in users can save and submit melodies/);
  assert.match(classic, /Your browser draft is kept/);
  assert.equal(accountLinks(classic).length, 0);
});

test('invalid email links use plain login guidance while reset recovery stays available', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { search: '', hash: '' } } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'window', previous) : delete globalThis.window);
  for (const reset of [false, true]) {
    const html = render(React.createElement(AuthReturn, { reset }), reset ? '/auth/reset-password' : '/auth/callback');
    assert.equal(accountLinks(html).length, 0);
    assert.doesNotMatch(html, /href="\/login"/);
    if (reset) assert.match(html, /href="\/forgot-password"/);
    else assert.match(html, /Log in to request another confirmation email/);
  }
});
