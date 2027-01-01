// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DynamicIcon, type LucideReactIcon } from '@hypha-platform/ui';
import { COHERENCE_PRIORITY_OPTIONS } from '../../../../../core/src/coherence/coherence-priorities';
import { COHERENCE_TYPE_OPTIONS } from '../../../../../core/src/coherence/coherence-types';

/**
 * `DynamicIcon` holds only the icons that are chosen by name, so the whole
 * icon library stays out of the first load. A name that is not in its list
 * renders nothing: every name the signal options use must be in it.
 */
describe('DynamicIcon', () => {
  const named = [
    ...COHERENCE_TYPE_OPTIONS.map((option) => ({
      of: `type ${option.type}`,
      icon: option.icon,
    })),
    ...COHERENCE_PRIORITY_OPTIONS.map((option) => ({
      of: `priority ${option.priority}`,
      icon: option.icon as string,
    })),
  ];

  it.each(named)('draws the $icon icon of $of', ({ icon }) => {
    const { container } = render(
      <DynamicIcon name={icon as LucideReactIcon} />,
    );

    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });

  it('draws nothing for a name that is not in its list', () => {
    const { container } = render(
      <DynamicIcon name={'NotAnIconInTheList' as LucideReactIcon} />,
    );

    expect(container.childElementCount).toBe(0);
  });
});
