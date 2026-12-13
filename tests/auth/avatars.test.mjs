import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const dataUrl = text => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
const files = (await readdir(new URL('../../public/media/avatars/', import.meta.url))).filter(name => /\.(png|jpe?g|webp|gif|avif)$/.test(name));
const images = Object.fromEntries(files.map(name => ['/public/media/avatars/' + name, '/media/avatars/' + name]));
const source = await readFile(new URL('../../src/auth/avatars.ts', import.meta.url), 'utf8');
// Node has no Vite glob; supply the real folder inventory to the catalog module.
const catalogJs = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText
  .replace(/import\.meta\.glob\([\s\S]*?\);/, JSON.stringify(images) + ';');
const catalogUrl = dataUrl(catalogJs);
const { avatars, randomAvatar } = await import(catalogUrl);

test('curated avatar catalog includes default and every supported folder image', async () => {
  assert.equal(avatars.length, files.length + 1);
  assert.equal(new Set(avatars.map(avatar => avatar.id)).size, avatars.length);
  for (const avatar of avatars) {
    assert.ok(avatar.label);
    const content = await readFile(new URL('../../public' + avatar.src, import.meta.url));
    assert.ok(content.length > 0);
  }
});

test('ough has exactly a one-percent probability and other avatars share the rest', () => {
  const rare = avatars.find(avatar => avatar.id === 'ough.png');
  assert.ok(rare);
  assert.equal(randomAvatar(() => 0), rare);
  assert.equal(randomAvatar(() => 0.009999), rare);
  assert.notEqual(randomAvatar(() => 0.01), rare);
  const regular = avatars.filter(avatar => avatar !== rare);
  for (let index = 0; index < regular.length; index++) {
    assert.equal(randomAvatar(() => 0.01 + 0.99 * (index + 0.5) / regular.length), regular[index]);
  }
  let rareCount = 0;
  for (let index = 0; index < 10000; index++) {
    if (randomAvatar(() => (index + 0.5) / 10000) === rare) rareCount++;
  }
  assert.equal(rareCount, 100);
  assert.equal(randomAvatar(() => 0.999999), regular.at(-1));
});
