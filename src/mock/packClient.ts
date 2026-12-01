// An in-memory Matrix client for the emoji board mocks: rooms with power levels and image packs,
// your own pack in account data, and uploads. Writes come back through the same events the app
// subscribes to, so the board updates as it would against a server. Not part of the app build.
import { ComponentProps } from 'react';
import { MatrixClientProvider } from '../app/hooks/useMatrixClient';

type Client = NonNullable<ComponentProps<typeof MatrixClientProvider>['value']>;
export type Content = Record<string, unknown>;
type Listener = (...args: unknown[]) => void;

const ACCOUNT_DATA_EVENT = 'accountData';
const ROOM_STATE_EVENT = 'RoomState.events';

export type MockRoomSpec = {
  roomId: string;
  name: string;
  space?: boolean;
  /** Your power level in the room; 50 may change packs. */
  myPower: number;
  /** Image packs by state key. */
  packs?: Record<string, Content>;
};

export type PackClientOptions = {
  userId: string;
  rooms: MockRoomSpec[];
  /** Your own pack's content, if you have one. */
  userPack?: Content;
  /** How long an upload takes, in ms. */
  uploadMs?: number;
  /** Every write to a pack fails. */
  failWrites?: boolean;
  /** Every upload fails. */
  failUploads?: boolean;
  /** The picture for a seeded image, `mxc://mock/<name>`. */
  imageUrl: (name: string) => string;
};

let eventCount = 0;
const mockEvent = (type: string, content: Content, roomId?: string, stateKey?: string) => {
  eventCount += 1;
  const id = `$mock${eventCount}`;
  return {
    event: { sender: '@admin:example.org', type, content, state_key: stateKey },
    getId: () => id,
    getType: () => type,
    getContent: () => content,
    getRoomId: () => roomId,
    getStateKey: () => stateKey,
    getSender: () => '@admin:example.org',
    getTs: () => Date.now(),
  };
};
type MockEvent = ReturnType<typeof mockEvent>;

const later = (ms: number) =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });

export function createPackClient(options: PackClientOptions) {
  const { userId, uploadMs = 1200, failWrites, failUploads, imageUrl } = options;

  const rooms = options.rooms.map((spec) => ({
    ...spec,
    state: new Map<string, Map<string, MockEvent>>(),
  }));
  type MockRoom = typeof rooms[number];
  const setState = (room: MockRoom, type: string, stateKey: string, content: Content) => {
    const ev = mockEvent(type, content, room.roomId, stateKey);
    const byKey = room.state.get(type) ?? new Map<string, MockEvent>();
    const prev = byKey.get(stateKey) ?? null;
    byKey.set(stateKey, ev);
    room.state.set(type, byKey);
    return { ev, prev };
  };
  rooms.forEach((room) => {
    setState(room, 'm.room.create', '', { room_version: '10' });
    setState(room, 'm.room.power_levels', '', {
      users: { [userId]: room.myPower },
      state_default: 50,
    });
    Object.entries(room.packs ?? {}).forEach(([stateKey, content]) =>
      setState(room, 'im.ponies.room_emotes', stateKey, content)
    );
  });

  const accountData = new Map<string, MockEvent>();
  if (options.userPack) {
    accountData.set('im.ponies.user_emotes', mockEvent('im.ponies.user_emotes', options.userPack));
  }

  const listeners = new Map<string, Set<Listener>>();
  const emit = (name: string, ...args: unknown[]) =>
    listeners.get(name)?.forEach((listener) => listener(...args));

  const makeRoom = (room: MockRoom) => {
    const state = {
      getStateEvents: (type: string, stateKey?: string) => {
        const byKey = room.state.get(type);
        if (stateKey === undefined) return byKey ? Array.from(byKey.values()) : [];
        return byKey?.get(stateKey) ?? null;
      },
    };
    return {
      roomId: room.roomId,
      name: room.name,
      getMyMembership: () => 'join',
      isSpaceRoom: () => !!room.space,
      getLiveTimeline: () => ({ getState: () => state }),
      currentState: state,
    };
  };
  const roomObjects = new Map(rooms.map((room) => [room.roomId, makeRoom(room)]));
  const uploads = new Map<string, string>();
  const cancelled = new Set<unknown>();

  const mx = {
    getUserId: () => userId,
    getSafeUserId: () => userId,
    getRoom: (roomId: string) => roomObjects.get(roomId) ?? null,
    getRooms: () => Array.from(roomObjects.values()),
    getAccountData: (type: string) => accountData.get(type),
    setAccountData: async (type: string, content: Content) => {
      await later(150);
      if (failWrites) throw new Error('The server is unreachable');
      const ev = mockEvent(type, content);
      accountData.set(type, ev);
      emit(ACCOUNT_DATA_EVENT, ev);
      return {};
    },
    sendStateEvent: async (roomId: string, type: string, content: Content, stateKey: string) => {
      await later(150);
      if (failWrites) throw new Error('The server is unreachable');
      const room = rooms.find((r) => r.roomId === roomId);
      if (!room) throw new Error('Unknown room');
      const { ev, prev } = setState(room, type, stateKey, content);
      emit(ROOM_STATE_EVENT, ev, roomObjects.get(roomId)?.currentState, prev);
      return { event_id: ev.getId() };
    },
    uploadContent: (file: File, opts?: { progressHandler?: Listener }) => {
      let promise: Promise<{ content_uri: string }>;
      const run = async () => {
        const steps = 4;
        for (let i = 1; i <= steps; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await later(uploadMs / steps);
          if (cancelled.has(promise)) throw new Error('Upload cancelled');
          if (failUploads && i === steps / 2) throw new Error('The server is unreachable');
          opts?.progressHandler?.({ loaded: (file.size * i) / steps, total: file.size });
        }
        const mxc = `mxc://mock/upload-${uploads.size + 1}`;
        uploads.set(mxc, URL.createObjectURL(file));
        return { content_uri: mxc };
      };
      promise = run();
      return promise;
    },
    cancelUpload: (promise: unknown) => {
      cancelled.add(promise);
      return true;
    },
    mxcUrlToHttp: (mxc: string) => uploads.get(mxc) ?? imageUrl(mxc.replace('mxc://mock/', '')),
    on: (name: string, listener: Listener) => {
      const set = listeners.get(name) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(name, set);
    },
    removeListener: (name: string, listener: Listener) => {
      listeners.get(name)?.delete(listener);
    },
  } as unknown as Client;

  /** The rooms to pass to the board as `imagePackRooms`. */
  const roomsById = (...roomIds: string[]) =>
    roomIds.map((roomId) => roomObjects.get(roomId)) as never[];

  return { mx, roomsById };
}
