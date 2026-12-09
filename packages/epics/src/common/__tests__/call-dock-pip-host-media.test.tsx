// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import type { Room } from 'livekit-client';
import { Track } from 'livekit-client';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanChatPanelCallStage } from '../human-chat-panel/human-chat-panel-call-stage';
import { useCallDockDocumentPip } from '../use-call-dock-document-pip';
import {
  useStablePortalHost,
  useStablePortalHostFollowsPip,
} from '../use-stable-portal-host';
import {
  FakeRoom,
  installFakeMediaEnvironment,
  type SrcObjectLog,
} from '../human-chat-panel/__tests__/fake-livekit-room';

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

/** A Document PiP window: its own document, `pagehide`, `close()` and the sizes the hook reads. */
class FakePipWindow extends EventTarget {
  readonly document = document.implementation.createHTMLDocument('pip');
  closed = false;
  innerWidth = 480;
  innerHeight = 320;
  /** Where the dock host was at the moment `close()` ran. */
  hostParentAtClose: Node | null | undefined;
  constructor(private readonly hostProbe: () => Node | null) {
    super();
  }
  resizeTo() {}
  resizeBy() {}
  close() {
    this.hostParentAtClose = this.hostProbe();
    this.closed = true;
    this.dispatchEvent(new Event('pagehide'));
  }
}

let media: SrcObjectLog;
let pipWindow: FakePipWindow | null;
let controls: { openPip: () => Promise<boolean>; closePip: () => void };
let hostNode: HTMLDivElement | null;
let hostInPip: boolean;

beforeEach(() => {
  media = installFakeMediaEnvironment();
  pipWindow = null;
  (
    window as unknown as { documentPictureInPicture: unknown }
  ).documentPictureInPicture = {
    requestWindow: async () => {
      pipWindow = new FakePipWindow(() => hostNode?.parentNode ?? null);
      return pipWindow as unknown as Window;
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as { documentPictureInPicture?: unknown })
    .documentPictureInPicture;
  document.head
    .querySelectorAll('link[data-test-sheet]')
    .forEach((n) => n.remove());
  media.restore();
});

function Harness({ room }: { room: FakeRoom }) {
  const dockHost = useStablePortalHost();
  const pip = useCallDockDocumentPip(
    { current: null },
    { width: 480, height: 320 },
    'call',
    { onBeforeClose: dockHost.returnToMain },
  );
  useStablePortalHostFollowsPip(dockHost, pip.pipWindow, pip.stylesReady);
  controls = { openPip: pip.openPip, closePip: pip.closePip };
  hostNode = dockHost.host;
  hostInPip = dockHost.hostInPip;
  if (!dockHost.host) return null;
  return createPortal(
    <HumanChatPanelCallStage
      client={null}
      roomId="!room:hypha.test"
      liveKitRoom={room as unknown as Room}
      callKind="video"
      isLocalVideoMuted={false}
      isMicrophoneMuted={false}
      isScreensharing={false}
      callState="connected"
      feedVersion={0}
      activeSpeakerKey={null}
      currentUserId={ME}
      resolveMemberLabel={(id) => id ?? ''}
      layout="panel"
      panelFlush
      isDocumentPipOpen={dockHost.hostInPip}
    />,
    dockHost.host,
  );
}

function mount() {
  const room = new FakeRoom(`${ME}:tab-me`);
  const ana = room.addRemote('@ana:hypha.test:tab-a', 'PA_ana');
  ana.publish(Track.Source.Camera, 'ana-cam');
  ana.publish(Track.Source.Microphone, 'ana-mic');
  room.localParticipant.publish(Track.Source.Camera, 'me-cam');
  room.localParticipant.publish(Track.Source.Microphone, 'me-mic');
  render(<Harness room={room} />);
}

/** Every video/audio element of the call, wherever it lives (page, host, PiP document). */
function mediaNodes() {
  const docs: Document[] = [document];
  if (pipWindow) docs.push(pipWindow.document);
  const collect = (selector: string) =>
    docs.flatMap((d) => Array.from(d.querySelectorAll(selector)));
  return {
    videos: collect('video') as HTMLVideoElement[],
    audios: collect('audio') as HTMLAudioElement[],
  };
}

/** Identity, not structure: `toEqual` on DOM nodes only compares markup. */
function expectSameNodes(actual: readonly Node[], expected: readonly Node[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((node, i) => expect(node === expected[i]).toBe(true));
}

function assignments(nodes: HTMLMediaElement[]) {
  return nodes.map((el) => media.total(el));
}

describe('call dock host and the Document PiP', () => {
  it('creates one host in the page body and portals the stage into it', () => {
    mount();
    expect(hostNode).not.toBeNull();
    expect(hostNode!.parentNode).toBe(document.body);
    expect(hostNode!.querySelectorAll('video')).toHaveLength(2);
    expect(hostNode!.querySelectorAll('audio')).toHaveLength(0);
    expect(document.body.querySelectorAll(':scope > audio')).toHaveLength(1);
  });

  it('opening the PiP moves the same host and keeps every media element bound once', async () => {
    mount();
    const host = hostNode!;
    const before = mediaNodes();
    const beforeVideoCounts = assignments(before.videos);
    const beforeAudioCounts = assignments(before.audios);
    // each element was bound exactly once before the PiP opens
    expect(beforeVideoCounts).toEqual(before.videos.map(() => 1));
    expect(beforeAudioCounts).toEqual(before.audios.map(() => 1));
    await act(async () => {
      await controls.openPip();
    });
    expect(pipWindow).not.toBeNull();
    expect(hostNode).toBe(host);
    expect(host.parentNode).toBe(pipWindow!.document.body);
    expect(host.ownerDocument).toBe(pipWindow!.document);
    expect(hostInPip).toBe(true);
    const after = mediaNodes();
    expectSameNodes(after.videos, before.videos);
    expectSameNodes(after.audios, before.audios);
    // the audio never left the main document body
    expect(after.audios[0]!.ownerDocument).toBe(document);
    expect(after.audios[0]!.parentNode).toBe(document.body);
    // moving the host to the PiP never re-assigns a media source
    expect(assignments(after.videos)).toEqual(beforeVideoCounts);
    expect(assignments(after.audios)).toEqual(beforeAudioCounts);
  });

  it('keeps the dock in the page until the PiP styles are ready', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // a stylesheet that never finishes loading in the new window
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://styles.hypha.test/never-loads.css';
    link.setAttribute('data-test-sheet', '');
    document.head.appendChild(link);
    mount();
    const host = hostNode!;
    const before = mediaNodes();
    await act(async () => {
      await controls.openPip();
    });
    expect(pipWindow).not.toBeNull();
    expect(host.parentNode).toBe(document.body);
    expect(hostInPip).toBe(false);
    expectSameNodes(mediaNodes().videos, before.videos);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1300);
    });
    expect(host.parentNode).toBe(pipWindow!.document.body);
    expect(hostInPip).toBe(true);
  });

  it('leaves no host behind when the dock unmounts while the PiP is open', async () => {
    mount();
    await act(async () => {
      await controls.openPip();
    });
    expect(hostInPip).toBe(true);
    cleanup();
    expect(
      document.querySelectorAll('[data-hypha-call-dock-host]'),
    ).toHaveLength(0);
    expect(
      pipWindow!.document.querySelectorAll('[data-hypha-call-dock-host]'),
    ).toHaveLength(0);
  });

  it('moves the host back synchronously when the PiP window fires pagehide', async () => {
    mount();
    const host = hostNode!;
    await act(async () => {
      await controls.openPip();
    });
    const inPip = mediaNodes();
    const boundInPip = assignments(inPip.videos);
    // The user closes the window: pagehide is dispatched natively. React state has not run yet,
    // so the node must already be back in the page when the dispatch returns.
    pipWindow!.dispatchEvent(new Event('pagehide'));
    expect(host.parentNode).toBe(document.body);
    expect(host.ownerDocument).toBe(document);
    await act(async () => {});
    expect(hostNode).toBe(host);
    expect(hostInPip).toBe(false);
    const back = mediaNodes();
    expectSameNodes(back.audios, inPip.audios);
    expectSameNodes(back.videos, inPip.videos);
    expect(assignments(back.videos)).toEqual(boundInPip);
  });

  it('moves the host back before the window closes when the dock closes the PiP', async () => {
    mount();
    const host = hostNode!;
    await act(async () => {
      await controls.openPip();
    });
    const win = pipWindow!;
    await act(async () => {
      controls.closePip();
    });
    expect(win.hostParentAtClose).toBe(document.body);
    expect(host.parentNode).toBe(document.body);
    expect(hostInPip).toBe(false);
  });

  it('survives open, close and reopen with the same host and one set of audio sinks', async () => {
    mount();
    const host = hostNode!;
    const audio = mediaNodes().audios;
    for (let i = 0; i < 2; i += 1) {
      await act(async () => {
        await controls.openPip();
      });
      expect(host.parentNode).toBe(pipWindow!.document.body);
      await act(async () => {
        controls.closePip();
      });
      expect(host.parentNode).toBe(document.body);
    }
    expect(hostNode).toBe(host);
    expectSameNodes(mediaNodes().audios, audio);
    expect(assignments(mediaNodes().audios)).toEqual([1]);
  });
});
