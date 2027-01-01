import {
  ArrowUpRight,
  BookOpen,
  Bug,
  Circle,
  CircleAlert,
  CircleDot,
  FileText,
  Flame,
  Layers,
  Lightbulb,
  Megaphone,
  OctagonAlert,
  Receipt,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';

/**
 * The icons that are chosen by name: those named on the signal types and
 * priorities (`COHERENCE_TYPE_OPTIONS`, `COHERENCE_PRIORITY_OPTIONS` in core).
 *
 * Listed one by one on purpose. `import * as icons from 'lucide-react'` with a
 * lookup by name keeps every icon of the library (about 500 KB of script) in
 * the first load of each page that can show one. To use a new icon by name,
 * add it here.
 */
const icons = {
  ArrowUpRight,
  BookOpen,
  Bug,
  Circle,
  CircleAlert,
  CircleDot,
  FileText,
  Flame,
  Layers,
  Lightbulb,
  Megaphone,
  OctagonAlert,
  Receipt,
  TrendingUp,
  TriangleAlert,
} satisfies Record<string, LucideIcon>;

export type LucideReactIcon = keyof typeof icons;

interface IconProps extends Omit<LucideProps, 'ref'> {
  name: LucideReactIcon;
}

export function DynamicIcon({ name, color, size, ...props }: IconProps) {
  const LucideIcon: LucideIcon | undefined = icons[name];

  if (!LucideIcon) {
    return null;
  }

  return <LucideIcon color={color} size={size} {...props} />;
}
