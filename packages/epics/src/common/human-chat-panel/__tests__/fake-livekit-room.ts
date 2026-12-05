import { EventEmitter } from 'node:events';
import { ParticipantEvent, Track, TrackEvent } from 'livekit-client';

/**
 * Test doubles for the pieces of LiveKit and the browser media stack that the call feeds and
 * tiles touch: a room with EventEmitter participants and fake tracks, plus `MediaStream`,
 * `MediaStreamTrack` and `srcObject` recording for jsdom (which has none of them).
 */

export class FakeMediaStreamTrack {
  readyState: 'live' | 'ended' = 'live';
  enabled = true;
  muted = false;
  constructor(
    public readonly id: string,
    public readonly kind: 'audio' | 'video',
  ) {}
  addEventListener(): void {}
  removeEventListener(): void {}
  stop(): void {
    this.readyState = 'ended';
  }
}

export class FakeMediaStream {
  private readonly tracks: FakeMediaStreamTrack[];
  constructor(tracks: FakeMediaStreamTrack[] = []) {
    this.tracks = [...tracks];
  }
  getTracks() {
    return [...this.tracks];
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

export class FakeTrack extends EventEmitter {
  mediaStreamTrack: FakeMediaStreamTrack;
  constructor(public readonly source: Track.Source, id: string) {
    super();
    this.setMaxListeners(0);
    const isAudio =
      source === Track.Source.Microphone ||
      source === Track.Source.ScreenShareAudio;
    this.mediaStreamTrack = new FakeMediaStreamTrack(
      id,
      isAudio ? 'audio' : 'video',
    );
  }
  attached = new Set<unknown>();
  attach(el: HTMLMediaElement) {
    this.attached.add(el);
    return el;
  }
  detach(el: HTMLMediaElement) {
    this.attached.delete(el);
    return [el];
  }
  /** What LiveKit's `restartTrack` does: a new media track in the same publication. */
  restart(id: string) {
    const { kind } = this.mediaStreamTrack;
    this.mediaStreamTrack.stop();
    this.mediaStreamTrack = new FakeMediaStreamTrack(id, kind);
    this.emit(TrackEvent.Restarted, this);
  }
}

export class FakePublication {
  isMuted = false;
  dimensions = { width: 640, height: 360 };
  trackSid: string;
  constructor(
    public readonly source: Track.Source,
    public track: FakeTrack | undefined,
  ) {
    this.trackSid = `TR_${source}`;
  }
}

export class FakeParticipant extends EventEmitter {
  readonly trackPublications = new Map<string, FakePublication>();
  metadata: string | undefined;
  constructor(
    public identity: string,
    public sid: string,
    private readonly local: boolean,
  ) {
    super();
    this.setMaxListeners(0);
  }

  getTrackPublication(source: Track.Source) {
    for (const pub of this.trackPublications.values()) {
      if (pub.source === source) return pub;
    }
    return undefined;
  }

  /** Publish (or replace) the track of one source; fires the event LiveKit fires. */
  publish(source: Track.Source, trackId: string): FakeTrack {
    const track = new FakeTrack(source, trackId);
    const pub = new FakePublication(source, track);
    this.trackPublications.set(source, pub);
    this.emit(
      this.local
        ? ParticipantEvent.LocalTrackPublished
        : ParticipantEvent.TrackSubscribed,
      ...(this.local ? [pub] : [track, pub]),
    );
    return track;
  }

  /** Takes over an existing publication and its track objects (a reconnect that keeps them). */
  adopt(pub: FakePublication): FakeTrack | undefined {
    this.trackPublications.set(pub.source, pub);
    this.emit(
      this.local
        ? ParticipantEvent.LocalTrackPublished
        : ParticipantEvent.TrackSubscribed,
      ...(this.local ? [pub] : [pub.track, pub]),
    );
    return pub.track;
  }

  unpublish(source: Track.Source) {
    const pub = this.getTrackPublication(source);
    if (!pub) return;
    this.trackPublications.delete(source);
    this.emit(
      this.local
        ? ParticipantEvent.LocalTrackUnpublished
        : ParticipantEvent.TrackUnpublished,
      pub,
    );
  }

  setMuted(source: Track.Source, muted: boolean) {
    const pub = this.getTrackPublication(source);
    if (!pub) return;
    pub.isMuted = muted;
    this.emit(
      muted ? ParticipantEvent.TrackMuted : ParticipantEvent.TrackUnmuted,
      pub,
    );
  }

  setSpeaking(speaking: boolean) {
    this.emit(ParticipantEvent.IsSpeakingChanged, speaking);
  }

  listenerTotal(): number {
    return this.eventNames().reduce(
      (n, name) => n + this.listenerCount(name),
      0,
    );
  }
}

export class FakeRoom {
  readonly localParticipant: FakeParticipant;
  readonly remoteParticipants = new Map<string, FakeParticipant>();
  constructor(localIdentity: string) {
    this.localParticipant = new FakeParticipant(
      localIdentity,
      'PA_local',
      true,
    );
  }
  addRemote(identity: string, sid: string): FakeParticipant {
    const participant = new FakeParticipant(identity, sid, false);
    this.remoteParticipants.set(sid, participant);
    return participant;
  }
  /**
   * The participant drops out (network loss, tab closed): LiveKit removes it from the room and
   * its remote tracks end. Returns the removed participant.
   */
  removeRemote(sid: string): FakeParticipant | undefined {
    const participant = this.remoteParticipants.get(sid);
    this.remoteParticipants.delete(sid);
    for (const pub of participant?.trackPublications.values() ?? []) {
      pub.track?.mediaStreamTrack.stop();
    }
    return participant;
  }
  /** Full reconnect: LiveKit drops the remote participants and recreates them with new sids. */
  recreateRemote(oldSid: string, newSid: string): FakeParticipant {
    const old = this.remoteParticipants.get(oldSid);
    this.remoteParticipants.delete(oldSid);
    return this.addRemote(old!.identity, newSid);
  }
}

/** `srcObject` assignments per element, plus `play()` as a resolved no-op. */
export type SrcObjectLog = {
  assignments: Map<HTMLMediaElement, unknown[]>;
  total(element: HTMLMediaElement): number;
  /** Reports a new size to every observed element (the call stage canvas measures itself). */
  resizeStage(width: number, height: number): void;
  restore(): void;
};

type FakeResizeCallback = (
  entries: Array<{
    target: Element;
    contentRect: { width: number; height: number };
  }>,
  observer: unknown,
) => void;

/**
 * `ResizeObserver` for jsdom (which has no layout): every observed element reports the stage
 * size; `null` reports nothing until `resizeStage` (an unmeasured stage).
 */
function createFakeResizeObserver(
  getSize: () => { width: number; height: number } | null,
) {
  const live = new Set<{ notify(): void }>();
  class FakeResizeObserver {
    private readonly targets = new Set<Element>();
    constructor(private readonly callback: FakeResizeCallback) {}
    observe(target: Element) {
      this.targets.add(target);
      live.add(this);
      this.notifyOne(target);
    }
    unobserve(target: Element) {
      this.targets.delete(target);
    }
    disconnect() {
      this.targets.clear();
      live.delete(this);
    }
    notify() {
      for (const target of this.targets) this.notifyOne(target);
    }
    private notifyOne(target: Element) {
      const size = getSize();
      if (!size) return;
      this.callback([{ target, contentRect: size }], this);
    }
  }
  return {
    Observer: FakeResizeObserver,
    notifyAll: () => {
      for (const observer of [...live]) observer.notify();
    },
  };
}

export function installFakeMediaEnvironment(options?: {
  /** Size every observed element reports; `null` = not measured until `resizeStage`. */
  stageSize?: { width: number; height: number } | null;
}): SrcObjectLog {
  const g = globalThis as unknown as Record<string, unknown>;
  g.MediaStream = FakeMediaStream;
  g.MediaStreamTrack = FakeMediaStreamTrack;
  const proto = HTMLMediaElement.prototype;
  const assignments = new Map<HTMLMediaElement, unknown[]>();
  const values = new WeakMap<HTMLMediaElement, unknown>();
  const originalPlay = proto.play;
  Object.defineProperty(proto, 'srcObject', {
    configurable: true,
    get(this: HTMLMediaElement) {
      return values.get(this) ?? null;
    },
    set(this: HTMLMediaElement, value: unknown) {
      values.set(this, value);
      const list = assignments.get(this) ?? [];
      list.push(value);
      assignments.set(this, list);
    },
  });
  proto.play = () => Promise.resolve();
  const w = window as unknown as Record<string, unknown>;
  const hadMatchMedia = typeof window.matchMedia === 'function';
  const originalResizeObserver = w.ResizeObserver;
  if (!hadMatchMedia) {
    w.matchMedia = () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
  }
  let stageSize =
    options?.stageSize === undefined
      ? { width: 1280, height: 720 }
      : options.stageSize;
  const resize = createFakeResizeObserver(() => stageSize);
  w.ResizeObserver = resize.Observer;
  return {
    assignments,
    total: (element) => assignments.get(element)?.length ?? 0,
    resizeStage(width, height) {
      stageSize = { width, height };
      resize.notifyAll();
    },
    restore() {
      delete g.MediaStream;
      delete g.MediaStreamTrack;
      delete (proto as unknown as Record<string, unknown>).srcObject;
      proto.play = originalPlay;
      if (!hadMatchMedia) delete w.matchMedia;
      if (originalResizeObserver === undefined) delete w.ResizeObserver;
      else w.ResizeObserver = originalResizeObserver;
    },
  };
}
