import { describe, expect, it } from 'vitest';
import { listDetailLayer, listDetailMotion } from '../list-detail-motion';

const signalList = '/en/dho/hypha/coherence';
const signalDetail = '/en/dho/hypha/coherence/signal/a-need';
const newSignal = '/en/dho/hypha/coherence/new-signal';
const questList = '/en/dho/hypha/quests';
const questDetail = '/en/dho/hypha/quests/quest/build-the-bridge';
const questTab = '/en/dho/hypha/quests/quest/build-the-bridge/updates';
const newQuest = '/en/dho/hypha/quests/new';
const questSettings = '/en/dho/hypha/quests/select-settings-action';

describe('list detail slide', () => {
  it('treats a signal page as detail and the create route as the list', () => {
    expect(listDetailLayer('signal', signalList)).toBe(0);
    expect(listDetailLayer('signal', newSignal)).toBe(0);
    expect(listDetailLayer('signal', signalDetail)).toBe(1);
  });

  it('slides into a signal and back out, and ignores the create form', () => {
    expect(listDetailMotion('signal', signalList, signalDetail)).toBe(
      'forward',
    );
    expect(listDetailMotion('signal', signalDetail, signalList)).toBe('back');
    expect(listDetailMotion('signal', signalList, newSignal)).toBeNull();
  });

  it('slides into a quest and keeps tabs on the same page still', () => {
    expect(listDetailLayer('quest', questList)).toBe(0);
    expect(listDetailLayer('quest', questDetail)).toBe(1);
    expect(listDetailLayer('quest', questTab)).toBe(1);
    expect(listDetailMotion('quest', questList, questDetail)).toBe('forward');
    expect(listDetailMotion('quest', questDetail, questTab)).toBeNull();
    expect(listDetailMotion('quest', questTab, questList)).toBe('back');
    expect(listDetailMotion('quest', questList, newQuest)).toBe('forward');
    expect(listDetailLayer('quest', questSettings)).toBe(0);
    expect(listDetailMotion('quest', questList, questSettings)).toBeNull();
  });
});
