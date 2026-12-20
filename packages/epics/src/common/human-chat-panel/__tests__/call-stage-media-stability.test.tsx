// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { Room } from 'livekit-client';
import { Track } from 'livekit-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanChatPanelCallStage } from '../human-chat-panel-call-stage';
import {
  CALL_CAMERA_LAYOUT_IDS,
  CALL_SHARE_LAYOUT_IDS,
} from '../call-layout-solver';
import {
  FakeRoom,
  installFakeMediaEnvironment,
  type FakeParticipant,
  type SrcObjectLog,
} from './fake-livekit-room';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/ui', () => ({
  useIsMobile: () => false,
  Skeleton: () => null,
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({ privyUserId: undefined }),
  };
});

const ME = '@me:hypha.test';
const ANA = '@ana:hypha.test';
const ANA_IDENTITY = `${ANA}:tab-a`;
const BEN = '@ben:hypha.test';

let media: SrcObjectLog;
beforeEach(() => {
  media = installFakeMediaEnvironment();
});
afterEach(() => {
  cleanup();
  media.restore();
});

type StageProps = Parameters<typeof HumanChatPanelCallStage>[0];

/** Extra remotes beyond Ana, each with a camera and a mic (`@p<i>:hypha.test`). */
function addRemote(room: FakeRoom, i: number): FakeParticipant {
  const id = `@p${i}:hypha.test`;
  const p = room.addRemote(`${id}:tab`, `PA_p${i}`);
  p.publish(Track.Source.Camera, `p${i}-cam`);
  p.publish(Track.Source.Microphone, `p${i}-mic`);
  return p;
}

function setup(options?: {
  share?: boolean;
  extraRemotes?: number;
  props?: Partial<StageProps>;
}) {
  const room = new FakeRoom(`${ME}:tab-me`);
  const ana = room.addRemote(ANA_IDENTITY, 'PA_ana');
  ana.publish(Track.Source.Camera, 'ana-cam');
  ana.publish(Track.Source.Microphone, 'ana-mic');
  room.localParticipant.publish(Track.Source.Camera, 'me-cam');
  room.localParticipant.publish(Track.Source.Microphone, 'me-mic');
  for (let i = 0; i < (options?.extraRemotes ?? 0); i += 1) addRemote(room, i);
  if (options?.share) ana.publish(Track.Source.ScreenShare, 'ana-share');

  const base: StageProps = {
    client: null,
    roomId: '!room:hypha.test',
    liveKitRoom: room as unknown as Room,
    callKind: 'video',
    isLocalVideoMuted: false,
    isMicrophoneMuted: false,
    isScreensharing: false,
    callState: 'connected',
    feedVersion: 0,
    activeSpeakerKey: null,
    currentUserId: ME,
    resolveMemberLabel: (id) => id ?? '',
    layout: 'panel',
    panelFlush: true,
    ...options?.props,
  };
  const view = render(<HumanChatPanelCallStage {...base} />);
  const update = (patch: Partial<StageProps>) => {
    Object.assign(base, patch);
    view.rerender(<HumanChatPanelCallStage {...base} />);
  };
  let version = 0;
  /** What the call hook does after a LiveKit participant/track event. */
  const bumpFeeds = () => {
    version += 1;
    update({ feedVersion: version });
  };
  return { room, ana, view, base, update, bumpFeeds };
}

const videos = () =>
  Array.from(document.querySelectorAll<HTMLVideoElement>('video'));
const audios = () =>
  Array.from(document.querySelectorAll<HTMLAudioElement>('audio'));
const tileWrappers = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-call-tile]'));
const visibleTiles = () =>
  tileWrappers().filter((el) => el.style.visibility !== 'hidden');

/** Identity, not structure: `toEqual` on DOM nodes only compares markup. */
function expectSameNodes(actual: readonly Node[], expected: readonly Node[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((node, i) => expect(node === expected[i]).toBe(true));
}

/** Nodes and how many times each one had its `srcObject` assigned. */
function snapshot() {
  const v = videos();
  const a = audios();
  return {
    videos: v,
    audios: a,
    videoAssignments: v.map((el) => media.total(el)),
    audioAssignments: a.map((el) => media.total(el)),
  };
}

/** Same media nodes, none of them bound again. */
function expectMediaUntouched(
  before: ReturnType<typeof snapshot>,
  after = snapshot(),
) {
  expectSameNodes(after.videos, before.videos);
  expectSameNodes(after.audios, before.audios);
  expect(after.videoAssignments).toEqual(before.videoAssignments);
  expect(after.audioAssignments).toEqual(before.audioAssignments);
}

describe('call stage keeps media nodes and bindings', () => {
  it('renders one video per camera and one audio sink for the remote', () => {
    setup();
    expect(videos()).toHaveLength(2);
    expect(audios()).toHaveLength(1);
    const snap = snapshot();
    // each element is bound once
    expect(snap.videoAssignments).toEqual([1, 1]);
    expect(snap.audioAssignments).toEqual([1]);
  });

  it('a mic mute and unmute (remote and local) does not touch any video or audio element', () => {
    const { ana, room } = setup();
    const before = snapshot();
    act(() => {
      ana.setMuted(Track.Source.Microphone, true);
      room.localParticipant.setMuted(Track.Source.Microphone, true);
    });
    act(() => {
      ana.setMuted(Track.Source.Microphone, false);
      room.localParticipant.setMuted(Track.Source.Microphone, false);
    });
    expectMediaUntouched(before);
  });

  it('a reaction, a raised hand and a new floating-reaction version do not rebind media', () => {
    const { update } = setup();
    const before = snapshot();
    update({
      reactionsVersion: 1,
      getTileReactions: (userId) =>
        userId === ANA
          ? {
              mood: { id: 1, kind: 'discouraged', startedAt: 0 },
              emoji: [{ id: 2, emoji: 'x', at: 0 }],
              flashId: 2,
            }
          : { mood: null, emoji: [], flashId: null },
      isAttentionShown: (userId) => userId === ANA,
      getAttentionOrder: (userId) => (userId === ANA ? 1 : null),
    });
    expectMediaUntouched(before);
  });

  it('an active speaker change keeps every video and audio node (dock and large views)', () => {
    for (const layout of ['panel', 'fullView'] as const) {
      const { update, view } = setup({ extraRemotes: 1, props: { layout } });
      const before = snapshot();
      update({ activeSpeakerKey: ANA });
      update({ activeSpeakerKey: ME });
      update({ activeSpeakerKey: '@p0:hypha.test' });
      update({ activeSpeakerKey: null });
      expectMediaUntouched(before);
      view.unmount();
    }
  });

  it('a share start keeps the sharer camera (and every other) video node and binding', () => {
    const { ana, bumpFeeds } = setup();
    const before = snapshot();
    act(() => {
      ana.publish(Track.Source.ScreenShare, 'ana-share');
    });
    bumpFeeds();
    const after = snapshot();
    // the share adds its own video; the camera videos are the same nodes, not bound again
    const cameras = after.videos.filter((v) => before.videos.includes(v));
    expectSameNodes(cameras, before.videos);
    expect(cameras.map((el) => media.total(el))).toEqual(
      before.videoAssignments,
    );
    expect(after.videos).toHaveLength(before.videos.length + 1);
    expectSameNodes(after.audios, before.audios);
    expect(after.audioAssignments).toEqual(before.audioAssignments);
  });

  it('a share end keeps the camera video nodes', () => {
    const { ana, bumpFeeds } = setup({ share: true });
    const share = document.querySelector('[data-call-tile="share"] video');
    const cameras = videos().filter((v) => v !== share);
    const counts = cameras.map((el) => media.total(el));
    act(() => {
      ana.unpublish(Track.Source.ScreenShare);
    });
    bumpFeeds();
    expectSameNodes(videos(), cameras);
    expect(videos().map((el) => media.total(el))).toEqual(counts);
  });

  it('a full reconnect (same identity, new sid) keeps the video and audio nodes', () => {
    const { update, room } = setup();
    const before = snapshot();
    const again = room.recreateRemote('PA_ana', 'PA_ana_2');
    again.publish(Track.Source.Camera, 'ana-cam-reconnected');
    again.publish(Track.Source.Microphone, 'ana-mic-reconnected');
    update({ feedVersion: 1 });
    const after = snapshot();
    expectSameNodes(after.videos, before.videos);
    expectSameNodes(after.audios, before.audios);
    // the media is new, so each element is rebound to it: a null then the new stream, once
    const rebound = (b: number[], a: number[]) => a.map((n, i) => n - b[i]!);
    // DOM order: remote tile first, local second (its media did not change)
    expect(rebound(before.videoAssignments, after.videoAssignments)).toEqual([
      2, 0,
    ]);
    expect(rebound(before.audioAssignments, after.audioAssignments)).toEqual([
      2,
    ]);
  });

  it('a reconnect that keeps the same tracks does not rebind anything', () => {
    const { update, room } = setup();
    const before = snapshot();
    const old = room.remoteParticipants.get('PA_ana')!;
    const cameraPub = old.getTrackPublication(Track.Source.Camera)!;
    const micPub = old.getTrackPublication(Track.Source.Microphone)!;
    const again = room.recreateRemote('PA_ana', 'PA_ana_2');
    /** The same publication and track objects, not new ones with the same ids. */
    act(() => {
      again.adopt(cameraPub);
      again.adopt(micPub);
    });
    update({ feedVersion: 1 });
    expectMediaUntouched(before);
    const anaVideo = before.videos[0]!;
    const anaAudio = before.audios[0]!;
    const tracksOf = (el: HTMLMediaElement) =>
      (el.srcObject as MediaStream | null)?.getTracks() ?? [];
    expect(tracksOf(anaVideo)).toEqual([cameraPub.track!.mediaStreamTrack]);
    expect(tracksOf(anaVideo)[0]).toBe(cameraPub.track!.mediaStreamTrack);
    expect(tracksOf(anaAudio)).toContain(micPub.track!.mediaStreamTrack);
  });

  it('an own share starting with the camera off keeps the stage and the audio sinks mounted', () => {
    const { update, room } = setup();
    const anaVideo = videos()[0]!;
    const tilesBefore = tileWrappers();
    const sink = audios()[0];
    act(() => {
      room.localParticipant.unpublish(Track.Source.Camera);
    });
    // own share starting, camera off, no share feed yet: no "pending strip" replaces the stage
    update({
      feedVersion: 1,
      isLocalVideoMuted: true,
      isScreensharing: true,
    });
    expectSameNodes(tileWrappers(), tilesBefore);
    expectSameNodes(videos(), [anaVideo]);
    expect(media.total(anaVideo)).toBe(1);
    expectSameNodes(audios(), [sink!]);
    expect(media.total(sink!)).toBe(1);
  });

  it('a camera unpublish then a tab return does not rebind the audio (same mic track)', () => {
    const { ana, bumpFeeds } = setup();
    const sink = audios()[0]!;
    const count = media.total(sink);
    act(() => {
      ana.unpublish(Track.Source.Camera);
    });
    bumpFeeds();
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(media.total(sink)).toBe(count);
  });

  it('keeps the audio sinks when the stage is hidden', () => {
    const { update } = setup();
    const sink = audios()[0];
    update({ layout: 'hidden' });
    expectSameNodes(audios(), [sink!]);
    expect(media.total(sink!)).toBe(1);
  });

  it('puts the audio sinks on the main document body, outside the stage', () => {
    const { view } = setup();
    const sink = audios()[0]!;
    expect(sink.parentElement).toBe(document.body);
    expect(view.container.contains(sink)).toBe(false);
  });
});

describe('call stage layouts never remount media (#2597 Step B)', () => {
  it('every camera layout change keeps the same video nodes', () => {
    const { update } = setup({
      extraRemotes: 3,
      props: { layout: 'fullView' },
    });
    const before = snapshot();
    const resolved = new Set<string>();
    for (const camera of [...CALL_CAMERA_LAYOUT_IDS, 'auto' as const]) {
      update({ layoutChoice: { camera, share: 'auto' } });
      resolved.add(
        document
          .querySelector('[data-call-stage-canvas]')!
          .getAttribute('data-call-layout')!,
      );
      expectMediaUntouched(before);
    }
    // the choices really produced different layouts
    expect(resolved.size).toBeGreaterThanOrEqual(4);
  });

  it('every share layout change keeps the same video nodes', () => {
    const { update } = setup({
      share: true,
      extraRemotes: 2,
      props: { layout: 'fullView' },
    });
    const before = snapshot();
    expect(before.videos).toHaveLength(5);
    for (const share of [...CALL_SHARE_LAYOUT_IDS, 'auto' as const]) {
      update({ layoutChoice: { camera: 'auto', share } });
      expectMediaUntouched(before);
    }
  });

  it('dock -> maximized -> dock keeps the same video and tile nodes', () => {
    const { update } = setup({ extraRemotes: 2 });
    const before = snapshot();
    const tiles = tileWrappers();
    update({ layout: 'fullView', panelFlush: false });
    expectMediaUntouched(before);
    expectSameNodes(tileWrappers(), tiles);
    update({ layout: 'panel', panelFlush: true });
    expectMediaUntouched(before);
    expectSameNodes(tileWrappers(), tiles);
  });

  it('a page change keeps every video node (offscreen tiles stay mounted, hidden)', () => {
    media.resizeStage(640, 360);
    const { view } = setup({
      extraRemotes: 20,
      props: {
        layout: 'fullView',
        layoutChoice: { camera: 'grid', share: 'auto' },
      },
    });
    const before = snapshot();
    expect(before.videos).toHaveLength(22);
    const pageOne = visibleTiles();
    expect(pageOne.length).toBeLessThan(22);
    fireEvent.click(view.getByLabelText('callGalleryNextPage'));
    const pageTwo = visibleTiles();
    expect(pageTwo).not.toEqual(pageOne);
    expect(pageTwo.some((tile) => pageOne.includes(tile))).toBe(false);
    expectMediaUntouched(before);
    fireEvent.click(view.getByLabelText('callGalleryPreviousPage'));
    expectSameNodes(visibleTiles(), pageOne);
    expectMediaUntouched(before);
  });

  it('a join and a leave keep the other participants’ video nodes', () => {
    const { room, update, bumpFeeds } = setup({ extraRemotes: 1 });
    const before = snapshot();
    act(() => {
      addRemote(room, 7);
    });
    bumpFeeds();
    const joined = snapshot();
    expect(joined.videos).toHaveLength(before.videos.length + 1);
    expectSameNodes(
      joined.videos.filter((v) => before.videos.includes(v)),
      before.videos,
    );
    expect(before.videos.map((el) => media.total(el))).toEqual(
      before.videoAssignments,
    );
    // Ana leaves and the roster no longer lists her: her slot goes at once
    const anaVideo = before.videos[0]!;
    act(() => {
      room.remoteParticipants.delete('PA_ana');
    });
    update({ inCallUserIds: [ME, '@p0:hypha.test', '@p7:hypha.test'] });
    bumpFeeds();
    const left = snapshot();
    expect(left.videos.includes(anaVideo)).toBe(false);
    expectSameNodes(
      left.videos,
      joined.videos.filter((v) => v !== anaVideo),
    );
    expect(left.videos.map((el) => media.total(el))).toEqual(
      joined.videoAssignments.filter((_, i) => joined.videos[i] !== anaVideo),
    );
  });

  it('a roster placeholder becomes the real tile in the same slot, without touching other media', () => {
    const { room, update, bumpFeeds } = setup({
      props: { inCallUserIds: [ME, ANA, BEN] },
    });
    const placeholder = document.querySelector(
      '[data-call-tile="placeholder"]',
    );
    expect(placeholder).not.toBeNull();
    const before = snapshot();
    act(() => {
      const ben = room.addRemote(`${BEN}:tab-b`, 'PA_ben');
      ben.publish(Track.Source.Camera, 'ben-cam');
      ben.publish(Track.Source.Microphone, 'ben-mic');
    });
    bumpFeeds();
    update({ inCallUserIds: [ME, ANA, BEN] });
    expect(document.querySelector('[data-call-tile="placeholder"]')).toBeNull();
    // the slot wrapper is the same node: Ben's tile replaced the placeholder in place
    expect(placeholder!.isConnected).toBe(true);
    expect(placeholder!.getAttribute('data-call-tile')).toBe('camera');
    const benVideo = placeholder!.querySelector('video')!;
    expect(media.total(benVideo)).toBe(1);
    const after = snapshot();
    expectSameNodes(
      after.videos.filter((v) => v !== benVideo),
      before.videos,
    );
    expect(
      after.videos.filter((v) => v !== benVideo).map((el) => media.total(el)),
    ).toEqual(before.videoAssignments);
  });

  it('a media stall on a small placeholder keeps a visible mark and the accessible status', () => {
    setup({
      props: { inCallUserIds: [ME, ANA, BEN], remoteMediaStall: true },
    });
    act(() => {
      media.resizeStage(300, 200);
    });
    const placeholder = document.querySelector<HTMLElement>(
      '[data-call-tile="placeholder"]',
    )!;
    expect(parseFloat(placeholder.style.width)).toBeLessThan(220);
    const status = placeholder.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-label')).toContain(
      'callRemoteParticipantMediaStalled',
    );
    expect(status.querySelector('[data-call-stall-indicator]')).not.toBeNull();
  });

  it('a placeholder tile draws the reaction of someone with no media yet (#2857)', () => {
    setup({
      props: {
        inCallUserIds: [ME, ANA, BEN],
        getTileReactions: (userId) => ({
          mood: null,
          emoji: userId === BEN ? [{ id: 1, emoji: '🎉', at: 0 }] : [],
          flashId: null,
        }),
      },
    });
    const placeholder = document.querySelector(
      '[data-call-tile="placeholder"]',
    )!;
    expect(placeholder.textContent).toContain('🎉');
  });

  it('tiles are mounted but hidden until the stage is measured, then shown without a remount', () => {
    media.restore();
    media = installFakeMediaEnvironment({ stageSize: null });
    setup({ extraRemotes: 1 });
    const before = snapshot();
    expect(before.videos).toHaveLength(3);
    expect(visibleTiles()).toHaveLength(0);
    act(() => {
      media.resizeStage(1280, 720);
    });
    expect(visibleTiles()).toHaveLength(3);
    expectMediaUntouched(before);
    // tiles are positioned with left/top/width/height in whole pixels, never a transform
    for (const tile of tileWrappers()) {
      expect(tile.style.transform).toBe('');
      expect(Number.isInteger(parseFloat(tile.style.width))).toBe(true);
    }
  });

  it('a stage resize keeps every video node', () => {
    setup({ extraRemotes: 3 });
    const before = snapshot();
    act(() => {
      media.resizeStage(480, 320);
    });
    act(() => {
      media.resizeStage(272, 480);
    });
    expectMediaUntouched(before);
  });

  it('clicking a tile in the large view focuses it, Esc goes back; no media changes', () => {
    const { update } = setup({
      extraRemotes: 2,
      props: { layout: 'fullView' },
    });
    const before = snapshot();
    expect(visibleTiles()).toHaveLength(4);
    const target = tileWrappers()[1]!;
    fireEvent.click(target);
    expect(visibleTiles()).toEqual([target]);
    expectMediaUntouched(before);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(visibleTiles()).toHaveLength(4);
    // a picker selection also leaves the focus
    fireEvent.click(target);
    expect(visibleTiles()).toHaveLength(1);
    update({ layoutSelectionNonce: 1 });
    expect(visibleTiles()).toHaveLength(4);
    expectMediaUntouched(before);
  });

  it('the focus Escape follows the stage into the Document PiP window', () => {
    const { view, update } = setup({
      extraRemotes: 2,
      props: { layout: 'fullView' },
    });
    const target = tileWrappers()[1]!;
    fireEvent.click(target);
    expect(visibleTiles()).toEqual([target]);
    /** The portal host moves the mounted stage to the PiP window; the focus stays. */
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const pipDoc = frame.contentDocument!;
    const pipWindow = frame.contentWindow!;
    try {
      pipDoc.body.appendChild(view.container);
      update({ isDocumentPipOpen: true });
      const pipTiles = () =>
        Array.from(
          pipDoc.querySelectorAll<HTMLElement>('[data-call-tile]'),
        ).filter((el) => el.style.visibility !== 'hidden');
      expect(pipTiles()).toHaveLength(1);
      /** The page window no longer has the stage: its Escape is not the stage's. */
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(pipTiles()).toHaveLength(1);
      act(() => {
        pipWindow.dispatchEvent(
          new (pipWindow as unknown as typeof globalThis).KeyboardEvent(
            'keydown',
            {
              key: 'Escape',
              bubbles: true,
            },
          ),
        );
      });
      expect(pipTiles()).toHaveLength(4);
    } finally {
      document.body.appendChild(view.container);
      frame.remove();
    }
  });

  it('an Escape that closes a call menu does not leave the tile focus', () => {
    setup({ extraRemotes: 2, props: { layout: 'fullView' } });
    const target = tileWrappers()[1]!;
    fireEvent.click(target);
    expect(visibleTiles()).toEqual([target]);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.appendChild(item);
    document.body.appendChild(menu);
    try {
      fireEvent.keyDown(item, { key: 'Escape' });
      expect(visibleTiles()).toEqual([target]);
      const handled = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      handled.preventDefault();
      act(() => {
        window.dispatchEvent(handled);
      });
      expect(visibleTiles()).toEqual([target]);
    } finally {
      menu.remove();
    }
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(visibleTiles()).toHaveLength(4);
  });

  it('each visible tile has a named focus action for the keyboard; Enter on it focuses, again shows all', () => {
    setup({ extraRemotes: 2, props: { layout: 'fullView' } });
    const before = snapshot();
    const actions = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          '[data-call-tile-focus-action]',
        ),
      );
    expect(actions()).toHaveLength(4);
    for (const action of actions()) {
      expect(action.tagName).toBe('BUTTON');
      expect(action.getAttribute('aria-label')).toBe('callLayoutFocusOn');
    }
    const target = tileWrappers()[1]!;
    const action = target.querySelector<HTMLButtonElement>(
      '[data-call-tile-focus-action]',
    )!;
    act(() => {
      action.focus();
    });
    expect(document.activeElement).toBe(action);
    /** What a browser does for Enter on a focused button: keydown, then a click. */
    fireEvent.keyDown(action, { key: 'Enter' });
    fireEvent.click(action);
    expect(visibleTiles()).toEqual([target]);
    expect(action.getAttribute('aria-label')).toBe('callLayoutShowAll');
    expect(action.getAttribute('aria-pressed')).toBe('true');
    /** Same node, still focused: the keyboard user can go back from where they are. */
    expect(document.activeElement).toBe(action);
    fireEvent.keyDown(action, { key: 'Enter' });
    fireEvent.click(action);
    expect(visibleTiles()).toHaveLength(4);
    expectMediaUntouched(before);
  });

  it('the dock and the PiP focus a tile too: click or its focus action, Esc goes back', () => {
    for (const pip of [false, true]) {
      const { view } = setup({
        extraRemotes: 2,
        props: { isDocumentPipOpen: pip },
      });
      const before = snapshot();
      expect(
        document.querySelectorAll('[data-call-tile-focus-action]'),
      ).toHaveLength(4);
      const target = tileWrappers()[2]!;
      fireEvent.click(target);
      expect(visibleTiles()).toEqual([target]);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(visibleTiles()).toHaveLength(4);
      fireEvent.click(
        target.querySelector<HTMLButtonElement>(
          '[data-call-tile-focus-action]',
        )!,
      );
      expect(visibleTiles()).toEqual([target]);
      expectMediaUntouched(before);
      view.unmount();
    }
  });

  it('the dock follows its own short list: offered layouts apply, the others are automatic', () => {
    const { update } = setup({ extraRemotes: 4 });
    const before = snapshot();
    const resolved = () =>
      document
        .querySelector('[data-call-stage-canvas]')!
        .getAttribute('data-call-layout');
    expect(resolved()).toBe('grid');
    update({ layoutChoice: { camera: 'speaker', share: 'auto' } });
    expect(resolved()).toBe('speaker');
    update({ layoutChoice: { camera: 'focus', share: 'auto' } });
    expect(resolved()).toBe('focus');
    /** Not in the compact list: automatic (6 people -> grid). */
    update({ layoutChoice: { camera: 'sidebar', share: 'auto' } });
    expect(resolved()).toBe('grid');
    update({ layoutChoice: { camera: 'mycelium', share: 'auto' } });
    expect(resolved()).toBe('grid');
    expectMediaUntouched(before);
  });

  it('automatic in a large view is the mycelium for 2+ cameras (with its entrance layer); a picked layout, one person, a share and the dock are not', () => {
    const { update } = setup({ extraRemotes: 2 });
    const before = snapshot();
    const resolved = () =>
      document
        .querySelector('[data-call-stage-canvas]')!
        .getAttribute('data-call-layout');
    const network = () =>
      document.querySelector('[data-call-mycelium-layer]') !== null;
    const entrance = () =>
      document.querySelectorAll('[data-mycelium-intro-root]').length;
    expect(resolved()).toBe('grid');
    expect(network()).toBe(false);
    /** Entering the large view: the network, and nothing about the media changes. */
    update({ layout: 'fullView', panelFlush: false });
    expect(resolved()).toBe('mycelium');
    expect(network()).toBe(true);
    expect(entrance()).toBe(2);
    expectMediaUntouched(before);
    /** A layout picked by hand stays sober: no network, no entrance. */
    for (const camera of ['grid', 'speaker', 'sidebar', 'focus'] as const) {
      update({ layoutChoice: { camera, share: 'auto' } });
      expect(resolved()).toBe(camera);
      expect(network()).toBe(false);
      expect(entrance()).toBe(0);
    }
    update({ layoutChoice: { camera: 'auto', share: 'auto' } });
    expect(resolved()).toBe('mycelium');
    /** Back in the dock: its own automatic layout. */
    update({ layout: 'panel', panelFlush: true });
    expect(resolved()).toBe('grid');
    expect(entrance()).toBe(0);
    expectMediaUntouched(before);
  });

  it('automatic in a large view with a share keeps the share layout', () => {
    setup({ share: true, extraRemotes: 2, props: { layout: 'fullView' } });
    expect(
      document
        .querySelector('[data-call-stage-canvas]')!
        .getAttribute('data-call-layout'),
    ).toBe('shareSide');
    expect(document.querySelector('[data-mycelium-intro-root]')).toBeNull();
  });

  it('a share in the dock: shareStrip applies, shareSide (large only) is automatic', () => {
    const { update } = setup({ share: true, extraRemotes: 2 });
    const resolved = () =>
      document
        .querySelector('[data-call-stage-canvas]')!
        .getAttribute('data-call-layout');
    update({ layoutChoice: { camera: 'auto', share: 'shareStrip' } });
    expect(resolved()).toBe('shareStrip');
    update({ layoutChoice: { camera: 'auto', share: 'shareSpeaker' } });
    expect(resolved()).toBe('shareSide');
  });

  it('soft tiles: a radius on the wrapper (no transform), a hairline, none in mycelium', () => {
    const { update } = setup({ extraRemotes: 2 });
    for (const tile of tileWrappers()) {
      expect(tile.style.borderRadius).toBe('6px');
      expect(tile.style.transform).toBe('');
      expect(tile.querySelector('[data-call-tile-hairline]')).not.toBeNull();
    }
    update({
      layout: 'fullView',
      panelFlush: false,
      layoutChoice: { camera: 'grid', share: 'auto' },
    });
    expect(tileWrappers()[0]!.style.borderRadius).toBe('8px');
    update({ layoutChoice: { camera: 'mycelium', share: 'auto' } });
    expect(tileWrappers()[0]!.style.borderRadius).toBe('');
    expect(document.querySelector('[data-call-tile-hairline]')).toBeNull();
    /** No ancestor of a video carries a transform (Safari does not paint it). */
    for (const video of videos()) {
      let el: HTMLElement | null = video.parentElement;
      while (el) {
        expect(el.style.transform).toBe('');
        el = el.parentElement;
      }
    }
  });

  it('the speaker line: replaced by the living edge on a drawn mycelium, kept on its grid fallback', () => {
    const { update } = setup({
      extraRemotes: 2,
      props: {
        layout: 'fullView',
        panelFlush: false,
        layoutChoice: { camera: 'mycelium', share: 'auto' },
        activeSpeakerKey: ANA,
      },
    });
    const ring = () => document.querySelector('[data-call-active-speaker]');
    const resolved = () =>
      document
        .querySelector('[data-call-stage-canvas]')!
        .getAttribute('data-call-layout');
    act(() => {
      media.resizeStage(1280, 720);
    });
    expect(resolved()).toBe('mycelium');
    expect(ring()).toBeNull();
    /** Too small for the lattice: grid rectangles, still called mycelium, and no living edge. */
    act(() => {
      media.resizeStage(470, 290);
    });
    expect(resolved()).toBe('mycelium');
    expect(ring()).not.toBeNull();
    /** The call stays on the last speaker through silence, so also while they are Away. */
    update({ isAway: (userId) => userId === ANA });
    expect(ring()).toBeNull();
    update({ isAway: undefined });
    expect(ring()).not.toBeNull();
    update({ activeSpeakerKey: null });
    expect(ring()).toBeNull();
  });

  it('full state effects only where the lattice is drawn, and never in the PiP (#2857)', () => {
    const { update } = setup({
      extraRemotes: 1,
      props: {
        layout: 'fullView',
        panelFlush: false,
        layoutChoice: { camera: 'mycelium', share: 'auto' },
        isAttentionShown: (userId) => userId === ANA,
        getAttentionOrder: (userId) => (userId === ANA ? 1 : null),
      },
    });
    const effect = () => document.querySelector('[data-fx="attention"]');
    act(() => {
      media.resizeStage(1280, 720);
    });
    expect(effect()).not.toBeNull();
    /** Beside the tiles, never around a video. */
    expect(effect()!.querySelector('video')).toBeNull();
    for (const video of videos()) {
      expect(video.closest('[data-fx]')).toBeNull();
    }
    update({ isDocumentPipOpen: true });
    expect(document.querySelector('[data-fx-canvas]')).toBeNull();
    update({ isDocumentPipOpen: false });
    act(() => {
      media.resizeStage(470, 290);
    });
    expect(effect()).toBeNull();
  });

  /** #2856: the grid fallback looks like the grid (soft tiles, chips at the grid's place). */
  it('the mycelium grid fallback on a small canvas keeps soft tiles and the grid chip inset', () => {
    const { update } = setup({
      extraRemotes: 2,
      props: {
        layout: 'fullView',
        panelFlush: false,
        layoutChoice: { camera: 'grid', share: 'auto' },
      },
    });
    const chrome = () =>
      tileWrappers().map((tile) =>
        ['top', 'start', 'bottom', 'badge-start', 'badge-end'].map((side) =>
          tile.style.getPropertyValue(`--call-tile-chrome-${side}`),
        ),
      );
    act(() => {
      media.resizeStage(470, 290);
    });
    const gridChrome = chrome();
    update({ layoutChoice: { camera: 'mycelium', share: 'auto' } });
    expect(tileWrappers()[0]!.style.borderRadius).toBe('8px');
    expect(document.querySelector('[data-call-tile-hairline]')).not.toBeNull();
    expect(chrome()).toEqual(gridChrome);
    /** The drawn lattice keeps its own look. */
    act(() => {
      media.resizeStage(1280, 720);
    });
    expect(tileWrappers()[0]!.style.borderRadius).toBe('');
    expect(document.querySelector('[data-call-tile-hairline]')).toBeNull();
  });

  it('a click on a control inside a tile (quality badge) does not focus the tile', () => {
    setup({ extraRemotes: 2, props: { layout: 'fullView' } });
    const badge = document.createElement('button');
    tileWrappers()[1]!.appendChild(badge);
    fireEvent.click(badge);
    expect(visibleTiles()).toHaveLength(4);
  });

  it('a focused share that ends does not take over the stage when it starts again', () => {
    const { ana, bumpFeeds } = setup({
      share: true,
      props: { layout: 'fullView' },
    });
    const share = () =>
      document.querySelector<HTMLElement>('[data-call-tile="share"]')!;
    fireEvent.click(share());
    expect(visibleTiles()).toEqual([share()]);
    act(() => {
      ana.unpublish(Track.Source.ScreenShare);
    });
    bumpFeeds();
    act(() => {
      ana.publish(Track.Source.ScreenShare, 'ana-share-2');
    });
    bumpFeeds();
    expect(visibleTiles()).toHaveLength(3);
  });

  it('tiles do not animate behind the divider while it is dragged', () => {
    vi.useFakeTimers();
    try {
      const onFullViewPaneSplitChange = vi.fn();
      setup({
        share: true,
        props: { layout: 'fullView', onFullViewPaneSplitChange },
      });
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      const animated = () =>
        tileWrappers().some((el) => el.className.includes('transition-['));
      const divider =
        document.querySelector<HTMLElement>('[role="separator"]')!;
      divider.setPointerCapture = () => {};
      divider.releasePointerCapture = () => {};
      divider.hasPointerCapture = () => true;
      expect(animated()).toBe(true);
      fireEvent.pointerDown(divider, { clientX: 500, clientY: 100 });
      expect(animated()).toBe(false);
      fireEvent.pointerUp(divider);
      expect(animated()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a viewer of a share also sees their own tile; an own share shows participants only', () => {
    const { update, ana, bumpFeeds } = setup();
    act(() => {
      ana.publish(Track.Source.ScreenShare, 'ana-share');
    });
    bumpFeeds();
    expect(document.querySelectorAll('[data-call-tile="share"]')).toHaveLength(
      1,
    );
    expect(document.querySelectorAll('[data-call-tile="camera"]')).toHaveLength(
      2,
    );
    expect(visibleTiles()).toHaveLength(3);
    act(() => {
      ana.unpublish(Track.Source.ScreenShare);
    });
    bumpFeeds();
    update({ isScreensharing: true });
    expect(document.querySelectorAll('[data-call-tile="share"]')).toHaveLength(
      0,
    );
    expect(visibleTiles()).toHaveLength(2);
  });
});

/** Track ids bound to a media element (the fake streams expose their tracks). */
function boundTrackIds(el: HTMLMediaElement): string[] {
  const stream = el.srcObject as MediaStream | null;
  return stream ? stream.getTracks().map((track) => track.id) : [];
}

describe('a participant who drops keeps their tile and audio for the grace (#2597)', () => {
  const FAKE = {
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
    ] as const,
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  function dropAna(room: FakeRoom, bumpFeeds: () => void) {
    act(() => {
      room.removeRemote('PA_ana');
    });
    bumpFeeds();
  }

  it('shows Ana reconnecting in the same <video> and <audio>, then binds her new tracks to them', () => {
    vi.useFakeTimers({ toFake: [...FAKE.toFake] });
    const { room, bumpFeeds } = setup();
    const before = snapshot();
    const anaVideo = before.videos[0]!;
    const anaAudio = before.audios[0]!;
    expect(boundTrackIds(anaVideo)).toEqual(['ana-cam']);
    expect(boundTrackIds(anaAudio)).toEqual(['ana-cam', 'ana-mic']);

    dropAna(room, bumpFeeds);
    const anaTile = anaVideo.closest('[data-call-tile]')!;
    expect(anaTile.getAttribute('data-call-tile')).toBe('camera');
    expect(
      anaTile.querySelector('[data-call-tile-reconnecting]')?.textContent,
    ).toContain('callParticipantReconnecting');
    expectSameNodes(videos(), before.videos);
    expectSameNodes(audios(), before.audios);
    // the audio waits without a source
    expect(anaAudio.srcObject).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    act(() => {
      const again = room.addRemote(ANA_IDENTITY, 'PA_ana_2');
      again.publish(Track.Source.Camera, 'ana-cam-2');
      again.publish(Track.Source.Microphone, 'ana-mic-2');
    });
    bumpFeeds();
    expectSameNodes(videos(), before.videos);
    expectSameNodes(audios(), before.audios);
    expect(boundTrackIds(anaVideo)).toEqual(['ana-cam-2']);
    expect(boundTrackIds(anaAudio)).toEqual(['ana-cam-2', 'ana-mic-2']);
    expect(document.querySelector('[data-call-tile-reconnecting]')).toBeNull();
  });

  it('keeps the <video> of Ana through a returning camera that is still muted, and binds it on unmute', () => {
    vi.useFakeTimers({ toFake: [...FAKE.toFake] });
    const { room, bumpFeeds } = setup();
    const before = snapshot();
    const anaVideo = before.videos[0]!;
    dropAna(room, bumpFeeds);
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    let again!: ReturnType<FakeRoom['addRemote']>;
    let camera!: ReturnType<typeof again.publish>;
    act(() => {
      again = room.addRemote(ANA_IDENTITY, 'PA_ana_2');
      camera = again.publish(Track.Source.Camera, 'ana-cam-2');
      camera.mediaStreamTrack.muted = true;
      again.publish(Track.Source.Microphone, 'ana-mic-2');
    });
    bumpFeeds();
    expectSameNodes(videos(), before.videos);
    act(() => {
      camera.mediaStreamTrack.muted = false;
      again.setMuted(Track.Source.Camera, false);
    });
    bumpFeeds();
    expectSameNodes(videos(), before.videos);
    expect(boundTrackIds(anaVideo)).toEqual(['ana-cam-2']);
  });

  it('drops the tile and the audio once the grace ends without a return', () => {
    vi.useFakeTimers({ toFake: [...FAKE.toFake] });
    const { room, bumpFeeds } = setup();
    const before = snapshot();
    dropAna(room, bumpFeeds);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expectSameNodes(audios(), before.audios);
    expect(
      document.querySelector('[data-call-tile-reconnecting]'),
    ).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(5_200);
    });
    expect(document.querySelector('[data-call-tile-reconnecting]')).toBeNull();
    expect(videos()).toHaveLength(1);
    expect(videos()[0]).toBe(before.videos[1]);
    expect(audios()).toHaveLength(0);
  });

  it('a call end drops a waiting audio sink at once', () => {
    vi.useFakeTimers({ toFake: [...FAKE.toFake] });
    const { room, bumpFeeds, update } = setup();
    dropAna(room, bumpFeeds);
    expect(audios()).toHaveLength(1);
    update({ callState: 'idle' });
    expect(audios()).toHaveLength(0);
  });
});
