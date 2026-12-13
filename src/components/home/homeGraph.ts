import { mvgMembers } from '../mvg/mvgMembers';

export type Point = { x: number; y: number };
type LinkPage = { id: string; label: string; to: string; external?: boolean; action?: never };
type ActionPage = { id: string; label: string; action: 'logout'; to?: never; external?: never };
export type Page = LinkPage | ActionPage;
export type Section = LinkPage & Point & { direct?: boolean };
export const sections: Section[] = [
  { id: 'mvg', label: 'MVG', to: '/?section=mvg', x: 26, y: 28.5 },
  { id: 'redbull', label: 'Energy Drink Rater', to: '/energy-drinks', x: 74, y: 26.5 },
  { id: 'brodle', label: 'Brodle', to: '/brodle', x: 28, y: 74 },
  { id: 'wildlife', label: 'Crazy Wildlife', to: '/crazy-wildlife', x: 74.75, y: 71 },
  { id: 'profile', label: 'Profile', to: '/account', x: 51, y: 92.25 },
];

// Assign identities to different roomy areas on every visit, then vary each position.
export function createGraphLayout(random = Math.random): Section[] {
  const zones = [
    [25, 27, 24, 29], [73, 75, 24, 29],
    [25, 27, 72, 73], [73, 75, 72, 73], [48, 52, 90, 91],
  ];
  for (let index = zones.length - 1; index > 0; index--) {
    const target = Math.floor(random() * (index + 1));
    [zones[index], zones[target]] = [zones[target], zones[index]];
  }
  return sections.map((section, index) => {
    const [left, right, top, bottom] = zones[index];
    return { ...section, x: left + random() * (right - left), y: top + random() * (bottom - top) };
  });
}

// A visit seed keeps each node's personality stable during hover and zoom.
export function nodeVibe(id: string, seed: number, leaf = false) {
  let state = Math.floor(seed * 0x7fffffff);
  for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const next = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const sizes: Record<string, [number, number, number]> = {
    mvg: [106, 62, 1.12], redbull: [184, 70, .97], brodle: [136, 56, 1.08],
    wildlife: [174, 60, .98], profile: [156, 56, .94],
  };
  const [width, height, font] = leaf ? [158, 48, .97] : sizes[id] ?? [160, 52, 1];
  const accents = ['#d4acef', '#a8d7c6', '#eab3cc', '#dfc18e', '#aebff0'];
  return {
    width: width + (next() - .5) * 20, height: height + next() * 6, font,
    tilt: (next() - .5) * (leaf ? 6 : 12),
    radius: Array.from({ length: 4 }, () => `${22 + Math.round(next() * 28)}px`).join(' '),
    accent: accents[Math.floor(next() * accents.length)], dot: 6 + next() * 4,
    delay: 100 + next() * 360,
    phaseX: next() * Math.PI * 2, phaseY: next() * Math.PI * 2,
    paceX: 1800 + next() * 3400, paceY: 2100 + next() * 3900, sway: 1.2 + next() * 1.8,
  };
}
export const children: Record<string, Page[]> = {
  mvg: [
    ...mvgMembers.filter(member => !member.internal).map((member, index) => ({
      id: `member-${index}`, label: member.graphLabel ?? member.name, to: member.href, external: true,
    })),
  ],
  brodle: [
    { id: 'play-brodle', label: 'Play Brodle', to: '/brodle' },
    { id: 'tutorial', label: 'How to play Brodle', to: '/brodle?tour=1' },
    { id: 'create', label: 'Create Melodies', to: '/brodle/create?new=1' },
    { id: 'melodies', label: 'My Melodies', to: '/brodle/melodies' },
  ],
  profile: [
    { id: 'check-profile', label: 'Profile', to: '/account' },
    { id: 'change-password', label: 'Change password', to: '/forgot-password' },
    { id: 'logout', label: 'Log out', action: 'logout' },
  ],
};
export const guestProfilePages: Page[] = [
  { id: 'login', label: 'Log in', to: '/login?next=%2F' },
  { id: 'signup', label: 'Sign up', to: '/signup?next=%2F' },
];
export function withEnergyBrands(brands: string[]): Record<string, Page[]> {
  return { ...children, redbull: brands.map(brand => ({
    id: `energy-brand-${encodeURIComponent(brand.toLowerCase())}`, label: brand,
    to: `/energy-drinks?${new URLSearchParams({ brand }).toString()}`,
  })) };
}

export function shuffleChildren(branches: Record<string, Page[]>, seed: number): Record<string, Page[]> {
  return Object.fromEntries(Object.entries(branches).map(([id, pages]) => {
    if (id === 'brodle' || id === 'profile') return [id, [...pages]];
    let state = Math.floor(seed * 0x100000000);
    for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
    const shuffled = [...pages];
    for (let index = shuffled.length - 1; index > 0; index--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const target = Math.floor(state / 0x100000000 * (index + 1));
      [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
    }
    return [id, shuffled];
  }));
}

export function brandGraphHeight(count: number): number {
  return count > 6 ? Math.max(640, (Math.ceil(count / 3) - 1) * 500) : 0;
}

export const homePoint = { x: 50, y: 50 };
export const focusZoom = 1.6;

// The selected node projects to the exact viewport center at every screen size.
export function camera(section?: Point) {
  if (!section) return { x: 0, y: 0, zoom: 1 };
  // Keep the original name/return anchor visible even for a node at the bottom.
  const zoom = Math.min(focusZoom, 40 / Math.max(Math.abs(section.x - 50), Math.abs(section.y - 50), 1));
  return { x: 50 - section.x * zoom, y: 50 - section.y * zoom, zoom };
}

// The name and return control share one world-space anchor.
export function parentPosition(): Point {
  return homePoint;
}

// These are the screen positions after zooming, spaced for readable labels.
const mvgDesktop = [{ x: 25, y: 18 }, { x: 50, y: 15 }, { x: 77, y: 20 }, { x: 18, y: 48 }, { x: 25, y: 76 }, { x: 50, y: 88 }];
const mvgMobile = [{ x: 25, y: 16 }, { x: 75, y: 16 }, { x: 20, y: 36 }, { x: 80, y: 36 }, { x: 25, y: 72 }, { x: 35, y: 87 }];
const brodleDesktop = [{ x: 20, y: 68 }, { x: 80, y: 68 }, { x: 20, y: 86 }, { x: 80, y: 86 }];
const brodleMobile = [{ x: 20, y: 64 }, { x: 80, y: 64 }, { x: 25, y: 84 }, { x: 75, y: 84 }];

function canonicalChildTarget(section: typeof sections[number], index: number, mobile = false, count = 6): Point {
  let target: Point;
  if (section.id === 'redbull' && count > 6) {
    const rows = Math.ceil(count / 3);
    const topCount = Math.min(count, rows * 2);
    target = index < topCount
      ? { x: index % 2 ? 78 : 22, y: 16 + Math.floor(index / 2) * 20 / Math.max(rows - 1, 1) }
      : { x: 78, y: 64 + (index - topCount) * 22 / Math.max(count - topCount - 1, 1) };
  } else {
    const positions = section.id === 'mvg' || section.id === 'redbull' ? (mobile ? mvgMobile : mvgDesktop) : (mobile ? brodleMobile : brodleDesktop);
    const point = positions[index];
    target = section.id === 'redbull' ? { x: 100 - point.x, y: point.y } : point;
  }
  return target;
}

function orientChild(section: Section, point: Point): Point {
  const original = sections.find(item => item.id === section.id)!;
  return {
    x: (original.x > 50) !== (section.x > 50) ? 100 - point.x : point.x,
    y: (original.y > 50) !== (section.y > 50) ? 100 - point.y : point.y,
  };
}

export function childPosition(section: Section, index: number, mobile = false, count = 6): Point {
  const view = camera(section);
  if (section.id === 'profile') {
    // Keep the password action physically between the other two, away from the return node.
    const above = section.y < homePoint.y;
    const offset = index - (count === 2 ? .5 : 1);
    const target = count === 1 ? { x: 50, y: above ? 24 : 76 }
      : mobile ? { x: 50, y: (above ? 22 : 78) + offset * 14 }
        : { x: 50 + offset * 28, y: above ? 24 : 76 };
    return { x: (target.x - view.x) / view.zoom, y: (target.y - view.y) / view.zoom };
  }
  // Brodle keeps its reading order when it moves to another area.
  let target = section.id === 'brodle'
    ? (mobile ? brodleMobile : brodleDesktop).map(point => orientChild(section, point))
      .sort((a, b) => a.y - b.y || a.x - b.x)[index]
    : orientChild(section, canonicalChildTarget(section, index, mobile, count));
  if (Math.abs(section.x - 50) < 5 && count <= 6) {
    // Leave the vertical connection to the name free of labels.
    const slots = [{ x: 22, y: 18 }, { x: 78, y: 18 }, { x: 22, y: 36 }, { x: 78, y: 36 }, { x: 22, y: 80 }, { x: 78, y: 80 }];
    target = slots[index];
  }
  return { x: (target.x - view.x) / view.zoom, y: (target.y - view.y) / view.zoom };
}

export function childRoute(section: typeof sections[number], index: number, mobile = false, count = 6): Point[] {
  const end = childPosition(section, index, mobile, count);
  if (section.id === 'profile') {
    if (!mobile || count === 1) return [section, end];
    const view = camera(section);
    const spineX = (20 - view.x) / view.zoom;
    return [section, { x: spineX, y: section.y }, { x: spineX, y: end.y }, end];
  }
  if (section.id === 'brodle' || (Math.abs(section.x - 50) < 5 && count <= 6 && index < 2) || (section.id === 'redbull' && count > 6) || (mobile && (section.id === 'mvg' || section.id === 'redbull') && index < 2)) {
    return [section, { x: section.x + (end.x - section.x) * .25, y: end.y }, end];
  }
  if (Math.abs(section.x - 50) >= 5 && mobile && (section.id === 'mvg' || section.id === 'redbull') && index === 5) {
    const view = camera(section);
    // Route the lowest leaf around the left column rather than through another label.
    const spine = orientChild(section, { x: section.id === 'redbull' ? 98 : 2, y: 50 });
    const spineX = (spine.x - view.x) / view.zoom;
    return [section, { x: spineX, y: section.y }, { x: spineX, y: end.y }, end];
  }
  return [section, end];
}

// Decorative dots can wander independently of the readable, expanded label layout.
// Use a visit seed so hovering, fetching brands and opening a branch cannot reshuffle them.
export function overviewPosition(section: Section, index: number, mobile = false, count = 6, seed = .5, layout = sections): Point {
  const vibe = nodeVibe(`${section.id}-dot-${index}`, seed, true);
  const phase = vibe.delay;
  for (let attempt = 0; attempt < 304; attempt++) {
    const slot = (attempt - 160 + Math.floor(phase)) % 144;
    const point = attempt >= 160 ? { x: 5 + slot % 12 * 8, y: 5 + Math.floor(slot / 12) * 8 } : {
      x: section.x + Math.sin(phase + attempt * 2.4) * (16 + attempt % 19),
      y: section.y + Math.cos(phase * 1.7 + attempt * 3.1) * (14 + attempt % 17),
    };
    if (point.x < 3 || point.x > 97 || point.y < 3 || point.y > 97) continue;
    if (Math.abs(point.x - homePoint.x) < (mobile ? 29 : 24) && Math.abs(point.y - homePoint.y) < 14) continue;
    if (layout.some(node => Math.abs(point.x - node.x) < 26 && Math.abs(point.y - node.y) < 12)) continue;
    return point;
  }
  return childPosition(section, index, mobile, count);
}

// Ignore junctions at a shared node; count crossings through the middle of edges.
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < -1e-8 && side(c, d, a) * side(c, d, b) < -1e-8;
}

export function createOverviewPositions(layout: Section[], branches: Record<string, Page[]>, mobile: boolean, seed: number): Record<string, Point> {
  const points: Record<string, Point> = {};
  const edges: [Point, Point][] = layout.map(section => [homePoint, section]);
  const placed: Point[] = [];
  for (const section of layout) {
    const pages = branches[section.id] ?? [];
    if (!pages.length) continue;
    // Card bounds are shared by every candidate in this branch.
    const cards = [homePoint, ...layout.filter(node => node !== section)].map(card => {
      const halfX = card === homePoint ? 29 : 23, halfY = card === homePoint ? 14 : 10;
      return [{ x: card.x - halfX, y: card.y - halfY }, { x: card.x + halfX, y: card.y - halfY },
        { x: card.x + halfX, y: card.y + halfY }, { x: card.x - halfX, y: card.y + halfY }];
    });
    for (const [index, page] of pages.entries()) {
      let best: Point | undefined;
      let bestScore = Infinity;
      for (let attempt = 0; attempt < 48; attempt++) {
        const point = overviewPosition(section, index, mobile, pages.length, seed + attempt * .61803398875, layout);
        let score = 0;
        for (const [start, end] of edges) {
          if (segmentsCross(section, point, start, end)) score += 100;
          if (score >= bestScore) break;
        }
        if (score >= bestScore) continue;
        // Stop scoring candidates as soon as they cannot improve the chosen point.
        for (const corners of cards) {
          if (corners.some((corner, i) => segmentsCross(section, point, corner, corners[(i + 1) % 4]))) score += 200;
          if (score >= bestScore) break;
        }
        if (score >= bestScore) continue;
        if (placed.some(other => (point.x - other.x) ** 2 + (point.y - other.y) ** 2 < 25)) score += 100;
        if (score < bestScore) { best = point; bestScore = score; }
        if (!score) break;
      }
      points[page.id] = best!;
      placed.push(best!);
      edges.push([section, best!]);
    }
  }
  return points;
}
