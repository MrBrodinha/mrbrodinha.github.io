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
  // Effects do not run in static rendering; avoid React's layout-effect SSR warning.
  let js = ts.transpileModule(source.replaceAll('useLayoutEffect', 'useEffect'), { compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText.replace(/^import ['"].*\.css['"];?\s*$/gm, '');
  for (const [name, url] of Object.entries({ react: import.meta.resolve('react'), 'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'), 'react-router-dom': import.meta.resolve('react-router-dom'), ...imports })) {
    js = js.replaceAll(`from "${name}"`, `from '${url}'`).replaceAll(`from '${name}'`, `from '${url}'`);
    js = js.replaceAll(`import("${name}")`, `import('${url}')`).replaceAll(`import('${name}')`, `import('${url}')`);
  }
  return dataUrl(js);
}
const membersUrl = await sourceUrl('src/components/mvg/mvgMembers.ts');
const { mvgMembers } = await import(membersUrl);
const graphUrl = await sourceUrl('src/components/home/homeGraph.ts', { '../mvg/mvgMembers': membersUrl });
const { sections, children, guestProfilePages, camera, homePoint, childPosition, childRoute, withEnergyBrands, brandGraphHeight, createGraphLayout, nodeVibe, overviewPosition, shuffleChildren, parentPosition, createOverviewPositions, segmentsCross } = await import(graphUrl);
const namesUrl = await sourceUrl('src/components/home/homeNames.ts');
const { homeNames, chooseHomeName } = await import(namesUrl);
const motionUrl = await sourceUrl('src/components/home/useGraphMotion.ts', { './homeGraph': graphUrl });
const highlightUrl = await sourceUrl('src/components/home/useGraphHighlight.ts');
const brandHookUrl = dataUrl('export const state = { brands: [] }; export function useEnergyBrands() { return state.brands; }');
const { state: brandState } = await import(brandHookUrl);
const authHookUrl = dataUrl('export const state = { user: { id: "person-1", email: "private@example.com" }, username: "Test Person", loading: false, signOut: async () => null }; export function useAuth() { return state; }');
const { state: authState } = await import(authHookUrl);
const avatarUrl = dataUrl('export function randomAvatar() { return { src: "/media/mrbrodinha_default.png", label: "Default" }; } export function randomAvatarAnimation() { return "wobble"; }');
const accountImports = { '../../auth/authContext': authHookUrl, '../../auth/avatars': avatarUrl };
const homeUrl = await sourceUrl('src/components/home/Home.tsx', { ...accountImports, './homeGraph': graphUrl, './homeNames': namesUrl, './useGraphMotion': motionUrl, './useGraphHighlight': highlightUrl, './useEnergyBrands': brandHookUrl });
const { default: Home } = await import(homeUrl);
function render(location = '/') {
  return renderToStaticMarkup(React.createElement(StaticRouter, { location }, React.createElement(Home)));
}

function visitLayout(sample) {
  let state = Math.imul(sample, 0x9e3779b9);
  return createGraphLayout(() => {
    state = Math.imul(state, 1664525) + 1013904223;
    return (state >>> 0) / 4294967296;
  });
}
const visitSections = [sections, ...Array.from({ length: 64 }, (_, index) => visitLayout(index + 1))].flat();

test('all main nodes including Profile change areas across visits', () => {
  for (const original of sections) {
    const areas = new Set();
    for (let visit = 1; visit <= 64; visit++) {
      const layout = visitLayout(visit);
      assert.deepEqual(layout, visitLayout(visit));
      const node = layout.find(item => item.id === original.id);
      assert.equal(node.to, original.to);
      assert.equal(node.direct, original.direct);
      areas.add(node.y > 85 ? 'bottom' : `${node.x < 50 ? 'left' : 'right'}-${node.y < 50 ? 'above' : 'below'}`);
    }
    assert.equal(areas.size, 5, `${original.id} must be able to occupy every area`);
  }
});

test('overview placement reduces connector crossings across visits and brand counts', t => {
  const crossings = edges => edges.reduce((total, [a, b], index) => total + edges.slice(index + 1).filter(([c, d]) => segmentsCross(a, b, c, d)).length, 0);
  let before = 0, after = 0;
  for (let visit = 1; visit <= 16; visit++) for (const mobile of [false, true]) for (const count of [0, 7, 20]) {
    const layout = visitLayout(visit), seed = visit / 17;
    const branches = count ? withEnergyBrands(Array.from({ length: count }, (_, i) => 'Brand ' + i)) : children;
    const points = createOverviewPositions(layout, branches, mobile, seed);
    const original = layout.map(section => [homePoint, section]), optimized = [...original];
    for (const section of layout) for (const [index, page] of (branches[section.id] ?? []).entries()) {
      original.push([section, overviewPosition(section, index, mobile, branches[section.id].length, seed, layout)]);
      optimized.push([section, points[page.id]]);
      assert.ok(points[page.id].x >= 3 && points[page.id].x <= 97 && points[page.id].y >= 3 && points[page.id].y <= 97);
    }
    before += crossings(original); after += crossings(optimized);
  }
  t.diagnostic(`Crossings across sampled layouts: ${before} before, ${after} after`);
  assert.ok(after < before / 2);
});

test('Brodle and profile orders stay fixed while other branches vary and preserve their destinations', () => {
  const branches = withEnergyBrands(['Red Bull', 'Monster', 'Local Energy']);
  const original = structuredClone(branches);
  const orders = Object.fromEntries(Object.keys(branches).map(id => [id, new Set()]));
  for (let visit = 0; visit < 16; visit++) {
    const seed = visit / 16;
    const shuffled = shuffleChildren(branches, seed);
    assert.deepEqual(shuffled, shuffleChildren(branches, seed));
    for (const [id, pages] of Object.entries(branches)) {
      assert.deepEqual(new Set(shuffled[id]), new Set(pages));
      orders[id].add(shuffled[id].map(page => page.id).join(','));
    }
    const beforeBrands = shuffleChildren(children, seed);
    assert.deepEqual(shuffled.mvg, beforeBrands.mvg);
    assert.deepEqual(shuffled.brodle, beforeBrands.brodle);
  }
  for (const [id, variants] of Object.entries(orders)) assert.ok(id === 'brodle' || id === 'profile' ? variants.size === 1 : variants.size > 1);
  assert.deepEqual(branches, original);
});

test('overview presents five explorable sections including the named person and decorative grandchildren', () => {
  const html = render();
  for (const label of ['MVG', 'Energy Drink Rater', 'Brodle', 'Crazy Wildlife']) assert.ok(html.includes(`aria-label="Explore ${label}"`));
  assert.equal((html.match(/class="home-subpage-dot" aria-hidden="true"/g) ?? []).length, 12);
  assert.match(html, /data-node="profile" data-parent="home"/);
  assert.match(html, /data-edge="profile"/);
  assert.match(html, /aria-label="Explore Test Person" aria-expanded="false"/);
  assert.match(html, /class="profile-avatar home-profile-mascot"/);
  assert.match(html, /home-profile-name">Test Person<\/span>/);
  assert.doesNotMatch(html, /href="\/account"|private@example.com|Check Profile|Change password|Log out|home-person-icon/);
  assert.doesNotMatch(html, /Create a melody|My melodies|Goblin Moeda/);
});

test('MVG focus links its node to GitHub and preserves member websites', () => {
  const html = render('/?section=mvg');
  assert.match(html, /href="https:\/\/github.com\/mvg-lol" target="_blank" rel="noopener noreferrer" aria-label="MVG on GitHub"/);
  assert.doesNotMatch(html, /href="\/mvg"/);
  assert.doesNotMatch(html, /Open MVG/);
  assert.match(html, /data-node="home"/);
  assert.match(html, /data-edge="mvg"/);
  assert.match(html, /aria-label="Return to /);
  assert.match(html, /title="Return to overview"><\/button>/);
  assert.doesNotMatch(html, />Zoom out<|Choose a section to explore|All sections/);
  assert.equal((html.match(/class="home-subpage is-revealed"/g) ?? []).length, 5);
  for (const member of mvgMembers.filter(member => !member.internal)) assert.ok(html.includes(`href="${member.href}" target="_blank" rel="noopener noreferrer"`));
  assert.doesNotMatch(html, /mvg-github/);
  assert.doesNotMatch(html, /My melodies|Create a melody/);
  assert.match(html, /tabindex="-1"[^>]*aria-label="Explore Test Person"/);
});

test('Brodle focus shows the four actions in the requested order with their destinations', () => {
  const html = render('/?section=brodle');
  const actions = [
    ['Play Brodle', '/brodle'], ['How to play Brodle', '/brodle?tour=1'],
    ['Create Melodies', '/brodle/create?new=1'], ['My Melodies', '/brodle/melodies'],
  ];
  const links = [...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => [tag.match(/title="([^"]+)"/)?.[1], tag.match(/href="([^"]+)"/)?.[1]])
    .filter(([label]) => label);
  assert.deepEqual(links, actions);
  assert.equal((html.match(/class="home-subpage is-revealed"/g) ?? []).length, 4);
  assert.doesNotMatch(html, /target="_blank"/);
  for (const section of visitSections.filter(item => item.id === 'brodle')) for (const mobile of [false, true]) {
    const points = actions.map((_, index) => childPosition(section, index, mobile, actions.length));
    assert.deepEqual(points, [...points].sort((a, b) => a.y - b.y || a.x - b.x));
  }
});

test('profile focus keeps the mascot beside the name and orders Profile, Change password, Log out', () => {
  const html = render('/?section=profile');
  assert.match(html, /<a[^>]*aria-label="Open profile: Test Person"[^>]*href="\/account"/);
  assert.match(html, /href="\/account"/);
  assert.match(html, /href="\/forgot-password"/);
  assert.doesNotMatch(html, /Check Profile/);
  const actions = [...html.matchAll(/data-node="(check-profile|change-password|logout)"/g)].map(([, id]) => id);
  assert.deepEqual(actions, ['check-profile', 'change-password', 'logout']);
  assert.match(html, /title="Profile"[^>]*><span class="home-graph-dot" aria-hidden="true"><\/span><span>Profile<\/span>/);
  assert.match(html, /<button type="button" class="home-logout-button">Log out<\/button>/);
  assert.equal((html.match(/class="home-subpage is-revealed"/g) ?? []).length, 3);
  for (const section of visitSections.filter(item => item.id === 'profile')) for (const mobile of [false, true]) {
    const points = actions.map((_, index) => childPosition(section, index, mobile, actions.length));
    assert.deepEqual(points, [...points].sort((a, b) => a.y - b.y || a.x - b.x));
    for (const axis of ['x', 'y']) {
      assert.ok(Math.abs(points[1][axis] - (points[0][axis] + points[2][axis]) / 2) < 1e-8,
        `Change password must sit halfway between Profile and Log out (${mobile ? 'phone' : 'desktop'}, ${axis})`);
    }
  }
  const profileLink = html.split('data-node="profile"')[1].split('</a>')[0];
  assert.match(profileLink, /class="profile-avatar home-profile-mascot" data-animation="wobble"/);
  assert.match(profileLink, /alt="Your random mascot"/);
  assert.match(profileLink, /home-profile-name">Test Person<\/span>/);
  assert.doesNotMatch(profileLink, /home-person-icon|aria-expanded/);
  assert.doesNotMatch(html, /data-node="profile-mascot"|data-edge="profile-mascot"/);
  assert.match(html, /src="\/media\/mrbrodinha_default.png" alt="Your random mascot"/);
  assert.doesNotMatch(html, /private@example.com/);
  assert.equal(render('/?section=profile'), html, 'rerendering must preserve the mascot and its animation');
});

test('profile guests, session restoration and missing usernames have safe labels and actions', t => {
  const original = { ...authState };
  t.after(() => Object.assign(authState, original));
  authState.user = null;
  authState.username = null;
  const guest = render('/?section=profile');
  assert.match(guest, /aria-label="Return to overview" aria-expanded="true"/);
  assert.match(guest, /href="\/login\?next=%2F"/);
  assert.match(guest, /href="\/signup\?next=%2F"/);
  assert.match(guest, /home-profile-name">Account<\/span>/);
  assert.equal((guest.match(/href="\/login\?/g) ?? []).length, 1);
  assert.equal((guest.match(/href="\/signup\?/g) ?? []).length, 1);
  assert.match(guest, /alt="Your random mascot"/);
  assert.doesNotMatch(guest, /home-logout-button|Log out|Change password|Test Person|private@example.com|href="\/account"/);
  assert.equal((guest.match(/class="home-subpage is-revealed"/g) ?? []).length, 2);
  assert.deepEqual([...guest.matchAll(/data-node="(login|signup)"/g)].map(([, id]) => id), ['login', 'signup']);
  const overview = render();
  assert.match(overview, /aria-label="Explore Log in"/);
  assert.doesNotMatch(overview, /href="\/(login|signup)/);
  authState.user = original.user;
  const signedIn = render('/?section=profile');
  assert.match(signedIn, /href="\/account"/);
  assert.doesNotMatch(signedIn, /href="\/(login|signup)/);
  assert.match(render(), /aria-label="Explore Your account"/);
  authState.username = '<Person & Friends>';
  const named = render();
  assert.match(named, /title="&lt;Person &amp; Friends&gt;"/);
  assert.match(named, /home-profile-name">&lt;Person &amp; Friends&gt;<\/span>/);
  authState.loading = true;
  const restoring = render('/?section=profile');
  assert.match(restoring, /aria-label="Open profile: Profile"/);
  assert.match(restoring, /home-logout-button" disabled=""/);
});

test('leaf sections remain reachable and unknown focus IDs fall back to overview', () => {
  for (const [id, path] of [['redbull', '/energy-drinks'], ['wildlife', '/crazy-wildlife']]) {
    const html = render('/?section=' + id);
    assert.ok(html.includes(`href="${path}"`));
    assert.doesNotMatch(html, /class="home-subpage is-revealed"/);
  }
  const invalid = render('/?section=unknown');
  assert.match(invalid, /aria-label="Explore MVG"/);
  assert.doesNotMatch(invalid, /home-section-link/);
});

// Conservative screen rectangles use CSS's maximum label widths and multiline heights.
// This verifies the layout model; it does not replace browser/font geometry checks.
function project(point, view, width, height) {
  return { x: (point.x * view.zoom + view.x) * width / 100, y: (point.y * view.zoom + view.y) * height / 100 };
}
function box(id, center, width, height) {
  return { id, left: center.x - width / 2, right: center.x + width / 2, top: center.y - height / 2, bottom: center.y + height / 2 };
}
function overlaps(a, b) { return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }

test('sampled asymmetric layouts keep differently sized, tilted nodes and dots apart', () => {
  for (let sample = 1; sample <= 32; sample++) {
    let seed = Math.imul(sample, 0x9e3779b9);
    const random = () => { seed = Math.imul(seed,1664525)+1013904223;return (seed>>>0)/4294967296; };
    const layout = createGraphLayout(random), vibeSeed = random();
    for (const width of [320,390,600,601,1024,1440]) {
      const mobile = width<=600, height = mobile?640:560, view = camera();
      const rects = [box('home',project(homePoint,view,width,height),Math.min(260,width*.52),mobile?140:120),
        ...layout.map(section => {
          const vibe = nodeVibe(section.id,vibeSeed);
          const w = Math.min(vibe.width,width*.4), h = Math.max(vibe.height,section.id==='redbull'&&mobile?88:52);
          const angle = Math.abs(vibe.tilt)*Math.PI/180;
          // Rotated bounds plus room for the connected three-pixel drift.
          return box(section.id,project(section,view,width,height),w*Math.cos(angle)+h*Math.sin(angle)+6,h*Math.cos(angle)+w*Math.sin(angle)+6);
        })];
      for (const rect of rects) {
        assert.ok(rect.left>=0 && rect.right<=width && rect.top>=0 && rect.bottom<=height,`${sample}/${width}/${rect.id} must fit`);
        for (const other of rects.filter(other=>other!==rect)) assert.equal(overlaps(rect,other),false,`${sample}/${width}: ${rect.id} overlaps ${other.id}`);
      }
      for (const section of layout) {
        for (const [index,page] of (children[section.id]??[]).entries()) {
          const dot = box(page.id,project(overviewPosition(section,index,mobile,6,vibeSeed,layout),view,width,height),16,16);
          for (const rect of rects) assert.equal(overlaps(dot,rect),false,`${sample}/${width}: ${page.id} overlaps ${rect.id}`);
        }
        if(!section.direct) {
          const focusedView = camera(section), center = project(section,focusedView,width,height);
          assert.ok(Math.abs(center.x-width/2)<1e-8 && Math.abs(center.y-height/2)<1e-8);
          const parent = box('parent',project(parentPosition(),focusedView,width,height),48,48);
          assert.ok(parent.left>=0 && parent.right<=width && parent.top>=0 && parent.bottom<=height,'random placement must retain the return node');
        }
      }
    }
  }
});


test('scattered overview dots vary by visit and stay clear of surfaces on narrow screens', () => {
  for (let sample = 1; sample <= 32; sample++) {
    const seed = sample / 33, layout = createGraphLayout(() => seed);
    for (const width of [320, 390, 600, 601, 1024, 1440]) {
      const mobile = width <= 600, height = mobile ? 640 : 560, view = camera();
      const rects = [box('home', project(homePoint, view, width, height), Math.min(260, width * .52), mobile ? 140 : 120),
        ...layout.map(section => {
          const vibe = nodeVibe(section.id, seed), angle = Math.abs(vibe.tilt) * Math.PI / 180;
          const w = Math.min(vibe.width, width * .4), h = Math.max(vibe.height, section.id === 'redbull' && mobile ? 88 : 52);
          return box(section.id, project(section, view, width, height), w * Math.cos(angle) + h * Math.sin(angle) + 6, h * Math.cos(angle) + w * Math.sin(angle) + 6);
        })];
      for (const section of layout) for (const [index] of (children[section.id] ?? []).entries()) {
        const point = overviewPosition(section, index, mobile, 6, seed, layout);
        assert.deepEqual(point, overviewPosition(section, index, mobile, 6, seed, layout));
        const dot = box('dot', project(point, view, width, height), 20, 20);
        assert.ok(dot.left >= 0 && dot.right <= width && dot.top >= 0 && dot.bottom <= height);
        for (const rect of rects) assert.equal(overlaps(dot, rect), false, `${sample}/${width}/${section.id}/${index} overlaps ${rect.id}`);
      }
    }
  }
  const section = sections[0];
  assert.notDeepEqual(overviewPosition(section, 0, false, 6, .2), overviewPosition(section, 0, false, 6, .8));
  assert.notDeepEqual(overviewPosition(section, 0), childPosition(section, 0));
});

test('focused branches keep parent, section and leaf labels apart at phone/tablet/desktop widths', () => {
  for (const viewport of [320, 390, 600, 601, 768, 1024, 1440]) {
    const width = viewport;
    const mobile = viewport <= 600;
    const height = mobile ? 640 : 560;
    for (const section of visitSections.filter(section => !section.direct)) {
      const view = camera(section);
      const groups = [children[section.id] ?? [], ...(section.id === 'profile' ? [guestProfilePages] : [])];
      for (const leaves of groups) {
        const rects = [
          box('home', project(parentPosition(), view, width, height), 48, 48),
          box(section.id, project(section, view, width, height), Math.min(160, width * .4), 72),
          ...leaves.map((page, index) => box(page.id, project(childPosition(section, index, mobile, leaves.length), view, width, height), Math.min(mobile ? 160 : 180, width * (mobile ? .36 : .22)), 84)),
        ];
        for (const rect of rects) {
          assert.ok(rect.left >= 0 && rect.right <= width && rect.top >= 0 && rect.bottom <= height, `${viewport}/${section.id}/${rect.id} must fit the viewport`);
          for (const other of rects.filter(other => other !== rect)) assert.equal(overlaps(rect, other), false, `${viewport}/${section.id}: ${rect.id} overlaps ${other.id}`);
        }
        for (const [index] of leaves.entries()) {
          const route = childRoute(section, index, mobile, leaves.length);
          assert.deepEqual(route[0], section);
          assert.deepEqual(route.at(-1), childPosition(section, index, mobile, leaves.length));
        }
      }
    }
  }
});

function crosses(start, end, rect) {
  let low = 0, high = 1;
  for (const [axis, min, max] of [['x', rect.left + 1, rect.right - 1], ['y', rect.top + 1, rect.bottom - 1]]) {
    const delta = end[axis] - start[axis];
    if (!delta) { if (start[axis] < min || start[axis] > max) return false; continue; }
    const first = (min - start[axis]) / delta, last = (max - start[axis]) / delta;
    low = Math.max(low, Math.min(first, last)); high = Math.min(high, Math.max(first, last));
    if (low > high) return false;
  }
  return true;
}

test('expanded connectors avoid unrelated labels, including the ancestor connection', () => {
  for (const viewport of [320, 390, 600, 601, 768, 1024, 1440]) {
    const width = viewport, mobile = viewport <= 600, height = mobile ? 640 : 560;
    for (const section of visitSections.filter(section => !section.direct)) {
      const view = camera(section);
      const groups = [children[section.id] ?? [], ...(section.id === 'profile' ? [guestProfilePages] : [])];
      for (const leaves of groups) {
        const rects = [box('home', project(parentPosition(), view, width, height), 48, 48),
          ...leaves.map((page, index) => box(page.id, project(childPosition(section, index, mobile, leaves.length), view, width, height), Math.min(mobile ? 160 : 180, width * (mobile ? .36 : .22)), 84))];
        const routes = [{ id: 'home', points: [section, parentPosition()] }, ...leaves.map((page, index) => ({ id: page.id, points: childRoute(section, index, mobile, leaves.length) }))];
        for (const route of routes) for (const other of rects.filter(rect => rect.id !== route.id)) {
          const points = route.points.map(point => project(point, view, width, height));
          for (let i = 1; i < points.length; i++) assert.equal(crosses(points[i - 1], points[i], other), false, `${viewport}/${section.id}: connection to ${route.id} crosses ${other.id}`);
        }
      }
    }
  }
});

test('overview dots stay clear of section surfaces and the central name', () => {
  for (const viewport of [320, 390, 600, 601, 768, 1024, 1440]) {
    const width = viewport, mobile = viewport <= 600, height = mobile ? 640 : 560, view = camera();
    const rects = [box('home', project(homePoint, view, width, height), Math.min(260, width * .52), mobile ? 140 : 120),
      ...sections.map(section => box(section.id, project(section, view, width, height), Math.min(160, width * .4), 72))];
    const positions = createOverviewPositions(sections, children, mobile, .5);
    for (const section of sections) for (const page of (children[section.id] ?? [])) {
      const dot = box(page.id, project(positions[page.id], view, width, height), 10, 10);
      for (const rect of rects) assert.equal(overlaps(dot, rect), false, `${viewport}: ${page.id} dot overlaps ${rect.id}`);
    }
  }
});

test('focus centers every section and the overview has no toolbar copy', () => {
  for (const section of sections) {
    const view = camera(section);
    assert.deepEqual(project(section, view, 1000, 600), { x: 500, y: 300 });
  }
  assert.doesNotMatch(render(), /home-graph-toolbar|Choose a section to explore|All sections|Zoom out/);
});

test('new overview names never repeat immediately, even when storage is unavailable', () => {
  let previous;
  for (let index = 0; index < 100; index++) {
    const name = chooseHomeName(() => index % 2 ? 0.999999 : 0);
    assert.ok(homeNames.includes(name));
    assert.notEqual(name, previous);
    previous = name;
  }
});

test('returning to the homepage preserves the name and layout until reload', () => {
  const first = render().match(/class="home-hub-name">([^<]+)<\/span>/)?.[1];
  const second = render().match(/class="home-hub-name">([^<]+)<\/span>/)?.[1];
  assert.ok(first && second);
  assert.equal(first, second);
  assert.equal(render(), render());
});

test('a fresh document module creates a new layout', async () => {
  const { default: RefreshedHome } = await import(homeUrl + '#new-document');
  const refreshed = renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(RefreshedHome)));
  assert.notEqual(refreshed, render());
});

test('the main name node contains the GIF and focused return remains empty', () => {
  assert.match(render(), /class="home-hub-face" src="\/media\/icon.gif"/);
  assert.doesNotMatch(render('/?section=mvg'), /home-hub-face/);
});

const creditsStub = dataUrl('export default function MusicCredits() { return "Music credits"; }');
const { default: SiteFooter } = await import(await sourceUrl('src/components/layout/SiteFooter.tsx', { '../brodle/components/MusicCredits': creditsStub }));
test('logo attribution appears on home and Brodle while Brodle retains its music credits', () => {
  assert.equal(renderToStaticMarkup(React.createElement(SiteFooter, { brodle: false })), '');
  const html = renderToStaticMarkup(React.createElement(SiteFooter, { brodle: true }));
  assert.match(html, /Music credits/);
  assert.doesNotMatch(html, /GitHub|mrbrodinha|icon.gif/);
  const home=renderToStaticMarkup(React.createElement(SiteFooter,{brodle:false,home:true}));
  for(const footer of [home,html]){
    assert.match(footer,/href="https:\/\/www\.flaticon\.com\/free-icons\/music" title="music icons"/);
    assert.match(footer,/Music icons created by Magnific - Flaticon/);
  }
  assert.doesNotMatch(home,/Music credits/);
});

const interactionHooks = dataUrl(`
  export const store = { states: [], cursor: 0, params: new URLSearchParams() };
  export function useState(initial) {
    const index = store.cursor++;
    if (!(index in store.states)) store.states[index] = typeof initial === 'function' ? initial() : initial;
    return [store.states[index], value => { store.states[index] = typeof value === 'function' ? value(store.states[index]) : value; }];
  }
  export const useMemo = callback => callback();
  export const useEffect = () => {};
  export const useRef = value => ({ current: value });
  export function useSearchParams() { return [store.params, updater => { store.params = updater(store.params); }]; }
  export const Link = 'a';
  export const useGraphMotion = () => {};
  export const useGraphHighlight = () => {};
`);
const { store: interactionState } = await import(interactionHooks);
const { default: InteractiveHome } = await import(await sourceUrl('src/components/home/Home.tsx', {
  ...accountImports, react: interactionHooks, 'react-router-dom': interactionHooks, './homeGraph': graphUrl,
  './homeNames': namesUrl, './useGraphMotion': interactionHooks, './useGraphHighlight': interactionHooks, './useEnergyBrands': brandHookUrl,
}));
function findNode(element, predicate) {
  if (!element || typeof element !== 'object') return undefined;
  if (predicate(element)) return element;
  return [element.props?.children].flat(Infinity).map(child => findNode(child, predicate)).find(Boolean);
}
test('profile expansion and logout handle pending, failure, retry and session removal', async t => {
  const original = { ...authState };
  t.after(() => {
    Object.assign(authState, original);
    interactionState.states = [];
    interactionState.params = new URLSearchParams();
  });
  interactionState.states = [];
  interactionState.params = new URLSearchParams();
  const draw = () => { interactionState.cursor = 0; return InteractiveHome(); };
  const logout = tree => findNode(tree, node => node.props?.className === 'home-logout-button');
  const mascot = tree => findNode(tree, node => node.props?.alt === 'Your random mascot');
  let tree = draw();
  const overviewMascot = mascot(tree).props.src;
  assert.equal(findNode(tree, node => node.props?.className === 'home-section-name home-profile-name').props.children, 'Test Person');
  findNode(tree, node => node.props?.['aria-label'] === 'Explore Test Person').props.onClick();
  tree = draw();
  assert.equal(interactionState.params.get('section'), 'profile');
  assert.equal(findNode(tree, node => node.props?.['data-node'] === 'profile-mascot'), undefined);
  const profileLink = findNode(tree, node => node.props?.['aria-label'] === 'Open profile: Test Person');
  assert.ok(mascot(profileLink));
  assert.equal(profileLink.props.to, '/account');
  assert.equal(profileLink.props.onClick, undefined, 'the expanded heading must navigate instead of closing the branch');
  assert.ok(findNode(tree, node => node.props?.to === '/account'));
  const initialMascot = mascot(tree).props.src;
  assert.equal(initialMascot, overviewMascot, 'opening must retain the same animated icon');
  assert.equal(findNode(tree, node => node.props?.className === 'home-section-name home-profile-name').props.children, 'Test Person');
  let finish;
  let calls = 0;
  authState.signOut = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  tree = draw();
  const pending = logout(tree).props.onClick();
  tree = draw();
  assert.equal(logout(tree).props.disabled, true);
  assert.equal(logout(tree).props.children, 'Logging out…');
  await logout(tree).props.onClick();
  assert.equal(calls, 1, 'pending logout must not send duplicate requests');
  finish('Unable to sign out. Please try again.');
  await pending;
  tree = draw();
  assert.equal(findNode(tree, node => node.props?.role === 'alert').props.children, 'Unable to sign out. Please try again.');
  assert.equal(logout(tree).props.disabled, false);
  assert.equal(interactionState.params.get('section'), 'profile');
  assert.equal(mascot(tree).props.src, initialMascot);
  authState.signOut = async () => { throw new Error('offline'); };
  await logout(draw()).props.onClick();
  assert.match(findNode(draw(), node => node.props?.role === 'alert').props.children, /Unable to log out/);
  authState.signOut = async () => { authState.user = null; authState.username = null; return null; };
  await logout(draw()).props.onClick();
  tree = draw();
  assert.equal(interactionState.params.get('section'), null);
  assert.ok(findNode(tree, node => node.props?.['aria-label'] === 'Explore Log in'));
  assert.equal(mascot(tree).props.src, initialMascot, 'closing must retain the animated icon');
  assert.equal(findNode(tree, node => node.props?.className === 'home-section-name home-profile-name').props.children, 'Log in');
  assert.equal(findNode(tree, node => node.props?.role === 'alert'), undefined);
  findNode(tree, node => node.props?.['aria-label'] === 'Explore Log in').props.onClick();
  tree = draw();
  assert.equal(logout(tree), undefined);
  assert.ok(findNode(tree, node => node.props?.to === '/login?next=%2F'));
  assert.ok(findNode(tree, node => node.props?.to === '/signup?next=%2F'));
  assert.equal(mascot(tree).props.src, initialMascot);
  tree.props.onKeyDown({ key: 'Escape', preventDefault() {} });
  assert.equal(interactionState.params.get('section'), null);
});
test('opening, returning and remounting preserve layout, appearance and the name anchor', () => {
  const draw = () => { interactionState.cursor = 0; return InteractiveHome(); };
  const find = (element, predicate) => {
    if (!element || typeof element !== 'object') return undefined;
    if (predicate(element)) return element;
    return [element.props?.children].flat(Infinity).map(child => find(child, predicate)).find(Boolean);
  };
  const styles = tree => Object.fromEntries(sections.map(section => [section.id,
    find(tree, node => node.props?.['data-node'] === section.id).props.style]));
  const initial = draw(), initialLayout = styles(initial);
  const leafAppearance = (tree, id) => Object.fromEntries(Object.entries(find(tree, node => node.props?.['data-node'] === id).props.style).filter(([key]) => !['--node-x', '--node-y', '--mobile-x', '--mobile-y'].includes(key)));
  const initialLeaves = Object.fromEntries(Object.values(children).flat().map(page => [page.id, leafAppearance(initial, page.id)]));
  const initialHub = find(initial, node => node.props?.['data-node'] === 'home').props.style;
  find(initial, node => node.props?.['aria-label'] === 'Explore MVG').props.onClick();
  const opened = draw();
  assert.deepEqual(styles(opened), initialLayout);
  for (const [id, style] of Object.entries(initialLeaves)) assert.deepEqual(leafAppearance(opened, id), style);
  assert.equal(interactionState.params.get('section'), 'mvg');
  assert.equal(find(opened, node => node.props?.to === '/mvg'), undefined);
  assert.ok(find(opened, node => node.props?.href === 'https://github.com/mvg-lol' && node.props?.target === '_blank'));
  assert.deepEqual(find(opened, node => node.props?.['data-node'] === 'home').props.style, initialHub);
  assert.ok(find(opened, node => node.props?.['data-edge'] === 'mvg').props.points.startsWith('50,50 '));
  assert.equal(find(opened, node => node.props?.target === '_blank').props.onClick, undefined);
  find(opened, node => node.props?.title === 'Return to overview').props.onClick();
  const closed = draw();
  assert.deepEqual(styles(closed), initialLayout);
  assert.equal(interactionState.params.get('section'), null);
  assert.ok(find(closed, node => node.props?.['aria-label'] === 'Explore Test Person'));
  interactionState.states = [];
  assert.deepEqual(styles(draw()), initialLayout, 'SPA remount must reuse the page composition');
});

const restoredHooks = dataUrl(`
  export const store = { params: new URLSearchParams(), effects: [], queries: [], focusOptions: [] };
  const graph = { querySelector(selector) {
    store.queries.push(selector);
    return { focus(options) { store.focusOptions.push(options); } };
  } };
  export const useRef = initial => ({ current: initial === null ? graph : initial });
  export const useMemo = callback => callback();
  export const useState = initial => [initial, () => {}];
  export const useEffect = callback => { store.effects.push(callback); };
  export const useSearchParams = () => [store.params, () => {}];
  export const useGraphMotion = () => {};
  export const useGraphHighlight = () => {};
  export const Link = 'a';
`);
const { store: restoredState } = await import(restoredHooks);
const { default: RestoredHome } = await import(await sourceUrl('src/components/home/Home.tsx', {
  ...accountImports, react: restoredHooks, 'react-router-dom': restoredHooks, './homeGraph': graphUrl,
  './homeNames': namesUrl, './useGraphMotion': restoredHooks, './useGraphHighlight': restoredHooks, './useEnergyBrands': brandHookUrl,
}));
test('mounting a restored branch focuses its section so keyboard actions remain reachable', () => {
  RestoredHome();
  restoredState.effects.pop()();
  assert.equal(restoredState.queries.length, 0, 'overview mounts must not steal focus');
  for (const id of ['mvg', 'brodle', 'profile']) {
    restoredState.params = new URLSearchParams({ section: id });
    RestoredHome();
    restoredState.effects.pop()();
    assert.equal(restoredState.queries.at(-1), '.home-section.is-active :is(a, button)');
    assert.deepEqual(restoredState.focusOptions.at(-1), { preventScroll: true });
  }
  assert.equal(restoredState.focusOptions.length, 3);
});

const effectStubUrl = dataUrl('export const effects = []; export function useEffect(callback) { effects.push(callback); }');
const { effects } = await import(effectStubUrl);
const { useGraphMotion } = await import(await sourceUrl('src/components/home/useGraphMotion.ts', { react: effectStubUrl, './homeGraph': graphUrl }));
for (const focusedId of [undefined, 'mvg']) test(`${focusedId ? 'focused' : 'overview'} drift keeps connectors attached, honors reduced motion and cleans up`, t => {
  const originals = Object.fromEntries(['window', 'document', 'ResizeObserver', 'IntersectionObserver', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, globalThis[key]]));
  t.after(() => { for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  const reduced = { matches: false, listeners: new Map(), addEventListener(type, fn) { this.listeners.set(type, fn); }, removeEventListener(type) { this.listeners.delete(type); } };
  const mobile = { ...reduced, listeners: new Map() };
  globalThis.window = { matchMedia: query => query.includes('reduced-motion') ? reduced : mobile };
  const visibilityListeners = new Map();
  globalThis.document = { hidden: false, addEventListener(type, fn) { visibilityListeners.set(type, fn); }, removeEventListener(type) { visibilityListeners.delete(type); } };
  let disconnected = false;
  let resize, intersection, intersectionDisconnected = false;
  globalThis.ResizeObserver = class { constructor(callback) { resize = callback; } observe() {} disconnect() { disconnected = true; } };
  globalThis.IntersectionObserver = class { constructor(callback) { intersection = callback; } observe() {} disconnect() { intersectionDisconnected = true; } };
  let frameId = 0;
  const frames = new Map();
  globalThis.requestAnimationFrame = fn => { frames.set(++frameId, fn); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const ids = ['home', ...sections.map(section => section.id), ...Object.values(children).flat().map(page => page.id)];
  let styleWrites = 0, edgeWrites = 0;
  const nodes = ids.map(id => ({ dataset: { node: id }, classList: { contains: () => !['home', ...sections.map(section => section.id)].includes(id) }, values: {}, style: { setProperty(key, value) { styleWrites++; this.owner.values[key] = parseFloat(value); } } }));
  nodes.forEach(node => { node.style.owner = node; });
  let ancestryReads = 0;
  const lines = [false, true].flatMap(small => ids.filter(id => id !== 'home').map(id => ({ dataset: { edge: id }, small, points: '',
    closest() { ancestryReads++; return { classList: { contains: () => small } }; }, setAttribute(key, value) { edgeWrites++; if (key === 'points') this.points = value; },
  })));
  const graph = { clientWidth: 320, clientHeight: 640, querySelectorAll: selector => selector === '[data-node]' ? nodes : lines };
  const layout = createGraphLayout(()=>.75);
  useGraphMotion({ current: graph }, focusedId, children, layout);
  const cleanup = effects.pop()();
  const initialReads = ancestryReads;
  const [id, tick] = frames.entries().next().value;
  frames.delete(id); tick(1000);
  assert.equal(ancestryReads, initialReads, 'animation must reuse cached DOM ancestry');
  const initialOffsets = nodes.map(node => ({ ...node.values }));
  function runFrame(time) {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id); callback(time);
  }
  const writes = styleWrites + edgeWrites;
  runFrame(1016);
  assert.equal(styleWrites + edgeWrites, writes, 'ambient animation must skip redundant display frames');
  runFrame(1034);
  assert.ok(styleWrites + edgeWrites > writes);
  // Restore the timestamp used by the geometry assertions below.
  reduced.matches = true; reduced.listeners.get('change')();
  reduced.matches = false; reduced.listeners.get('change')();
  runFrame(1000);
  assert.ok(lines.filter(line => line.small).every(line => line.points === ''), 'hidden SVG must receive no frame updates');
  for (const node of nodes) for (const offset of Object.values(node.values)) assert.ok(Math.abs(offset) <= (focusedId ? 3 : 5));
  for (const id of focusedId ? ['home', focusedId] : ['home']) assert.deepEqual(nodes.find(node => node.dataset.node === id).values, { '--float-x': 0, '--float-y': 0 });
  const hub = parentPosition();
  for (const line of lines.filter(line => line.dataset.edge === 'mvg' && line.small === mobile.matches)) {
    const start = line.points.split(' ')[0].split(',').map(Number);
    assert.deepEqual(start, [hub.x, hub.y]);
  }
  for (const line of lines.filter(line => line.dataset.edge === 'member-0' && line.small === mobile.matches)) {
    const end = line.points.split(' ').at(-1).split(',').map(Number);
    const base = focusedId ? childPosition(layout[0], 0, line.small) : createOverviewPositions(layout, children, line.small, .5)['member-0'];
    const view = camera(focusedId ? layout[0] : undefined);
    const node = nodes.find(node => node.dataset.node === 'member-0');
    assert.ok(Math.abs((end[0] - base.x) * view.zoom * 320 / 100 - node.values['--float-x']) < 1e-8);
    assert.ok(Math.abs((end[1] - base.y) * view.zoom * 640 / 100 - node.values['--float-y']) < 1e-8);
  }
  mobile.matches = true; mobile.listeners.get('change')();
  const [nextId, nextTick] = frames.entries().next().value;
  frames.delete(nextId); nextTick(2000);
  assert.ok(lines.filter(line => line.small && (!focusedId || ['mvg', ...children.mvg.map(page => page.id)].includes(line.dataset.edge))).every(line => line.points.length > 0));
  assert.equal(ancestryReads, initialReads);
  document.hidden = true; visibilityListeners.get('visibilitychange')();
  assert.equal(frames.size, 0, 'background documents must stop scheduling animation');
  document.hidden = false; visibilityListeners.get('visibilitychange')();
  assert.equal(frames.size, 1);
  intersection([{ isIntersecting: false }]);
  assert.equal(frames.size, 0, 'offscreen graphs must stop scheduling animation');
  const pausedWrites = styleWrites + edgeWrites;
  document.hidden = true; visibilityListeners.get('visibilitychange')();
  intersection([{ isIntersecting: true }]);
  assert.equal(frames.size, 0, 'intersection must not resume a background document');
  assert.equal(styleWrites + edgeWrites, pausedWrites);
  document.hidden = false; visibilityListeners.get('visibilitychange')();
  assert.equal(frames.size, 1, 'visible documents resume exactly one loop');
  graph.clientWidth = 0; resize();
  assert.equal(frames.size, 0, 'zero-sized graphs must not animate');
  graph.clientWidth = 390; resize();
  assert.equal(frames.size, 1);
  graph.clientWidth = 320; resize();
  reduced.matches = true; reduced.listeners.get('change')();
  for (const node of nodes.filter(node => Object.keys(node.values).length)) assert.deepEqual(node.values, { '--float-x': 0, '--float-y': 0 });
  assert.equal(frames.size, 0);
  cleanup();
  assert.ok(disconnected);
  assert.ok(intersectionDisconnected);
  assert.equal(visibilityListeners.size, 0);
  assert.equal(reduced.listeners.size, 0);
  assert.equal(mobile.listeners.size, 0);
  reduced.matches = false; mobile.matches = false;
  useGraphMotion({ current: graph }, focusedId, children, layout);
  const secondCleanup = effects.pop()();
  const [repeatId, repeatTick] = frames.entries().next().value;
  frames.delete(repeatId); repeatTick(1000);
  assert.deepEqual(nodes.map(node => node.values), initialOffsets, 're-entering must retain each node’s motion rhythm');
  secondCleanup();
  assert.equal(frames.size, 0);
  reduced.matches = true;
  useGraphMotion({ current: graph }, focusedId, children, layout);
  const stillCleanup = effects.pop()();
  assert.equal(frames.size, 0, 'initial reduced-motion preference must not schedule frames');
  stillCleanup();
});

const { useGraphHighlight } = await import(await sourceUrl('src/components/home/useGraphHighlight.ts', { react: effectStubUrl }));
test('graph highlights preserve keyboard focus during pointer hover without rendering the scene', t => {
  const originals = { document: globalThis.document, Element: globalThis.Element };
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  });
  class GraphNode {
    constructor(id, parent) { this.dataset = { node: id, parent }; }
    closest() { return this; }
  }
  globalThis.Element = GraphNode;
  const nodes = [new GraphNode('home'), ...sections.map(section => new GraphNode(section.id, 'home')),
    ...Object.entries(children).flatMap(([parent, pages]) => pages.map(page => new GraphNode(page.id, parent)))];
  const node = id => nodes.find(item => item.dataset.node === id);
  globalThis.document = { activeElement: node('brodle') };
  let writes = 0;
  const lines = [false, true].flatMap(() => nodes.filter(item => item.dataset.node !== 'home').map(item => ({
    dataset: { edge: item.dataset.node }, highlighted: false,
    setAttribute() { this.highlighted = true; writes++; }, removeAttribute() { this.highlighted = false; writes++; },
  })));
  const handlers = new Map();
  const graph = {
    dataset: {}, contains: target => nodes.includes(target),
    querySelectorAll: selector => selector === '[data-node]' ? nodes : lines,
    addEventListener(type, callback) { handlers.set(type, callback); },
    removeEventListener(type) { handlers.delete(type); },
  };
  const highlighted = id => lines.filter(line => line.dataset.edge === id).every(line => line.highlighted);
  useGraphHighlight({ current: graph }, undefined, children);
  const cleanup = effects.pop()();
  assert.ok(highlighted('brodle'), 'focus acquired before the effect must be restored');
  assert.ok(highlighted('create'));
  assert.equal(highlighted('mvg'), false);
  handlers.get('pointerover')({ target: node('mvg'), pointerType: 'mouse' });
  assert.ok(highlighted('mvg'));
  assert.ok(highlighted('member-0'));
  assert.ok(highlighted('brodle'), 'pointer feedback must not erase the keyboard path');
  const initialWrites = writes;
  handlers.get('pointerover')({ target: node('mvg'), pointerType: 'mouse' });
  assert.equal(writes, initialWrites, 'moving inside the same card must not rewrite attributes');
  handlers.get('pointerleave')();
  assert.equal(highlighted('mvg'), false);
  assert.ok(highlighted('brodle'));
  handlers.get('focusin')({ target: node('member-0') });
  assert.equal(graph.dataset.skipArrival, 'true');
  assert.ok(highlighted('mvg'));
  assert.ok(highlighted('member-0'));
  assert.equal(highlighted('member-1'), false);
  assert.equal(highlighted('brodle'), false);
  handlers.get('pointerover')({ target: node('brodle'), pointerType: 'touch' });
  assert.equal(highlighted('brodle'), false, 'touch must not leave sticky hover feedback');
  handlers.get('focusout')({ relatedTarget: node('home') });
  for (const section of sections) assert.ok(highlighted(section.id));
  assert.equal(highlighted('member-0'), false);
  handlers.get('focusout')({ relatedTarget: new GraphNode('outside') });
  assert.ok(lines.every(line => !line.highlighted));
  handlers.get('pointerover')({ target: node('mvg'), pointerType: 'pen' });
  cleanup();
  assert.equal(handlers.size, 0);
  assert.ok(lines.every(line => !line.highlighted));
});

test('saved brand children reveal correctly encoded brand-filtered links', t => {
  brandState.brands = ['Monster', 'Red Bull', 'Local & Lime'];
  t.after(() => { brandState.brands = []; });
  const overview = render();
  assert.equal((overview.match(/class="home-subpage-dot"/g) ?? []).length,15);
  assert.doesNotMatch(overview, /Local &amp; Lime/);
  const html = render('/?section=energy-drinks');
  assert.equal((html.match(/class="home-subpage is-revealed"/g) ?? []).length,3);
  assert.match(html, /href="\/energy-drinks\?brand=Monster"/);
  assert.match(html, /href="\/energy-drinks\?brand=Red\+Bull"/);
  assert.match(html, /href="\/energy-drinks\?brand=Local\+%26\+Lime"/);
  assert.match(html, /href="\/energy-drinks"/);
});

test('brand branch geometry fits custom counts without label overlaps or crossing connectors', () => {
  for (const section of visitSections.filter(item => item.id === 'redbull')) for (const width of [320,390,601,1024,1440]) for (const count of [1,3,6,7,9,20]) {
    const mobile = width <= 600, height = Math.max(mobile ? 640 : 560,brandGraphHeight(count)), view = camera(section);
    const leaves = Array.from({length:count},(_,index) => box('brand-'+index,project(childPosition(section,index,mobile,count),view,width,height),Math.min(mobile ? 160 : 180,width*(mobile ? .36 : .22)),84));
    const rects = [box('home',project(homePoint,view,width,height),48,48),box('section',project(section,view,width,height),Math.min(160,width*.4),72),...leaves];
    for (const rect of rects) {
      assert.ok(rect.left>=0 && rect.right<=width && rect.top>=0 && rect.bottom<=height,`${width}/${count}/${rect.id} must fit`);
      for (const other of rects.filter(other=>other!==rect)) assert.equal(overlaps(rect,other),false,`${width}/${count}: ${rect.id} overlaps ${other.id}`);
    }
    const routes=[{id:'home',points:[section,parentPosition()]},...leaves.map((leaf,index)=>({id:leaf.id,points:childRoute(section,index,mobile,count)}))];
    for (const route of routes) for (const rect of rects.filter(rect=>rect.id!==route.id && rect.id!=='section')) {
      const points=route.points.map(point=>project(point,view,width,height));
      for(let index=1;index<points.length;index++) assert.equal(crosses(points[index-1],points[index],rect),false,`${width}/${count}: ${route.id} edge crosses ${rect.id}`);
    }
    assert.equal(withEnergyBrands(Array.from({length:count},(_,i)=>'Brand '+i)).redbull.length,count);
  }
});

const publicHookStub = dataUrl(`
  export const store = { catalog:null, effects:[], reads:0, signals:[] };
  export function useAuth() { throw new Error('Public brands must not depend on sign-in'); }
  export function useRedbullAccess() { throw new Error('Public brands must not depend on participation access'); }
  export function useState(initial) { return [store.catalog ?? initial, value => {store.catalog=value;}]; }
  export function useEffect(callback) { store.effects.push(callback); }
  export async function listDrinkBrands(signal) { store.reads++;store.signals.push(signal);return ['Monster','Local Energy']; }
`);
const { store: publicStore } = await import(publicHookStub);
const { useEnergyBrands } = await import(await sourceUrl('src/components/home/useEnergyBrands.ts', {
  react:publicHookStub,'../../auth/authContext':publicHookStub,'../redbull/useRedbullAccess':publicHookStub,'../redbull/redbullService':publicHookStub,
}));
test('homepage brand discovery is public and cancels work on unmount', async () => {
  assert.deepEqual(useEnergyBrands(),[]);
  const cleanup=publicStore.effects.pop()();
  await new Promise(setImmediate);
  assert.equal(publicStore.reads,1);
  assert.deepEqual(useEnergyBrands(),['Monster','Local Energy']);
  cleanup();
  assert.equal(publicStore.signals[0].aborted,true);
  const reads = publicStore.reads;
  useEnergyBrands();
  publicStore.effects.pop()()();
  await new Promise(setImmediate);
  assert.equal(publicStore.reads, reads, 'cleanup before the lazy service resolves must prevent the request');
});
