import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { Page } from './homeGraph';

// Transient feedback updates only the affected edges, without rendering the scene.
export function useGraphHighlight(ref: RefObject<HTMLElement>, focusedId: string | undefined, branches: Record<string, Page[]>) {
  useEffect(() => {
    if (!ref.current) return;
    const graph = ref.current;
    const edges = new Map<string, SVGPolylineElement[]>();
    for (const edge of graph.querySelectorAll<SVGPolylineElement>('[data-edge]')) {
      const id = edge.dataset.edge!;
      edges.set(id, [...(edges.get(id) ?? []), edge]);
    }
    const paths = new Map<string, string[]>();
    const nodes = Array.from(graph.querySelectorAll<HTMLElement>('[data-node]'));
    for (const node of nodes) {
      const { node: id, parent } = node.dataset;
      paths.set(id!, [id!, ...(parent && parent !== 'home' ? [parent] : [])]);
    }
    for (const node of nodes) if (node.dataset.parent) paths.get(node.dataset.parent)?.push(node.dataset.node!);
    function nodeAt(target: EventTarget | null) {
      return target instanceof Element && graph.contains(target) ? target.closest<HTMLElement>('[data-node]')?.dataset.node : undefined;
    }
    let hovered: string | undefined;
    let focused = nodeAt(document.activeElement);
    if (focused) graph.dataset.skipArrival = 'true';
    let highlighted = new Set<string>();
    function update() {
      const next = new Set([...(paths.get(hovered!) ?? []), ...(paths.get(focused!) ?? [])]);
      for (const id of highlighted) if (!next.has(id)) for (const edge of edges.get(id) ?? []) edge.removeAttribute('data-highlighted');
      for (const id of next) if (!highlighted.has(id)) for (const edge of edges.get(id) ?? []) edge.setAttribute('data-highlighted', '');
      highlighted = next;
    }
    function pointerOver(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      const next = nodeAt(event.target);
      if (hovered !== next) { hovered = next; update(); }
    }
    function pointerLeave() { hovered = undefined; update(); }
    function focusIn(event: FocusEvent) {
      focused = nodeAt(event.target);
      graph.dataset.skipArrival = 'true';
      update();
    }
    function focusOut(event: FocusEvent) { focused = nodeAt(event.relatedTarget); update(); }
    update();
    graph.addEventListener('pointerover', pointerOver);
    graph.addEventListener('pointerleave', pointerLeave);
    graph.addEventListener('focusin', focusIn);
    graph.addEventListener('focusout', focusOut);
    return () => {
      graph.removeEventListener('pointerover', pointerOver);
      graph.removeEventListener('pointerleave', pointerLeave);
      graph.removeEventListener('focusin', focusIn);
      graph.removeEventListener('focusout', focusOut);
      for (const id of highlighted) for (const edge of edges.get(id) ?? []) edge.removeAttribute('data-highlighted');
    };
  }, [ref, focusedId, branches]);
}
