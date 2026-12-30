import type { ReactNode } from 'react';

export const QUEST_TASK_FILTER_CONTROL_CLASS = 'rounded-none';

/** One labelled filter above a task board. */
export function QuestTaskFilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-0.5">
      <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
        {label}
      </span>
      {children}
    </label>
  );
}
