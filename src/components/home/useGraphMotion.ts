import { useEffect } from 'react';
import type { RefObject } from 'react';
import { children, childRoute, createOverviewPositions, parentPosition, sections, camera, nodeVibe } from './homeGraph';
import type { Point, Page, Section } from './homeGraph';

// Move surfaces and connectors together without React renders per frame.
export function useGraphMotion(ref: RefObject<HTMLElement>, focusedId?: string, graphChildren: Record<string, Page[]> = children, graphSections: Section[] = sections, seed = .5, overview?: { desktop: Record<string, Point>; mobile: Record<string, Point> }) {
  useEffect(() => {
    const graph = ref.current;
    if (!graph) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = window.matchMedia('(max-width: 600px)');
    const visibleIds = focusedId ? new Set(['home', focusedId, ...(graphChildren[focusedId] ?? []).map(page => page.id)]) : undefined;
    const nodes = Array.from(graph.querySelectorAll<HTMLElement>('[data-node]'))
      .filter(node => !visibleIds || visibleIds.has(node.dataset.node!))
      .map(node => {
        const id = node.dataset.node!;
        const vibe = nodeVibe(id, seed, true);
        return { node, id, x: 0, y: 0, fixed: id === 'home' || id === focusedId,
          phaseX: vibe.phaseX, phaseY: vibe.phaseY, paceX: vibe.paceX, paceY: vibe.paceY,
          sway: !focusedId && node.classList.contains('home-subpage') ? vibe.sway + 2 : vibe.sway };
      });
    const offsets = new Map(nodes.map(node => [node.id, node]));
    const ownership = new Map(graphSections.flatMap(section => [
      [section.id, { section, index: -1 }] as const,
      ...(graphChildren[section.id] ?? []).map((page, index) => [page.id, { section, index }] as const),
    ]));
    const positions = overview ?? {
      desktop: createOverviewPositions(graphSections, graphChildren, false, seed),
      mobile: createOverviewPositions(graphSections, graphChildren, true, seed),
    };
    const parent = parentPosition();
    // Resolve ownership, geometry, offsets and DOM ancestry once per scene change.
    const routes = Array.from(graph.querySelectorAll<SVGPolylineElement>('polyline[data-edge]')).flatMap(line => {
      const id = line.dataset.edge!;
      const owner = ownership.get(id);
      if (!owner || (focusedId && owner.section.id !== focusedId)) return [];
      const { section, index } = owner;
      const isSection = index === -1;
      const small = line.closest('svg')!.classList.contains('home-edges-mobile');
      const route = isSection ? [parent, section] : focusedId
        ? childRoute(section, index, small, graphChildren[section.id].length)
        : [section, positions[small ? 'mobile' : 'desktop'][id]];
      return [{ line, small, start: offsets.get(isSection ? 'home' : section.id)!, end: offsets.get(id)!,
        points: route.map((point, index) => ({ ...point, fraction: index / (route.length - 1) })) }];
    });
    const desktopRoutes = routes.filter(route => !route.small), mobileRoutes = routes.filter(route => route.small);
    let activeRoutes = mobile.matches ? mobileRoutes : desktopRoutes;
    const zoom = camera(graphSections.find(section => section.id === focusedId)).zoom;
    let width = graph.clientWidth, height = graph.clientHeight;
    let scaleX = 100 / zoom / Math.max(width, 1), scaleY = 100 / zoom / Math.max(height, 1);
    let inView = true, routesDirty = true, frame = 0, lastDraw = -Infinity;
    const interval = 1000 / 30;

    function draw(time: number, still = false) {
      for (const node of nodes) {
        if (still || node.fixed) {
          node.x = 0; node.y = 0;
        } else {
          node.x = Math.sin(time / node.paceX + node.phaseX) * node.sway;
          node.y = (Math.sin(time / node.paceY + node.phaseY) * .7 + Math.sin(time / (node.paceX * .63) + node.phaseX) * .3) * node.sway;
        }
        if (routesDirty || !node.fixed) {
          node.node.style.setProperty('--float-x', `${node.x}px`);
          node.node.style.setProperty('--float-y', `${node.y}px`);
        }
      }
      for (const { line, start, end, points } of activeRoutes) {
        if (!routesDirty && start.fixed && end.fixed) continue;
        let value = '';
        for (const point of points) {
          const x = point.x + (start.x + (end.x - start.x) * point.fraction) * scaleX;
          const y = point.y + (start.y + (end.y - start.y) * point.fraction) * scaleY;
          value += `${value ? ' ' : ''}${x},${y}`;
        }
        line.setAttribute('points', value);
      }
      routesDirty = false;
    }
    function tick(time: number) {
      // Slow ambient drift needs no more than 30 updates/sec, including on 120Hz displays.
      if (time - lastDraw >= interval - 1) { draw(time); lastDraw = time; }
      frame = requestAnimationFrame(tick);
    }
    function restart() {
      cancelAnimationFrame(frame);
      frame = 0; lastDraw = -Infinity; routesDirty = true;
      activeRoutes = mobile.matches ? mobileRoutes : desktopRoutes;
      if (document.hidden || !inView || width <= 0 || height <= 0) return;
      if (reduced.matches) draw(0, true); else frame = requestAnimationFrame(tick);
    }
    const sizeObserver = new ResizeObserver(() => {
      const nextWidth = graph.clientWidth, nextHeight = graph.clientHeight;
      if (width === nextWidth && height === nextHeight) return;
      width = nextWidth; height = nextHeight;
      scaleX = 100 / zoom / Math.max(width, 1); scaleY = 100 / zoom / Math.max(height, 1);
      restart();
    });
    const visibilityObserver = new IntersectionObserver(entries => {
      const visible = entries[0]?.isIntersecting ?? false;
      if (visible !== inView) { inView = visible; restart(); }
    });
    sizeObserver.observe(graph);
    visibilityObserver.observe(graph);
    restart();
    reduced.addEventListener('change', restart);
    mobile.addEventListener('change', restart);
    document.addEventListener('visibilitychange', restart);
    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect(); visibilityObserver.disconnect();
      reduced.removeEventListener('change', restart); mobile.removeEventListener('change', restart);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [ref, focusedId, graphChildren, graphSections, seed, overview]);
}
