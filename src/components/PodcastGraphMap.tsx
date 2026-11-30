"use client";

import { animate, mix } from "motion";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { GraphNode } from "@/lib/podcasts/graph";

const slots = [[21, 18], [79, 18], [21, 50], [79, 50], [21, 82], [79, 82]] as const;
export const graphNeighborLimit = slots.length;
type Mark = { node: GraphNode; x: number; y: number; opacity: number };
type Link = { source: string; target: string; opacity: number };
type Frame = { marks: Map<string, Mark>; links: Map<string, Link> };

function layout(focus: GraphNode, neighbors: GraphNode[]): Frame {
  const marks = new Map([[focus.id, { node: focus, x: 50, y: 50, opacity: 1 }]]);
  const links = new Map<string, Link>();
  neighbors.forEach((node, index) => {
    const [x, y] = slots[index];
    marks.set(node.id, { node, x, y, opacity: 1 });
    // Keep the same visual edge when navigation reverses its direction.
    const key = JSON.stringify([focus.id, node.id].sort());
    links.set(key, { source: focus.id, target: node.id, opacity: 1 });
  });
  return { marks, links };
}

function transition(from: Frame, to: Frame) {
  const marks = [...new Set([...to.marks.keys(), ...from.marks.keys()])].map((id) => {
    const before = from.marks.get(id);
    const after = to.marks.get(id);
    // New neighbors emerge near their destination, leaving the center legible.
    const start = before ?? { ...after!, x: mix(50, after!.x, 0.8), y: mix(50, after!.y, 0.8), opacity: 0 };
    const end = after ?? { ...start, opacity: 0 };
    return { id, start, end };
  });
  const links = [...new Set([...to.links.keys(), ...from.links.keys()])].map((id) => ({
    id, link: to.links.get(id) ?? from.links.get(id)!, start: from.links.get(id)?.opacity ?? 0, end: to.links.get(id)?.opacity ?? 0,
  }));
  return (progress: number): Frame => ({
    marks: new Map(marks.map(({ id, start, end }) => [id, { node: end.node,
      x: mix(start.x, end.x, progress), y: mix(start.y, end.y, progress), opacity: mix(start.opacity, end.opacity, progress),
    }])),
    links: new Map(links.map(({ id, link, start, end }) => [id, { ...link, opacity: mix(start, end, progress) }])),
  });
}

export function PodcastGraphMap({ focus, neighbors, role, heading, select, icon }: {
  focus: GraphNode; neighbors: GraphNode[]; role: string; heading: Ref<HTMLHeadingElement>;
  select: (node: GraphNode) => void; icon: (node: GraphNode, size: number) => ReactNode;
}) {
  const target = useMemo(() => layout(focus, neighbors), [focus, neighbors]);
  const [frame, setFrame] = useState(target);
  const current = useRef(target);

  useLayoutEffect(() => {
    if (current.current === target) return;
    const paint = (next: Frame) => { current.current = next; setFrame(next); };
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches) { paint(target); return; }
    const interpolate = transition(current.current, target);
    paint(interpolate(0));
    const animation = animate(0, 1, { duration: 0.34, ease: [0.22, 0.8, 0.25, 1],
      onUpdate: (progress) => paint(interpolate(progress)), onComplete: () => paint(target),
    });
    const reduce = () => { if (preference.matches) { animation.stop(); paint(target); } };
    preference.addEventListener("change", reduce);
    return () => { animation.stop(); preference.removeEventListener("change", reduce); };
  }, [target]);

  return <div id="podcast-network" className="graph-network" role="group" aria-label="Direct connections">
    <svg className="graph-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {[...frame.links].map(([id, link]) => {
        const a = frame.marks.get(link.source)!;
        const b = frame.marks.get(link.target)!;
        return <line key={id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} opacity={link.opacity} vectorEffect="non-scaling-stroke"/>;
      })}
    </svg>
    {[...frame.marks].map(([id, { node, x, y, opacity }]) =>
      <div className="graph-position" key={id} data-focused={id === focus.id} inert={!target.marks.has(id)}
        style={{ transform: `translate(${x}%, ${y}%)`, opacity }}>
        {id === focus.id ? <div className="graph-focus" data-kind={node.kind}>
          {icon(node, 19)}<div><h3 ref={heading} tabIndex={-1} title={node.label}>{node.label}</h3><small>{role}</small></div>
        </div> : <button className="graph-map-node" type="button" data-kind={node.kind} title={node.label} onClick={() => select(node)}>
          {icon(node, 15)}<span>{node.label}</span>
        </button>}
      </div>)}
  </div>;
}
