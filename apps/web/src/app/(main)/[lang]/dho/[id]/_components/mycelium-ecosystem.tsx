'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import useSWR from 'swr';
import * as d3 from 'd3';
import { useAccessTokenReady } from '@hypha-platform/authentication';
import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  type Person,
  type Space,
} from '@hypha-platform/core/client';
import {
  getAgentAvatarInitials,
  useFilterSpacesListWithDiscoverability,
  useMobilizedAiAgents,
  usePersonMemberSpaces,
  useOpenSpacePublicChat,
  useTransfers,
  type TransferWithEntity,
} from '@hypha-platform/epics';
import { cn } from '@hypha-platform/ui-utils';

import { useMembers } from '@web/hooks/use-members';

import type { VisibleSpace } from './types';
import './mycelium-ecosystem.css';

export type MyceliumHierarchyNode = {
  name: string;
  logoUrl?: string | null;
  id: number;
  slug?: string;
  children?: MyceliumHierarchyNode[];
};

type SpaceNode = {
  id: number;
  name: string;
  slug?: string;
  logoUrl?: string | null;
  children: SpaceNode[];
};

type Role = 'parent' | 'focus' | 'child' | 'deeper';

type PlacedNode = {
  id: number;
  name: string;
  slug?: string;
  logoUrl?: string | null;
  x: number;
  y: number;
  r: number;
  role: Role;
  hasHiddenChildren: boolean;
  /** Person-centred zoom: the hub is a member, not a space. */
  kind?: 'space' | 'person';
  initials?: string;
};

type PlacedLink = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bend: number;
};

type PersonFocus = {
  id: number;
  slug: string;
  label: string;
  imageUrl?: string | null;
  initials: string;
  address?: string | null;
};

type OutsideSpace = {
  id: number;
  slug: string;
  name: string;
  logoUrl?: string | null;
};

const MAX_FLOWS = 8;
/** Avatar diameter plus a little air, so member chips do not stack. */
const CHIP_SEP = 26;
/** Synthetic node id for the person hub in a member zoom. */
const PERSON_FOCUS_NODE_ID = -1;

function toSpaceNode(node: MyceliumHierarchyNode): SpaceNode {
  return {
    id: node.id,
    name: node.name,
    slug: node.slug,
    logoUrl: node.logoUrl,
    children: (node.children ?? []).map(toSpaceNode),
  };
}

function findNode(node: SpaceNode, id: number): SpaceNode | null {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function findByTitle(node: SpaceNode, title: string): SpaceNode | null {
  if (node.name.trim().toLowerCase() === title.trim().toLowerCase()) {
    return node;
  }
  for (const child of node.children) {
    const found = findByTitle(child, title);
    if (found) return found;
  }
  return null;
}

function pathTo(node: SpaceNode, id: number): SpaceNode[] | null {
  if (node.id === id) return [node];
  for (const child of node.children) {
    const path = pathTo(child, id);
    if (path) return [node, ...path];
  }
  return null;
}

function prune(node: SpaceNode, depth: number): SpaceNode {
  if (depth <= 0) return { ...node, children: [] };
  return {
    ...node,
    children: node.children.map((child) => prune(child, depth - 1)),
  };
}

function shorten(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  trimStart: number,
  trimEnd: number,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x1: x1 + (dx / len) * trimStart,
    y1: y1 + (dy / len) * trimStart,
    x2: x2 - (dx / len) * trimEnd,
    y2: y2 - (dy / len) * trimEnd,
  };
}

function arrowHead(x1: number, y1: number, x2: number, y2: number) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = 12;
  const spread = 0.42;
  const leftX = x2 - Math.cos(angle - spread) * size;
  const leftY = y2 - Math.sin(angle - spread) * size;
  const rightX = x2 - Math.cos(angle + spread) * size;
  const rightY = y2 - Math.sin(angle + spread) * size;
  return `M${x2} ${y2} L${leftX} ${leftY} L${rightX} ${rightY} Z`;
}

/** Filled arrow sitting on the curve, pointing from the start toward the end. */
function arrowOnCurve(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend: number,
) {
  const control = curveControl(x1, y1, x2, y2, bend);
  const t = 0.68;
  const u = 1 - t;
  const x = u * u * x1 + 2 * u * t * control.x + t * t * x2;
  const y = u * u * y1 + 2 * u * t * control.y + t * t * y2;
  const dx = 2 * u * (control.x - x1) + 2 * t * (x2 - control.x);
  const dy = 2 * u * (control.y - y1) + 2 * t * (y2 - control.y);
  const len = Math.hypot(dx, dy) || 1;
  return arrowHead(x - dx / len, y - dy / len, x, y);
}

/**
 * Height the diagram pane needs so the radial layout (nodes + outward labels)
 * is not clipped. Driven by ring density / depth, not by a fixed CSS box.
 */
function estimateFrameHeight({
  tree,
  focusId,
  width,
  memberHint = 0,
}: {
  tree: SpaceNode;
  focusId: number;
  width: number;
  /** Rough count of member/agent chips around the focus hub. */
  memberHint?: number;
}): number {
  const focus = findNode(tree, focusId) ?? tree;
  const ancestry = pathTo(tree, focus.id) ?? [focus];
  const parent = ancestry.length > 1 ? ancestry[ancestry.length - 2] : null;
  const childCount = focus.children.length;
  const siblingCount = parent ? Math.max(0, parent.children.length - 1) : 0;
  const grandchildCount = focus.children.reduce(
    (sum, child) => sum + child.children.length,
    0,
  );
  const ringCount = parent
    ? 1 + siblingCount + childCount
    : Math.max(childCount, 1);
  const showDeeper = grandchildCount > 0 && childCount > 0 && childCount <= 12;
  const slot = 72;
  const baseRadius = Math.max(110, (ringCount * slot) / (Math.PI * 2));
  const reach = baseRadius * (showDeeper ? 1.7 : 1.28);
  const labelPad = 96;
  const memberPad =
    memberHint > 0 ? Math.min(96, 28 + Math.ceil(memberHint / 4) * 22) : 0;
  const content = reach * 2 + labelPad + memberPad;
  // Stay usable on narrow panes; grow for dense ecosystems; cap extremes.
  const floor = Math.max(320, Math.min(width * 0.85, 420));
  return Math.round(Math.min(820, Math.max(floor, content)));
}

/**
 * Overview rail only. Flows shares {@link estimateFrameHeight} on the main
 * tile, which is tall enough for the structure ring and its members. The
 * rail counterparties sit on a fixed ring, so the pane only needs that ring
 * plus the label under the lowest node.
 */
function estimateFlowsRailHeight(width: number): number {
  const pad = 112;
  const ringFromWidth = Math.max(108, width * 0.34);
  const height = ringFromWidth * 2 + pad;
  // flowView draws dist = max(108, min(width, height) * 0.34). When the
  // width-based pane would be shorter than the rail, the ring is taken from
  // the height instead. 350 is the fixed point of height = 2 * (height * 0.34) + pad.
  if (height >= width) return Math.round(height);
  return Math.round(pad / 0.32);
}

/**
 * Pane box. Width always comes from the element. When the diagram sits in a
 * fixed stage, height is the room from this pane to the bottom of that stage
 * — measured on the stage, not on this pane, so a tall drawing cannot report
 * its own overflow as the slot it should fit.
 */
function usePaneBox(fitParent: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 480, height: 0, slotted: false });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const apply = () => {
      const width = Math.max(240, Math.round(node.clientWidth));
      const stage = node.closest('[data-mycelium-stage]');
      const slotted =
        fitParent &&
        stage instanceof HTMLElement &&
        stage.style.height.endsWith('px');
      let height = 0;
      if (slotted && stage instanceof HTMLElement) {
        const section = node.parentElement;
        const sectionStyle =
          section instanceof HTMLElement ? getComputedStyle(section) : null;
        const paddingBottom = sectionStyle
          ? Number.parseFloat(sectionStyle.paddingBottom)
          : 0;
        const borderBottom = sectionStyle
          ? Number.parseFloat(sectionStyle.borderBottomWidth)
          : 0;
        const tail =
          (Number.isFinite(paddingBottom) ? paddingBottom : 0) +
          (Number.isFinite(borderBottom) ? borderBottom : 0);
        const top =
          node.getBoundingClientRect().top - stage.getBoundingClientRect().top;
        height = Math.max(
          0,
          Math.min(
            stage.clientHeight,
            Math.round(stage.clientHeight - top - tail),
          ),
        );
      }
      setBox((current) => {
        if (
          current.slotted === slotted &&
          current.width === width &&
          Math.abs(current.height - height) <= 2
        ) {
          return current;
        }
        return { width, height, slotted };
      });
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    const stage = node.closest('[data-mycelium-stage]');
    if (stage instanceof HTMLElement) observer.observe(stage);
    return () => observer.disconnect();
  }, [fitParent]);
  return { ref, ...box };
}

function curveControl(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend: number,
) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: mx + (-dy / len) * bend,
    y: my + (dx / len) * bend,
  };
}

function hyphaPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend: number,
) {
  const control = curveControl(x1, y1, x2, y2, bend);
  return `M${x1},${y1} Q${control.x},${control.y} ${x2},${y2}`;
}

/** A rail-width pane. Wide ecosystem views keep the roomier ring. */
const NARROW_PANE = 440;

function paneGeometry(width: number, height: number) {
  const roomX = width / 2;
  const roomY = height / 2;
  const narrow = width < NARROW_PANE;
  const labelPadX = narrow ? 28 : roomX > 180 ? 78 : 40;
  const labelPadY = narrow ? 22 : roomY > 150 ? 36 : 22;
  const minDim = Math.max(160, Math.min(width, height) - labelPadY * 2);
  const nodeScale = narrow
    ? Math.min(1, Math.max(0.72, Math.min(width, height) / 480))
    : Math.min(1.35, Math.max(0.85, minDim / 420));
  const spanX = Math.max(64, roomX - labelPadX);
  const spanY = Math.max(64, roomY - labelPadY);
  const reach = Math.min(spanX, spanY);
  return {
    narrow,
    nodeScale,
    // The rail uses the ellipse so a narrow pane is not a tight cluster.
    // The main tile stays on a circle, which leaves the label pad intact.
    reachX: narrow ? spanX : reach,
    reachY: narrow ? spanY : reach,
    reach,
    // Wide panes reserve a full name beside each node. A narrow pane spends
    // that margin on the ring, or the nodes collapse into the middle.
    insetX: narrow ? 6 : 72,
    insetY: narrow ? 14 : 36,
  };
}

function fitLabel(name: string, maxPx: number) {
  const chars = Math.max(4, Math.floor(Math.max(28, maxPx) / 6.2));
  if (name.length <= chars) return name;
  return `${name.slice(0, chars - 1).trimEnd()}…`;
}

type NarrowLabel = {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  text: string;
};

function labelSpan(label: {
  x: number;
  y: number;
  anchor: NarrowLabel['anchor'];
  w: number;
}) {
  const left =
    label.anchor === 'end'
      ? label.x - label.w
      : label.anchor === 'start'
      ? label.x
      : label.x - label.w / 2;
  return {
    left,
    right: left + label.w,
    top: label.y - 11,
    bottom: label.y + 3,
  };
}

/**
 * Rail structure names. Wide panes keep the outward ring labels. Here each
 * name stays in the gap between its node and the pane edge, and the
 * bottom-left corner stays clear for the "Individuals +N" caption.
 */
function placeNarrowStructureLabels(
  nodes: PlacedNode[],
  width: number,
  height: number,
  focus: { x: number; y: number; r: number } | undefined,
  reserveCaption: boolean,
): Map<number, NarrowLabel> {
  const hubX = focus?.x ?? width / 2;
  const hubY = focus?.y ?? height / 2;
  const hubR = focus?.r ?? 36;
  const captionTop = reserveCaption ? height - 26 : height - 4;
  const placed: Array<NarrowLabel & { id: number; w: number }> = [];

  for (const node of nodes) {
    if (node.role === 'focus') {
      const text = fitLabel(node.name, Math.min(width - 24, 168));
      placed.push({
        id: node.id,
        x: node.x,
        y: Math.min(captionTop - 2, node.y + node.r + 16),
        anchor: 'middle',
        w: Math.min(168, text.length * 6.2),
        text,
      });
      continue;
    }
    const dx = node.x - hubX;
    const dy = node.y - hubY;
    const towardEnd = dx > 0;
    const anchor: NarrowLabel['anchor'] = towardEnd ? 'end' : 'start';
    const x = towardEnd ? width - 8 : 8;
    let y = dy >= 0 ? node.y + node.r + 13 : node.y - node.r - 3;
    const hubEdge = towardEnd ? hubX + hubR + 8 : hubX - hubR - 8;
    const maxPx = Math.max(36, Math.abs(x - hubEdge) - node.r);
    const text = fitLabel(node.name, maxPx);
    const w = Math.min(maxPx, text.length * 6.2);
    const left = anchor === 'end' ? x - w : x;
    if (reserveCaption && y > captionTop && left < 156) {
      y = node.y - node.r - 3;
    }
    placed.push({ id: node.id, x, y, anchor, w, text });
  }

  for (let pass = 0; pass < 10; pass += 1) {
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i];
        const b = placed[j];
        if (!a || !b) continue;
        const boxA = labelSpan(a);
        const boxB = labelSpan(b);
        const xOverlap =
          Math.min(boxA.right, boxB.right) - Math.max(boxA.left, boxB.left);
        const yOverlap =
          Math.min(boxA.bottom, boxB.bottom) - Math.max(boxA.top, boxB.top);
        if (xOverlap <= 2 || yOverlap <= 0) continue;
        const shift = (yOverlap + 2) / 2;
        if (a.y <= b.y) {
          a.y -= shift;
          b.y += shift;
        } else {
          a.y += shift;
          b.y -= shift;
        }
      }
    }
    for (const label of placed) {
      label.y = Math.min(captionTop - 2, Math.max(14, label.y));
      if (!reserveCaption) continue;
      const box = labelSpan(label);
      if (box.left < 156 && box.bottom > captionTop) {
        label.y = captionTop - 4;
      }
    }
  }

  return new Map(
    placed.map((label) => [
      label.id,
      { x: label.x, y: label.y, anchor: label.anchor, text: label.text },
    ]),
  );
}

/** Rail member faces. Spread any that landed on each other, and hide the rest. */
function settleNarrowMemberChips<
  T extends { key: string; x: number; y: number },
>(chips: T[], nodes: PlacedNode[], width: number, height: number) {
  const next = chips.map((chip) => ({ ...chip }));
  const captionTop = height - 28;
  for (let pass = 0; pass < 12; pass += 1) {
    for (let i = 0; i < next.length; i += 1) {
      for (let j = i + 1; j < next.length; j += 1) {
        const a = next[i];
        const b = next[j];
        if (!a || !b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= CHIP_SEP) continue;
        if (dist < 0.01) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const push = (CHIP_SEP - dist) / 2;
        a.x -= (dx / dist) * push;
        a.y -= (dy / dist) * push;
        b.x += (dx / dist) * push;
        b.y += (dy / dist) * push;
      }
    }
    for (const chip of next) {
      for (const node of nodes) {
        let dx = chip.x - node.x;
        let dy = chip.y - node.y;
        let dist = Math.hypot(dx, dy);
        const min = node.r + 16;
        if (dist >= min) continue;
        if (dist < 0.01) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        chip.x = node.x + (dx / dist) * min;
        chip.y = node.y + (dy / dist) * min;
      }
      chip.x = Math.min(width - 14, Math.max(14, chip.x));
      chip.y = Math.min(height - 14, Math.max(14, chip.y));
      if (chip.y > captionTop && chip.x < 156) chip.y = captionTop;
    }
  }
  const kept: T[] = [];
  let droppedPeople = 0;
  let droppedSpaces = 0;
  let droppedAgents = 0;
  for (const chip of next) {
    const hitsChip = kept.some(
      (other) =>
        Math.hypot(other.x - chip.x, other.y - chip.y) < CHIP_SEP - 0.5,
    );
    const hitsNode = nodes.some(
      (node) => Math.hypot(node.x - chip.x, node.y - chip.y) < node.r + 14,
    );
    const hitsCaption = chip.y > captionTop - 8 && chip.x < 156;
    if (hitsChip || hitsNode || hitsCaption) {
      if (chip.key.startsWith('person-')) droppedPeople += 1;
      else if (chip.key.startsWith('space-')) droppedSpaces += 1;
      else droppedAgents += 1;
      continue;
    }
    kept.push(chip);
  }
  return { kept, droppedPeople, droppedSpaces, droppedAgents };
}

function separateNodes(
  nodes: PlacedNode[],
  width: number,
  height: number,
  insets?: { x: number; y: number },
) {
  for (let pass = 0; pass < 28; pass += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        if (!a || !b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        const min = a.r + b.r + 20;
        if (dist >= min) continue;
        if (dist < 0.01) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const push = (min - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        const aFixed = a.role === 'focus';
        const bFixed = b.role === 'focus';
        if (!aFixed) {
          a.x -= ux * (bFixed ? push * 2 : push);
          a.y -= uy * (bFixed ? push * 2 : push);
        }
        if (!bFixed) {
          b.x += ux * (aFixed ? push * 2 : push);
          b.y += uy * (aFixed ? push * 2 : push);
        }
      }
    }
    for (const node of nodes) {
      if (node.role === 'focus') continue;
      // Leave room for outward name labels past the node edge.
      const marginX = node.r + (insets?.x ?? 72);
      const marginY = node.r + (insets?.y ?? 36);
      node.x = Math.min(width - marginX, Math.max(marginX, node.x));
      node.y = Math.min(height - marginY, Math.max(marginY, node.y));
    }
  }
}

function retargetLinks(nodes: PlacedNode[], links: PlacedLink[]): PlacedLink[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const focus = nodes.find((node) => node.role === 'focus');
  return links.flatMap((link) => {
    const sourceId = link.id.startsWith('parent-')
      ? focus?.id
      : Number(link.id.split('-')[0]);
    const targetId = link.id.startsWith('parent-')
      ? Number(link.id.slice('parent-'.length))
      : Number(link.id.split('-')[1]);
    const source = sourceId != null ? byId.get(sourceId) : undefined;
    const target = targetId != null ? byId.get(targetId) : undefined;
    if (!source || !target) return [];
    return [
      {
        id: link.id,
        ...shorten(
          source.x,
          source.y,
          target.x,
          target.y,
          source.r + 2,
          target.r + 2,
        ),
        bend: link.bend,
      },
    ];
  });
}

function clearTop(angles: number[]) {
  if (angles.length === 0) return 0;
  const sorted = [...angles].sort((left, right) => left - right);
  let bestGap = 0;
  let bestMid = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const start = sorted[index];
    const end = sorted[index + 1];
    if (start == null) continue;
    const next = end == null ? (sorted[0] ?? 0) + Math.PI * 2 : end;
    const gap = next - start;
    if (gap > bestGap) {
      bestGap = gap;
      bestMid = start + gap / 2;
    }
  }
  return -Math.PI / 2 - bestMid;
}

function layoutField(
  tree: SpaceNode,
  focusId: number,
  width: number,
  height: number,
): { nodes: PlacedNode[]; links: PlacedLink[] } {
  const focus = findNode(tree, focusId) ?? tree;
  const path = pathTo(tree, focus.id) ?? [focus];
  const parent = path.length > 1 ? path[path.length - 2] : null;
  const cx = width / 2;
  const cy = height / 2;
  // Room outside the ring so a name can sit beside its node instead of on it.
  const geo = paneGeometry(width, height);
  const { nodeScale, reach, reachX, reachY } = geo;
  if (parent) {
    const placed = layoutNeighborhood({
      tree,
      focus,
      parent,
      cx,
      cy,
      reach,
      reachX,
      reachY,
      nodeScale,
    });
    separateNodes(placed.nodes, width, height, {
      x: geo.insetX,
      y: geo.insetY,
    });
    return {
      nodes: placed.nodes,
      links: retargetLinks(placed.nodes, placed.links),
    };
  }
  const focusR = Math.round(36 * nodeScale);
  const childR = Math.round(24 * nodeScale);
  const slot = childR * 2 + 36;
  const innerRadius = focusR + childR + 48;
  const innerCapacity = Math.max(
    1,
    Math.floor((Math.PI * 2 * Math.min(innerRadius, reach)) / slot),
  );
  const grandchildCount = focus.children.reduce(
    (sum, child) => sum + child.children.length,
    0,
  );
  const showDeeper =
    grandchildCount > 0 &&
    focus.children.length > 0 &&
    focus.children.length <= innerCapacity &&
    reach - innerRadius >= childR + 32;
  const visible = prune(focus, showDeeper ? 2 : 1);
  const root = d3.hierarchy(visible);
  const laid = d3
    .tree<SpaceNode>()
    .size([Math.PI * 2, reach])
    .separation((left, right) => (left.parent === right.parent ? 1.15 : 2.1))(
    root,
  );

  const childAngles = laid
    .descendants()
    .filter((node) => node.depth === 1)
    .map((node) => node.x ?? 0);
  // Rotate so the largest open arc is at the top (parent band / label room).
  const rotation = clearTop(childAngles);
  const maxDepth = laid.height;
  const point = (node: d3.HierarchyPointNode<SpaceNode>) => {
    const angle = (node.x ?? 0) + rotation - Math.PI / 2;
    const depth = node.depth;
    const dist =
      depth <= 0
        ? 0
        : !showDeeper || maxDepth <= 1
        ? reach
        : innerRadius +
          ((depth - 1) / Math.max(1, maxDepth - 1)) * (reach - innerRadius);
    const unit = reach > 0 ? dist / reach : 0;
    return {
      x: cx + Math.cos(angle) * reachX * unit,
      y: cy + Math.sin(angle) * reachY * unit,
    };
  };

  const radiusFor = (depth: number) =>
    Math.round((depth === 0 ? 36 : depth === 1 ? 24 : 15) * nodeScale);

  const nodes: PlacedNode[] = laid.descendants().map((node) => {
    const at = node.depth === 0 ? { x: cx, y: cy } : point(node);
    const original = findNode(tree, node.data.id);
    const shownChildren = node.children?.length ?? 0;
    return {
      id: node.data.id,
      name: node.data.name,
      slug: node.data.slug,
      logoUrl: node.data.logoUrl,
      x: at.x,
      y: at.y,
      r: radiusFor(node.depth),
      role: node.depth === 0 ? 'focus' : node.depth === 1 ? 'child' : 'deeper',
      hasHiddenChildren:
        (original?.children.length ?? 0) > 0 && shownChildren === 0,
    };
  });

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const links: PlacedLink[] = [];
  laid.links().forEach((link, index) => {
    const source = byId.get(link.source.data.id);
    const target = byId.get(link.target.data.id);
    if (!source || !target) return;
    const ends = shorten(
      source.x,
      source.y,
      target.x,
      target.y,
      source.r,
      target.r,
    );
    links.push({
      id: `${source.id}-${target.id}`,
      ...ends,
      bend: index % 2 === 0 ? 14 : -14,
    });
  });

  separateNodes(nodes, width, height, { x: geo.insetX, y: geo.insetY });
  return { nodes, links: retargetLinks(nodes, links) };
}

/**
 * Nested space: the focus sits in the middle, like the root diagram.
 * Parent, siblings, and children share one ring, with a gap up-left for members.
 */
function layoutNeighborhood({
  tree,
  focus,
  parent,
  cx,
  cy,
  reach,
  reachX = reach,
  reachY = reach,
  nodeScale,
}: {
  tree: SpaceNode;
  focus: SpaceNode;
  parent: SpaceNode;
  cx: number;
  cy: number;
  reach: number;
  reachX?: number;
  reachY?: number;
  nodeScale: number;
}): { nodes: PlacedNode[]; links: PlacedLink[] } {
  const focusR = Math.round(36 * nodeScale);
  const satelliteR = Math.round(24 * nodeScale);
  const children = prune(focus, 1).children;
  const siblings = (findNode(tree, parent.id)?.children ?? []).filter(
    (child) => child.id !== focus.id,
  );
  const satellites: Array<{
    node: SpaceNode;
    role: Role;
    hidden: boolean;
  }> = [
    { node: parent, role: 'parent', hidden: false },
    ...siblings.map((node) => ({
      node,
      role: 'child' as const,
      hidden: node.children.length > 0,
    })),
    ...children.map((node) => ({
      node,
      role: 'child' as const,
      hidden: node.children.length > 0,
    })),
  ];

  // Up-left, clear of the name that hangs under the focus.
  const gapCenter = -Math.PI * 0.72;
  const gapSize = Math.PI * 0.95;
  const span = Math.PI * 2 - gapSize;
  const edge = gapCenter + gapSize / 2;

  const nodes: PlacedNode[] = [
    {
      id: focus.id,
      name: focus.name,
      slug: focus.slug,
      logoUrl: focus.logoUrl,
      x: cx,
      y: cy,
      r: focusR,
      role: 'focus',
      hasHiddenChildren: false,
    },
  ];
  const links: PlacedLink[] = [];

  satellites.forEach((satellite, index) => {
    const angle =
      satellites.length <= 1
        ? gapCenter + Math.PI
        : edge + (span * index) / (satellites.length - 1);
    const at = {
      x: cx + Math.cos(angle) * reachX,
      y: cy + Math.sin(angle) * reachY,
    };
    const radius = satellite.role === 'parent' ? satelliteR + 2 : satelliteR;
    nodes.push({
      id: satellite.node.id,
      name: satellite.node.name,
      slug: satellite.node.slug,
      logoUrl: satellite.node.logoUrl,
      x: at.x,
      y: at.y,
      r: radius,
      role: satellite.role,
      hasHiddenChildren: satellite.hidden,
    });
    const ends = shorten(cx, cy, at.x, at.y, focusR, radius);
    links.push({
      id:
        satellite.role === 'parent'
          ? `parent-${satellite.node.id}`
          : `${focus.id}-${satellite.node.id}`,
      ...ends,
      bend: index % 2 === 0 ? 12 : -12,
    });
  });

  return { nodes, links };
}

function personLabel(person: Person, fallback: string) {
  return (
    [person.name, person.surname].filter(Boolean).join(' ').trim() ||
    person.nickname?.trim() ||
    person.slug?.trim() ||
    fallback
  );
}

/** Member zoom: person in the centre, every space they belong to on a ring. */
function layoutPersonField(
  person: PersonFocus,
  spaces: Array<{
    id: number;
    name: string;
    slug?: string;
    logoUrl?: string | null;
  }>,
  width: number,
  height: number,
  hubOverride?: { id: number; kind: 'space' | 'person' },
): { nodes: PlacedNode[]; links: PlacedLink[] } {
  const cx = width / 2;
  const cy = height / 2;
  const geo = paneGeometry(width, height);
  const { nodeScale, reachX, reachY } = geo;
  const maxReach = geo.reach;
  const focusR = Math.round(36 * nodeScale);
  const childR = Math.round(24 * nodeScale);
  const hub: PlacedNode = {
    id: hubOverride?.id ?? PERSON_FOCUS_NODE_ID,
    name: person.label,
    logoUrl: person.imageUrl,
    x: cx,
    y: cy,
    r: focusR,
    role: 'focus',
    hasHiddenChildren: false,
    kind: hubOverride?.kind ?? 'person',
    initials: person.initials,
  };
  if (spaces.length === 0) {
    return { nodes: [hub], links: [] };
  }
  const slot = childR * 2 + 36;
  const ringRadius = Math.min(
    maxReach,
    Math.max(focusR + childR + 48, (spaces.length * slot) / (Math.PI * 2)),
  );
  const angles = spaces.map(
    (_, index) => -Math.PI / 2 + (index * Math.PI * 2) / spaces.length,
  );
  const rotation = clearTop(angles);
  const nodes: PlacedNode[] = [hub];
  spaces.forEach((space, index) => {
    const angle = (angles[index] ?? 0) + rotation;
    nodes.push({
      id: space.id,
      name: space.name,
      slug: space.slug,
      logoUrl: space.logoUrl,
      x: cx + Math.cos(angle) * reachX * (ringRadius / Math.max(geo.reach, 1)),
      y: cy + Math.sin(angle) * reachY * (ringRadius / Math.max(geo.reach, 1)),
      r: childR,
      role: 'child',
      hasHiddenChildren: false,
      kind: 'space',
    });
  });
  separateNodes(nodes, width, height, { x: geo.insetX, y: geo.insetY });
  const hubNode = nodes[0] ?? hub;
  const links: PlacedLink[] = nodes.slice(1).map((node, index) => ({
    id: `member-space-${node.id}`,
    ...shorten(hubNode.x, hubNode.y, node.x, node.y, hubNode.r, node.r),
    bend: index % 2 === 0 ? 12 : -12,
  }));
  return { nodes, links };
}

function flowEndLabel(transfer: TransferWithEntity) {
  const spaceTitle = transfer.space?.title?.trim();
  if (spaceTitle) return spaceTitle;
  const person = [transfer.person?.name, transfer.person?.surname]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (person) return person;
  const raw = transfer.direction === 'outgoing' ? transfer.to : transfer.from;
  if (raw.length > 12) return `${raw.slice(0, 6)}…${raw.slice(-4)}`;
  return raw;
}

function arcSlots(count: number, center: number, spread: number) {
  if (count <= 1) return [center];
  const start = center - spread / 2;
  return Array.from(
    { length: count },
    (_, index) => start + (spread * index) / (count - 1),
  );
}

/** Fill an open arc with as many chips as fit, one ring at a time. */
function packArc(
  count: number,
  center: number,
  spread: number,
  inner: number,
  outer: number,
) {
  const rings: Array<{ radius: number; angles: number[] }> = [];
  let left = count;
  let radius = inner;
  const limit = Math.max(inner, outer);
  while (left > 0 && radius <= limit + 0.5) {
    const arc = Math.max(CHIP_SEP, spread * radius);
    const fit = Math.max(1, Math.floor(arc / CHIP_SEP));
    const n = Math.min(left, fit);
    const used = n <= 1 ? 0 : Math.min(spread, ((n - 1) * CHIP_SEP) / radius);
    rings.push({ radius, angles: arcSlots(n, center, used) });
    left -= n;
    radius += CHIP_SEP;
  }
  return { rings, hidden: left };
}

export function MyceliumEcosystem({
  data,
  currentSpaceId,
  ariaLabel,
  onVisibleSpacesChange,
  className,
  corner,
  stacked = false,
  fitParent = false,
}: {
  data: MyceliumHierarchyNode;
  currentSpaceId?: number;
  ariaLabel: string;
  onVisibleSpacesChange?: (spaces: VisibleSpace[]) => void;
  className?: string;
  /** Visit and add, in the top-right corner of each lens. */
  corner?: () => ReactNode;
  /** One column of structure + flows panes (space overview). */
  stacked?: boolean;
  /** Fill a fixed-height stage so the rings stop above the page footer. */
  fitParent?: boolean;
}) {
  const t = useTranslations('SelectNavigationAction');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const { getAccessToken, accessTokenReady } = useAccessTokenReady();
  const clipPrefix = useId().replace(/:/g, '');
  const tree = useMemo(() => toSpaceNode(data), [data]);
  const [focusId, setFocusId] = useState(currentSpaceId ?? data.id);
  const [personFocus, setPersonFocus] = useState<PersonFocus | null>(null);
  const [outsideSpace, setOutsideSpace] = useState<OutsideSpace | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [zoomKey, setZoomKey] = useState(0);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  /** Counterparty key in the Flows lens — amount labels only show for this peer. */
  const [hoveredFlowKey, setHoveredFlowKey] = useState<string | null>(null);

  useEffect(() => {
    if (currentSpaceId != null) {
      setFocusId(currentSpaceId);
      setPersonFocus(null);
      setOutsideSpace(null);
    }
  }, [currentSpaceId]);

  const focus = findNode(tree, focusId) ?? tree;
  const path = pathTo(tree, focus.id) ?? [focus];
  const membersSlug = outsideSpace?.slug ?? focus.slug;
  const {
    persons,
    spaces: memberSpaces,
    isLoading: membersLoading,
  } = useMembers({
    spaceSlug: membersSlug,
    paginationDisabled: true,
  });
  const agents = useMobilizedAiAgents(membersSlug);

  const { data: personSpaces = [], isLoading: personSpacesLoading } = useSWR<
    Space[]
  >(
    personFocus?.slug && accessTokenReady
      ? ['mycelium-person-spaces', personFocus.slug]
      : null,
    async ([, slug]: [string, string]) => {
      const token = await getAccessToken();
      if (!token) return [];
      const res = await fetch(
        `/api/v1/people/${encodeURIComponent(slug)}/spaces`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        },
      );
      if (!res.ok) return [];
      const body = (await res.json()) as unknown;
      return Array.isArray(body) ? (body as Space[]) : [];
    },
  );
  const { spaces: chainPersonSpaces, isLoading: chainPersonSpacesLoading } =
    usePersonMemberSpaces({
      personAddress: personFocus?.address?.trim() || null,
      personSlug: personFocus?.slug,
    });
  const memberSpaceList = useMemo(() => {
    const byId = new Map<number, Space>();
    for (const space of [...personSpaces, ...chainPersonSpaces]) {
      if (space?.id == null) continue;
      byId.set(space.id, space);
    }
    return [...byId.values()];
  }, [chainPersonSpaces, personSpaces]);
  const {
    transfers,
    isLoading: flowsLoading,
    error: flowsError,
  } = useTransfers({
    spaceSlug: focus.slug,
    refreshInterval: 0,
  });

  const parentNode = path.length > 1 ? path[path.length - 2] : undefined;

  useEffect(() => {
    onVisibleSpacesChange?.([
      {
        id: focus.id,
        name: focus.name,
        slug: focus.slug,
        logoUrl: focus.logoUrl,
        parentId: parentNode?.id ?? null,
        root: true,
      },
    ]);
  }, [
    focus.id,
    focus.logoUrl,
    focus.name,
    focus.slug,
    onVisibleSpacesChange,
    parentNode?.id,
  ]);

  const people = persons.data ?? [];
  const joinedSpaces = memberSpaces.data ?? [];
  const memberHint = people.length + (agents?.length ?? 0);
  const structureBox = usePaneBox(fitParent);
  const flowsBox = usePaneBox(fitParent);
  const naturalHeight = useMemo(
    () =>
      estimateFrameHeight({
        tree,
        focusId: personFocus || outsideSpace ? tree.id : focus.id,
        width: structureBox.width,
        memberHint: personFocus || outsideSpace ? 0 : memberHint,
      }),
    [focus.id, memberHint, outsideSpace, personFocus, structureBox.width, tree],
  );
  const slottedHeight = (box: { height: number; slotted: boolean }) =>
    box.slotted && box.height >= 64 ? box.height : null;
  const structureSlot = slottedHeight(structureBox);
  const flowsSlot = slottedHeight(flowsBox);
  const structureFrame = useMemo(
    () => ({
      ref: structureBox.ref,
      size: {
        width: structureBox.width,
        height: structureSlot ?? naturalHeight,
      },
    }),
    [naturalHeight, structureBox.ref, structureBox.width, structureSlot],
  );
  const flowsFrame = useMemo(
    () => ({
      ref: flowsBox.ref,
      size: {
        width: flowsBox.width,
        height:
          flowsSlot ??
          (stacked ? estimateFlowsRailHeight(flowsBox.width) : naturalHeight),
      },
    }),
    [flowsBox.ref, flowsBox.width, flowsSlot, naturalHeight, stacked],
  );
  const {
    filteredSpaces: visibleJoinedSpaces,
    isLoading: joinedVisibilityLoading,
  } = useFilterSpacesListWithDiscoverability({
    spaces: joinedSpaces,
    useGeneralState: true,
  });
  const spotlightSpaces = useMemo(() => {
    if (!outsideSpace || joinedVisibilityLoading) return [];
    return visibleJoinedSpaces
      .filter((space) => space.id !== outsideSpace.id && space.slug)
      .map((space) => ({
        id: space.id,
        name: space.title,
        slug: space.slug,
        logoUrl: space.logoUrl,
      }));
  }, [joinedVisibilityLoading, outsideSpace, visibleJoinedSpaces]);

  const {
    filteredSpaces: visiblePersonSpaces,
    isLoading: personVisibilityLoading,
  } = useFilterSpacesListWithDiscoverability({
    spaces: memberSpaceList,
    useGeneralState: true,
  });
  const personSpacesReady =
    !personSpacesLoading &&
    !chainPersonSpacesLoading &&
    !personVisibilityLoading;
  const personSpaceNodes = useMemo(() => {
    if (!personFocus || !personSpacesReady) return [];
    const visibleIds = new Set(visiblePersonSpaces.map((space) => space.id));
    return memberSpaceList.flatMap((space) => {
      if (!space.title) return [];
      const visible = space.web3SpaceId == null || visibleIds.has(space.id);
      if (!visible) return [];
      return [
        {
          id: space.id,
          name: space.title,
          slug: space.slug ?? undefined,
          logoUrl: space.logoUrl,
        },
      ];
    });
  }, [memberSpaceList, personFocus, personSpacesReady, visiblePersonSpaces]);

  const structureField = useMemo(() => {
    if (personFocus) {
      return layoutPersonField(
        personFocus,
        personSpaceNodes,
        structureFrame.size.width,
        structureFrame.size.height,
      );
    }
    if (outsideSpace) {
      return layoutPersonField(
        {
          id: outsideSpace.id,
          slug: outsideSpace.slug,
          label: outsideSpace.name,
          imageUrl: outsideSpace.logoUrl,
          initials: outsideSpace.name.slice(0, 2),
        },
        spotlightSpaces,
        structureFrame.size.width,
        structureFrame.size.height,
        { id: outsideSpace.id, kind: 'space' },
      );
    }
    return layoutField(
      tree,
      focus.id,
      structureFrame.size.width,
      structureFrame.size.height,
    );
  }, [
    focus.id,
    outsideSpace,
    personFocus,
    personSpaceNodes,
    spotlightSpaces,
    structureFrame.size.height,
    structureFrame.size.width,
    tree,
  ]);

  const zoomFrom = (x?: number, y?: number) => {
    const { width, height } = structureFrame.size;
    setZoomOrigin({
      x: x != null && width > 0 ? (x / width) * 100 : 50,
      y: y != null && height > 0 ? (y / height) * 100 : 50,
    });
    setZoomKey((current) => current + 1);
  };

  const openSpaceFromGraph = (spaceId: number) => {
    setPersonFocus(null);
    setOutsideSpace(null);
    setFocusId(spaceId);
  };

  const { openPublicChat } = useOpenSpacePublicChat();

  const focusPerson = (person: PersonFocus, at?: { x: number; y: number }) => {
    zoomFrom(at?.x, at?.y);
    setOutsideSpace(null);
    setPersonFocus(person);
  };

  const activateFlowCounterparty = (
    label: string,
    imageUrl?: string | null,
  ) => {
    const match = findByTitle(tree, label);
    if (match) {
      activateSpace({
        id: match.id,
        slug: match.slug,
        name: match.name,
        logoUrl: match.logoUrl ?? imageUrl,
      });
      return;
    }
    const person = people.find(
      (row) => personLabel(row, t('navigation.unnamedMember')) === label,
    );
    if (!person?.slug) return;
    const personName = personLabel(person, t('navigation.unnamedMember'));
    focusPerson({
      id: person.id,
      slug: person.slug,
      label: personName,
      imageUrl: person.avatarUrl,
      initials: personName.slice(0, 2),
      address: person.address,
    });
  };

  const activateSpace = (
    space: {
      id: number;
      slug?: string;
      name: string;
      logoUrl?: string | null;
    },
    at?: { x: number; y: number },
  ) => {
    zoomFrom(at?.x, at?.y);
    setPersonFocus(null);
    if (findNode(tree, space.id)) {
      setOutsideSpace(null);
      setFocusId(space.id);
    } else if (space.slug) {
      setOutsideSpace({
        id: space.id,
        slug: space.slug,
        name: space.name,
        logoUrl: space.logoUrl,
      });
    }
    if (space.slug) {
      void openPublicChat({ slug: space.slug, title: space.name });
    }
  };
  const flowsField = useMemo(
    () =>
      layoutField(
        tree,
        focus.id,
        flowsFrame.size.width,
        flowsFrame.size.height,
      ),
    [flowsFrame.size.height, flowsFrame.size.width, focus.id, tree],
  );
  const flowsPlacedById = useMemo(
    () => new Map(flowsField.nodes.map((node) => [node.id, node])),
    [flowsField.nodes],
  );
  const structurePlacedById = useMemo(
    () => new Map(structureField.nodes.map((node) => [node.id, node])),
    [structureField.nodes],
  );

  const flows = useMemo(() => {
    const totals = new Map<
      string,
      {
        label: string;
        imageUrl?: string | null;
        legs: Map<string, { symbol: string; out: number; inn: number }>;
      }
    >();
    for (const transfer of transfers) {
      const label = flowEndLabel(transfer);
      const symbol = transfer.symbol || '';
      const key = label.toLowerCase();
      const current = totals.get(key) ?? {
        label,
        imageUrl:
          transfer.space?.avatarUrl || transfer.person?.avatarUrl || null,
        legs: new Map(),
      };
      const leg = current.legs.get(symbol) ?? { symbol, out: 0, inn: 0 };
      const parsed = Number(transfer.value);
      const amount = Number.isFinite(parsed) ? parsed : 0;
      if (transfer.direction === 'outgoing') leg.out += amount;
      else leg.inn += amount;
      current.legs.set(symbol, leg);
      if (!current.imageUrl) {
        current.imageUrl =
          transfer.space?.avatarUrl || transfer.person?.avatarUrl || null;
      }
      totals.set(key, current);
    }
    return [...totals.values()]
      .map((flow) => {
        const legs = [...flow.legs.values()];
        return {
          ...flow,
          out: legs.reduce((sum, leg) => sum + leg.out, 0),
          inn: legs.reduce((sum, leg) => sum + leg.inn, 0),
        };
      })
      .sort((left, right) => right.out + right.inn - (left.out + left.inn))
      .slice(0, MAX_FLOWS);
  }, [transfers]);

  const flowView = useMemo(() => {
    const focusNode = flowsPlacedById.get(focus.id);
    if (!focusNode || flows.length === 0) {
      return {
        nodes: [] as Array<{
          key: string;
          label: string;
          x: number;
          y: number;
          imageUrl?: string | null;
        }>,
        threads: [] as Array<{
          key: string;
          peerKey: string;
          label: string;
          incoming: boolean;
          x: number;
          y: number;
          bend: number;
        }>,
      };
    }
    const dist = Math.max(
      108,
      Math.min(flowsFrame.size.width, flowsFrame.size.height) * 0.34,
    );
    const nodes = flows.map((flow, index) => {
      const angle = -Math.PI / 2 + (Math.PI * 2 * index) / flows.length;
      const match = findByTitle(tree, flow.label);
      return {
        key: flow.label.toLowerCase(),
        label: flow.label,
        x: focusNode.x + Math.cos(angle) * dist,
        y: focusNode.y + Math.sin(angle) * dist,
        imageUrl: flow.imageUrl || match?.logoUrl,
      };
    });
    const describe = (flow: (typeof flows)[number], pick: 'out' | 'inn') =>
      [...flow.legs.values()]
        .filter((leg) => leg[pick] > 0)
        .map((leg) =>
          `${format.number(leg[pick], { maximumFractionDigits: 2 })} ${
            leg.symbol
          }`.trim(),
        )
        .join(' · ');
    const threads = flows.flatMap((flow, index) => {
      const node = nodes[index];
      if (!node) return [];
      const next: Array<{
        key: string;
        peerKey: string;
        label: string;
        incoming: boolean;
        x: number;
        y: number;
        bend: number;
      }> = [];
      const outgoing = describe(flow, 'out');
      const incoming = describe(flow, 'inn');
      if (outgoing) {
        next.push({
          key: `${node.key}-out`,
          peerKey: node.key,
          label: outgoing,
          incoming: false,
          x: node.x,
          y: node.y,
          bend: 18,
        });
      }
      if (incoming) {
        next.push({
          key: `${node.key}-in`,
          peerKey: node.key,
          label: incoming,
          incoming: true,
          x: node.x,
          y: node.y,
          bend: -18,
        });
      }
      return next;
    });
    return { nodes, threads };
  }, [
    flows,
    flowsFrame.size.height,
    flowsFrame.size.width,
    flowsPlacedById,
    focus.id,
    format,
    tree,
  ]);

  const showMembers = !personFocus;
  const structureFocusId = personFocus
    ? PERSON_FOCUS_NODE_ID
    : outsideSpace
    ? outsideSpace.id
    : focus.id;
  const focusNode = structurePlacedById.get(structureFocusId);

  const membershipMarks = useMemo(() => {
    const empty = {
      chips: [] as Array<{
        key: string;
        label: string;
        x: number;
        y: number;
        href?: string;
        focusSpaceId?: number;
        focusPerson?: PersonFocus;
        initials?: string;
        imageUrl?: string | null;
      }>,
      peopleMore: 0,
      spacesMore: 0,
      agentsMore: 0,
    };
    if (!showMembers || !focusNode) return empty;
    const structureNodes = structureField.nodes.filter(
      (node) => node.id !== structureFocusId,
    );
    const spokes = structureNodes
      .map((node) => Math.atan2(node.y - focusNode.y, node.x - focusNode.x))
      .sort((left, right) => left - right);
    let openAngle = -Math.PI * 0.72;
    let openGap = Math.PI;
    if (spokes.length > 0) {
      let bestGap = 0;
      let bestMid = openAngle;
      for (let index = 0; index < spokes.length; index += 1) {
        const start = spokes[index] ?? 0;
        const end = spokes[index + 1] ?? (spokes[0] ?? 0) + Math.PI * 2;
        const gap = end - start;
        const mid = start + gap / 2;
        if (gap > bestGap) {
          bestGap = gap;
          bestMid = mid;
        }
      }
      if (bestGap > 0) {
        openGap = bestGap;
        openAngle = bestMid;
      }
    }
    const spread = Math.min(Math.PI * 0.95, Math.max(0.4, openGap * 0.78));
    const nearest = structureNodes.reduce((min, node) => {
      const clear =
        Math.hypot(node.x - focusNode.x, node.y - focusNode.y) - node.r;
      return Math.min(min, clear);
    }, Infinity);
    const inner = focusNode.r + 34;
    const outer = Number.isFinite(nearest)
      ? Math.max(inner, nearest - 16)
      : inner + CHIP_SEP * 3;
    type Chip = (typeof empty.chips)[number];
    const groups: Array<{
      kind: 'people' | 'spaces' | 'agents';
      items: Chip[];
    }> = [
      {
        kind: 'people',
        items: people.flatMap((person) => {
          if (!person.slug) return [];
          const label = personLabel(person, t('navigation.unnamedMember'));
          return [
            {
              key: `person-${person.id}`,
              label,
              focusPerson: {
                id: person.id,
                slug: person.slug,
                label,
                imageUrl: person.avatarUrl,
                initials: label.slice(0, 2),
                address: person.address,
              },
              initials: label.slice(0, 2),
              imageUrl: person.avatarUrl,
              x: 0,
              y: 0,
            },
          ];
        }),
      },
      {
        kind: 'spaces',
        items:
          outsideSpace || joinedVisibilityLoading
            ? []
            : visibleJoinedSpaces.map((space: Space) => ({
                key: `space-${space.id}`,
                label: space.title,
                focusSpaceId: space.id,
                imageUrl: space.logoUrl,
                x: 0,
                y: 0,
              })),
      },
      {
        kind: 'agents',
        items: agents.map((agent) => {
          const label = tCoherence(agent.role);
          return {
            key: `agent-${agent.id}`,
            label,
            initials: getAgentAvatarInitials(label),
            x: 0,
            y: 0,
          };
        }),
      },
    ];
    const chips: Chip[] = [];
    const hidden = { people: 0, spaces: 0, agents: 0 };
    let radius = inner;
    for (const group of groups) {
      const packed = packArc(
        group.items.length,
        openAngle,
        spread,
        radius,
        outer,
      );
      let used = 0;
      for (const ring of packed.rings) {
        ring.angles.forEach((angle, index) => {
          const item = group.items[used + index];
          if (!item) return;
          chips.push({
            ...item,
            x: focusNode.x + Math.cos(angle) * ring.radius,
            y: focusNode.y + Math.sin(angle) * ring.radius,
          });
        });
        used += ring.angles.length;
      }
      hidden[group.kind] = packed.hidden;
      const last = packed.rings[packed.rings.length - 1];
      radius = last ? last.radius + CHIP_SEP : radius;
    }
    if (stacked && structureFrame.size.width < NARROW_PANE) {
      const settled = settleNarrowMemberChips(
        chips,
        structureField.nodes,
        structureFrame.size.width,
        structureFrame.size.height,
      );
      return {
        chips: settled.kept,
        peopleMore: hidden.people + settled.droppedPeople,
        spacesMore: hidden.spaces + settled.droppedSpaces,
        agentsMore: hidden.agents + settled.droppedAgents,
      };
    }
    return {
      chips,
      peopleMore: hidden.people,
      spacesMore: hidden.spaces,
      agentsMore: hidden.agents,
    };
  }, [
    agents,
    focusNode,
    joinedVisibilityLoading,
    outsideSpace,
    people,
    showMembers,
    stacked,
    structureField.nodes,
    structureFocusId,
    structureFrame.size.height,
    structureFrame.size.width,
    t,
    tCoherence,
    tree,
    visibleJoinedSpaces,
  ]);
  const memberChips = membershipMarks.chips;
  const peopleMore = membershipMarks.peopleMore;
  const spacesMore = membershipMarks.spacesMore;
  const agentsMore = membershipMarks.agentsMore;

  const showBreadcrumb =
    path.length > 1 || personFocus != null || outsideSpace != null;

  return (
    <div
      className={cn(
        'flex w-full flex-col',
        fitParent && 'h-full min-h-0',
        className,
      )}
    >
      {showBreadcrumb ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 px-1 pb-2">
          <nav
            aria-label={ariaLabel}
            className="flex min-w-0 items-center gap-1"
          >
            {path.map((node, index) => {
              const last = index === path.length - 1 && !personFocus;
              return (
                <span key={node.id} className="flex min-w-0 items-center gap-1">
                  {index > 0 ? (
                    <span className="text-1 text-neutral-8">/</span>
                  ) : null}
                  {last ? (
                    <span className="truncate text-1 text-foreground">
                      {node.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="truncate text-1 text-neutral-11 hover:text-foreground hover:underline"
                      onClick={() => openSpaceFromGraph(node.id)}
                    >
                      {node.name}
                    </button>
                  )}
                </span>
              );
            })}
            {personFocus ? (
              <span className="flex min-w-0 items-center gap-1">
                <span className="text-1 text-neutral-8">/</span>
                <span className="truncate text-1 text-foreground">
                  {personFocus.label}
                </span>
              </span>
            ) : null}
            {outsideSpace ? (
              <span className="flex min-w-0 items-center gap-1">
                <span className="text-1 text-neutral-8">/</span>
                <span className="truncate text-1 text-foreground">
                  {outsideSpace.name}
                </span>
              </span>
            ) : null}
          </nav>
        </div>
      ) : null}
      <div
        className={
          stacked
            ? 'grid grid-cols-1 gap-3'
            : 'grid grid-cols-1 gap-3 md:grid-cols-2'
        }
      >
        {(
          [
            {
              lens: 'structure' as const,
              title: t('diagram.lensStructure'),
              frame: structureFrame,
              field: structureField,
              node: structurePlacedById.get(structureFocusId),
            },
            {
              lens: 'flows' as const,
              title: t('diagram.lensFlows'),
              frame: flowsFrame,
              field: flowsField,
              node: flowsPlacedById.get(focus.id),
            },
          ] as const
        ).map((pane) => {
          const lens = pane.lens;
          const field = pane.field;
          const size = pane.frame.size;
          const focusNode = pane.node;
          const showMembers = lens === 'structure' && !personFocus;
          const narrowStructureLabels =
            stacked && lens === 'structure' && size.width < NARROW_PANE
              ? placeNarrowStructureLabels(
                  field.nodes,
                  size.width,
                  size.height,
                  focusNode,
                  showMembers,
                )
              : null;
          return (
            <section
              key={lens}
              className={
                stacked
                  ? 'flex flex-col border border-border !bg-transparent px-1 py-3'
                  : 'flex flex-col border border-border !bg-transparent p-3'
              }
            >
              <div className="flex shrink-0 items-start justify-between gap-2">
                <h3 className="px-1 pb-2 text-1 tracking-[0.12em] text-neutral-11 uppercase">
                  {pane.title}
                </h3>
                {corner ? (
                  <div className="flex shrink-0 items-center gap-1">
                    {corner()}
                  </div>
                ) : null}
              </div>
              <div
                ref={pane.frame.ref}
                className="relative w-full"
                style={{ height: size.height }}
              >
                <div
                  key={lens === 'structure' ? `zoom-${zoomKey}` : 'flows'}
                  className={
                    lens === 'structure'
                      ? 'mycelium-zoom absolute inset-0'
                      : 'absolute inset-0'
                  }
                  style={
                    lens === 'structure'
                      ? {
                          transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                        }
                      : undefined
                  }
                >
                  <svg
                    role="img"
                    aria-label={ariaLabel}
                    viewBox={`0 0 ${size.width} ${size.height}`}
                    className="h-full w-full"
                  >
                    <g>
                      {lens === 'structure'
                        ? field.links.map((link) => {
                            const hot =
                              hoveredId != null &&
                              (link.id.startsWith(`${hoveredId}-`) ||
                                link.id.endsWith(`-${hoveredId}`) ||
                                link.id === `parent-${hoveredId}`);
                            const towardParent = link.id.startsWith('parent-');
                            const from = towardParent
                              ? { x: link.x2, y: link.y2 }
                              : { x: link.x1, y: link.y1 };
                            const to = towardParent
                              ? { x: link.x1, y: link.y1 }
                              : { x: link.x2, y: link.y2 };
                            return (
                              <g key={link.id}>
                                <path
                                  d={hyphaPath(
                                    link.x1,
                                    link.y1,
                                    link.x2,
                                    link.y2,
                                    link.bend,
                                  )}
                                  className="mycelium-thread"
                                  strokeWidth={towardParent ? 1.25 : 1}
                                  strokeOpacity={hot ? 0.85 : 0.28}
                                />
                                <path
                                  d={arrowOnCurve(
                                    from.x,
                                    from.y,
                                    to.x,
                                    to.y,
                                    towardParent ? -link.bend : link.bend,
                                  )}
                                  fill="var(--neutral-12)"
                                  fillOpacity={hot ? 0.9 : 0.45}
                                />
                              </g>
                            );
                          })
                        : null}
                      {showMembers && focusNode
                        ? memberChips.map((chip) => {
                            const ends = shorten(
                              focusNode.x,
                              focusNode.y,
                              chip.x,
                              chip.y,
                              focusNode.r,
                              12,
                            );
                            return (
                              <path
                                key={`chip-thread-${chip.key}`}
                                d={hyphaPath(
                                  ends.x1,
                                  ends.y1,
                                  ends.x2,
                                  ends.y2,
                                  8,
                                )}
                                className="mycelium-thread"
                                strokeWidth={0.75}
                                strokeOpacity={0.4}
                              />
                            );
                          })
                        : null}
                      {lens === 'flows'
                        ? flowView.threads.map((thread) => {
                            const ends = shorten(
                              focusNode?.x ?? size.width / 2,
                              focusNode?.y ?? size.height / 2,
                              thread.x,
                              thread.y,
                              (focusNode?.r ?? 36) + 4,
                              16,
                            );
                            const start = thread.incoming
                              ? { x: ends.x2, y: ends.y2 }
                              : { x: ends.x1, y: ends.y1 };
                            const end = thread.incoming
                              ? { x: ends.x1, y: ends.y1 }
                              : { x: ends.x2, y: ends.y2 };
                            const active = hoveredFlowKey === thread.peerKey;
                            const path = hyphaPath(
                              start.x,
                              start.y,
                              end.x,
                              end.y,
                              thread.bend,
                            );
                            return (
                              <g
                                key={thread.key}
                                className="text-foreground"
                                onMouseEnter={() =>
                                  setHoveredFlowKey(thread.peerKey)
                                }
                                onMouseLeave={() => setHoveredFlowKey(null)}
                              >
                                {/* Wide invisible stroke so the thin flow is easy to hover. */}
                                <path
                                  d={path}
                                  fill="none"
                                  stroke="transparent"
                                  strokeWidth={14}
                                  strokeLinecap="round"
                                  className="cursor-pointer"
                                />
                                <path
                                  d={path}
                                  className="mycelium-thread mycelium-flow pointer-events-none"
                                  strokeWidth={
                                    active
                                      ? thread.incoming
                                        ? 1.75
                                        : 2.25
                                      : thread.incoming
                                      ? 1.25
                                      : 1.75
                                  }
                                  strokeOpacity={
                                    active
                                      ? 1
                                      : hoveredFlowKey
                                      ? 0.22
                                      : thread.incoming
                                      ? 0.55
                                      : 0.9
                                  }
                                />
                                <path
                                  d={arrowOnCurve(
                                    start.x,
                                    start.y,
                                    end.x,
                                    end.y,
                                    thread.bend,
                                  )}
                                  className="pointer-events-none"
                                  fill="var(--neutral-12)"
                                  fillOpacity={
                                    active
                                      ? 1
                                      : hoveredFlowKey
                                      ? 0.25
                                      : thread.incoming
                                      ? 0.55
                                      : 1
                                  }
                                />
                              </g>
                            );
                          })
                        : null}
                      {(lens === 'flows'
                        ? field.nodes.filter((node) => node.id === focus.id)
                        : field.nodes
                      ).map((node) => {
                        const clip = `${clipPrefix}-${lens}-${node.id}`;
                        const isPerson = node.kind === 'person';
                        const portrait = node.logoUrl?.trim();
                        const logo = isPerson
                          ? portrait
                          : portrait || DEFAULT_SPACE_AVATAR_IMAGE;
                        const canOpen =
                          !isPerson &&
                          (findNode(tree, node.id) != null ||
                            Boolean(node.slug));
                        const openNode = () => {
                          activateSpace(
                            {
                              id: node.id,
                              slug: node.slug,
                              name: node.name,
                              logoUrl: node.logoUrl,
                            },
                            { x: node.x, y: node.y },
                          );
                        };
                        return (
                          <g
                            key={node.id}
                            role={canOpen ? 'button' : undefined}
                            tabIndex={canOpen ? 0 : undefined}
                            aria-label={
                              isPerson
                                ? node.name
                                : t('diagram.openSpace', { name: node.name })
                            }
                            className={
                              canOpen
                                ? 'mycelium-node cursor-pointer'
                                : 'mycelium-node'
                            }
                            onMouseEnter={() => setHoveredId(node.id)}
                            onMouseLeave={() => setHoveredId(null)}
                            onClick={canOpen ? openNode : undefined}
                            onKeyDown={
                              canOpen
                                ? (event) => {
                                    if (
                                      event.key === 'Enter' ||
                                      event.key === ' '
                                    ) {
                                      event.preventDefault();
                                      openNode();
                                    }
                                  }
                                : undefined
                            }
                          >
                            <title>{node.name}</title>
                            <defs>
                              <clipPath id={clip}>
                                <circle
                                  cx={node.x}
                                  cy={node.y}
                                  r={node.r - 1}
                                />
                              </clipPath>
                            </defs>
                            <circle
                              cx={node.x}
                              cy={node.y}
                              r={node.r + 2}
                              fill={isPerson ? 'var(--background)' : 'none'}
                              stroke="var(--neutral-12)"
                              strokeOpacity={0.28}
                              strokeWidth={1}
                            />
                            {logo ? (
                              <image
                                href={logo}
                                x={node.x - node.r}
                                y={node.y - node.r}
                                width={node.r * 2}
                                height={node.r * 2}
                                clipPath={`url(#${clip})`}
                                preserveAspectRatio="xMidYMid slice"
                              />
                            ) : (
                              <text
                                x={node.x}
                                y={node.y + 4}
                                textAnchor="middle"
                                className="fill-foreground text-[12px]"
                              >
                                {(node.initials ?? node.name).slice(0, 2)}
                              </text>
                            )}
                            {(() => {
                              const railLabel = narrowStructureLabels?.get(
                                node.id,
                              );
                              if (railLabel) {
                                return (
                                  <text
                                    x={railLabel.x}
                                    y={railLabel.y}
                                    textAnchor={railLabel.anchor}
                                    className="fill-foreground text-[11px]"
                                  >
                                    {railLabel.text}
                                  </text>
                                );
                              }
                              const originX = focusNode?.x ?? size.width / 2;
                              const originY = focusNode?.y ?? size.height / 2;
                              const dx = node.x - originX;
                              const dy = node.y - originY;
                              const len = Math.hypot(dx, dy) || 1;
                              const outward = node.role !== 'focus';
                              const narrow = size.width < NARROW_PANE;
                              const hubR = focusNode?.r ?? node.r;
                              let labelX = node.x;
                              let labelY = node.y + node.r + 18;
                              let anchor: 'start' | 'middle' | 'end' = 'middle';
                              let maxPx = size.width - 16;
                              if (outward && narrow && Math.abs(dx) > 8) {
                                // Name sits in the band between the node and the
                                // pane edge, clear of the hub, so it can use the
                                // width the ring just opened up.
                                const towardEnd = dx > 0;
                                anchor = towardEnd ? 'end' : 'start';
                                labelX = towardEnd ? size.width - 8 : 8;
                                labelY =
                                  dy >= 0
                                    ? node.y + node.r + 13
                                    : node.y - node.r - 3;
                                const hubEdge = towardEnd
                                  ? originX + hubR + 8
                                  : originX - hubR - 8;
                                maxPx = Math.abs(labelX - hubEdge) - node.r;
                              } else if (outward) {
                                const labelDistance = node.r + 16;
                                labelX = node.x + (dx / len) * labelDistance;
                                labelY =
                                  node.y + (dy / len) * labelDistance + 4;
                                anchor =
                                  dx > node.r * 0.45
                                    ? 'start'
                                    : dx < -node.r * 0.45
                                    ? 'end'
                                    : 'middle';
                                maxPx =
                                  anchor === 'start'
                                    ? size.width - labelX - 4
                                    : anchor === 'end'
                                    ? labelX - 4
                                    : Math.min(labelX, size.width - labelX) *
                                        2 -
                                      8;
                              } else if (narrow) {
                                maxPx = Math.min(size.width - 24, 168);
                              }
                              labelY = Math.min(
                                size.height - 16,
                                Math.max(12, labelY),
                              );
                              return (
                                <text
                                  x={labelX}
                                  y={labelY}
                                  textAnchor={anchor}
                                  className="fill-foreground text-[11px]"
                                >
                                  {fitLabel(
                                    node.name,
                                    narrow ? maxPx : Math.min(maxPx, 22 * 6.2),
                                  )}
                                </text>
                              );
                            })()}
                            {node.hasHiddenChildren ? (
                              <circle
                                cx={node.x + node.r * 0.7}
                                cy={node.y - node.r * 0.7}
                                r={3.5}
                                fill="var(--neutral-12)"
                              />
                            ) : null}
                          </g>
                        );
                      })}
                      {lens === 'flows'
                        ? flowView.nodes.map((node) => {
                            const clip = `${clipPrefix}-flow-${node.key.replace(
                              /[^a-zA-Z0-9]/g,
                              '',
                            )}`;
                            const logo = node.imageUrl?.trim();
                            const active = hoveredFlowKey === node.key;
                            return (
                              <g
                                key={node.key}
                                role="button"
                                tabIndex={0}
                                className="mycelium-node cursor-pointer"
                                onMouseEnter={() => setHoveredFlowKey(node.key)}
                                onMouseLeave={() => setHoveredFlowKey(null)}
                                onClick={() =>
                                  activateFlowCounterparty(
                                    node.label,
                                    node.imageUrl,
                                  )
                                }
                                onKeyDown={(event) => {
                                  if (
                                    event.key !== 'Enter' &&
                                    event.key !== ' '
                                  )
                                    return;
                                  event.preventDefault();
                                  activateFlowCounterparty(
                                    node.label,
                                    node.imageUrl,
                                  );
                                }}
                              >
                                <circle
                                  cx={node.x}
                                  cy={node.y}
                                  r={18}
                                  fill="var(--background)"
                                  stroke="var(--neutral-12)"
                                  strokeOpacity={active ? 0.85 : 0.45}
                                  strokeWidth={active ? 1.5 : 1}
                                />
                                {logo ? (
                                  <>
                                    <defs>
                                      <clipPath id={clip}>
                                        <circle
                                          cx={node.x}
                                          cy={node.y}
                                          r={16}
                                        />
                                      </clipPath>
                                    </defs>
                                    <image
                                      href={logo}
                                      x={node.x - 16}
                                      y={node.y - 16}
                                      width={32}
                                      height={32}
                                      clipPath={`url(#${clip})`}
                                      preserveAspectRatio="xMidYMid slice"
                                    />
                                  </>
                                ) : (
                                  <text
                                    x={node.x}
                                    y={node.y + 4}
                                    textAnchor="middle"
                                    className="fill-foreground text-[9px]"
                                  >
                                    {node.label.slice(0, 2)}
                                  </text>
                                )}
                                <text
                                  x={node.x}
                                  y={node.y + 34}
                                  textAnchor="middle"
                                  className="fill-foreground text-[11px]"
                                >
                                  {size.width < NARROW_PANE
                                    ? fitLabel(
                                        node.label,
                                        Math.min(node.x, size.width - node.x) *
                                          2 -
                                          8,
                                      )
                                    : node.label.length > 18
                                    ? `${node.label.slice(0, 17).trimEnd()}…`
                                    : node.label}
                                </text>
                              </g>
                            );
                          })
                        : null}
                      {showMembers
                        ? memberChips.map((chip, index) => {
                            const portrait = chip.imageUrl?.trim();
                            const chipClip = `${clipPrefix}-chip-${index}`;
                            const body = (
                              <>
                                <title>{chip.label}</title>
                                <defs>
                                  <clipPath id={chipClip}>
                                    <circle cx={chip.x} cy={chip.y} r={10} />
                                  </clipPath>
                                </defs>
                                <circle
                                  cx={chip.x}
                                  cy={chip.y}
                                  r={11}
                                  fill="var(--background)"
                                  stroke="var(--neutral-12)"
                                  strokeOpacity={0.35}
                                />
                                {portrait ? (
                                  <image
                                    href={portrait}
                                    x={chip.x - 10}
                                    y={chip.y - 10}
                                    width={20}
                                    height={20}
                                    clipPath={`url(#${chipClip})`}
                                    preserveAspectRatio="xMidYMid slice"
                                  />
                                ) : (
                                  <text
                                    x={chip.x}
                                    y={chip.y + 3}
                                    textAnchor="middle"
                                    className="fill-foreground text-[8px]"
                                  >
                                    {(chip.initials ?? chip.label).slice(0, 2)}
                                  </text>
                                )}
                              </>
                            );
                            if (chip.href) {
                              return (
                                <a
                                  key={chip.key}
                                  href={chip.href}
                                  aria-label={chip.label}
                                >
                                  {body}
                                </a>
                              );
                            }
                            const canActivate = Boolean(
                              chip.focusPerson || chip.focusSpaceId,
                            );
                            return (
                              <g
                                key={chip.key}
                                role={canActivate ? 'button' : undefined}
                                tabIndex={canActivate ? 0 : undefined}
                                className={
                                  canActivate ? 'cursor-pointer' : undefined
                                }
                                onClick={() => {
                                  if (chip.focusPerson) {
                                    focusPerson(chip.focusPerson, {
                                      x: chip.x,
                                      y: chip.y,
                                    });
                                    return;
                                  }
                                  if (chip.focusSpaceId) {
                                    const space = visibleJoinedSpaces.find(
                                      (row) => row.id === chip.focusSpaceId,
                                    );
                                    if (!space) return;
                                    activateSpace(
                                      {
                                        id: space.id,
                                        slug: space.slug,
                                        name: space.title,
                                        logoUrl: space.logoUrl,
                                      },
                                      { x: chip.x, y: chip.y },
                                    );
                                  }
                                }}
                                onKeyDown={
                                  canActivate
                                    ? (event) => {
                                        if (
                                          event.key === 'Enter' ||
                                          event.key === ' '
                                        ) {
                                          event.preventDefault();
                                          if (chip.focusPerson) {
                                            focusPerson(chip.focusPerson, {
                                              x: chip.x,
                                              y: chip.y,
                                            });
                                            return;
                                          }
                                          if (chip.focusSpaceId) {
                                            const space =
                                              visibleJoinedSpaces.find(
                                                (row) =>
                                                  row.id === chip.focusSpaceId,
                                              );
                                            if (!space) return;
                                            activateSpace(
                                              {
                                                id: space.id,
                                                slug: space.slug,
                                                name: space.title,
                                                logoUrl: space.logoUrl,
                                              },
                                              { x: chip.x, y: chip.y },
                                            );
                                          }
                                        }
                                      }
                                    : undefined
                                }
                              >
                                {body}
                              </g>
                            );
                          })
                        : null}
                    </g>
                  </svg>
                </div>
                {lens === 'flows' && hoveredFlowKey && size.width > 0
                  ? (() => {
                      const peer = flowView.nodes.find(
                        (node) => node.key === hoveredFlowKey,
                      );
                      if (!peer) return null;
                      const lines = flowView.threads.filter(
                        (thread) => thread.peerKey === peer.key,
                      );
                      if (lines.length === 0) return null;
                      const placeRight = peer.x < size.width / 2;
                      return (
                        <div
                          role="tooltip"
                          className="pointer-events-none absolute z-10 w-max border border-border bg-background px-3 py-2 text-1 text-foreground"
                          style={{
                            left: `${(peer.x / size.width) * 100}%`,
                            top: `${(peer.y / size.height) * 100}%`,
                            transform: placeRight
                              ? 'translate(1.25rem, -50%)'
                              : 'translate(calc(-100% - 1.25rem), -50%)',
                          }}
                        >
                          <p className="font-medium">{peer.label}</p>
                          <ul className="mt-1 grid gap-0.5 whitespace-nowrap text-neutral-11">
                            {lines.map((thread) => (
                              <li key={thread.key}>
                                {thread.incoming ? '←' : '→'} {thread.label}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })()
                  : null}
                {lens === 'flows' && !flowsLoading && flows.length === 0 ? (
                  <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-1 text-neutral-11">
                    {flowsError
                      ? t('diagram.flowsError')
                      : t('diagram.flowsEmpty')}
                  </p>
                ) : null}
                {lens === 'structure' && personFocus && !personSpacesReady ? (
                  <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-1 text-neutral-11">
                    {t('navigation.loading')}
                  </p>
                ) : null}
                {lens === 'structure' && showMembers && !membersLoading
                  ? (() => {
                      const overflow = [
                        peopleMore > 0
                          ? `${t('navigation.individuals')} +${peopleMore}`
                          : null,
                        spacesMore > 0
                          ? `${t('navigation.memberSpaces')} +${spacesMore}`
                          : null,
                        agentsMore > 0
                          ? `${t('navigation.agents')} +${agentsMore}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return overflow ? (
                        <p className="pointer-events-none absolute bottom-2 left-2 text-1 text-neutral-11">
                          {overflow}
                        </p>
                      ) : null;
                    })()
                  : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
