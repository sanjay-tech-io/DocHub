import { VideoProviderError, type VideoProvider } from './provider.js';
import type { CreateRoomInput, MeetingTokenInput } from './provider.js';

/** In-memory provider for tests and local development. It never contacts anyone. */
export interface FakeVideoProvider extends VideoProvider {
  rooms: Map<string, CreateRoomInput>;
  tokens: MeetingTokenInput[];
  calls: { createRoom: number; deleteRoom: number; createMeetingToken: number };
  /** While true every call fails as if the provider were down. */
  down: boolean;
}

export function createFakeVideoProvider(): FakeVideoProvider {
  const fake: FakeVideoProvider = {
    rooms: new Map(),
    tokens: [],
    calls: { createRoom: 0, deleteRoom: 0, createMeetingToken: 0 },
    down: false,
    createRoom(input) {
      fake.calls.createRoom++;
      if (fake.down) return Promise.reject(new VideoProviderError('provider is down', true));
      fake.rooms.set(input.name, input);
      return Promise.resolve({ name: input.name, url: `https://fake.example/${input.name}` });
    },
    deleteRoom(name) {
      fake.calls.deleteRoom++;
      if (fake.down) return Promise.reject(new VideoProviderError('provider is down', true));
      fake.rooms.delete(name);
      return Promise.resolve();
    },
    createMeetingToken(input) {
      fake.calls.createMeetingToken++;
      if (fake.down) return Promise.reject(new VideoProviderError('provider is down', true));
      if (!fake.rooms.has(input.roomName)) {
        return Promise.reject(new VideoProviderError('room does not exist', false));
      }
      fake.tokens.push(input);
      return Promise.resolve(`fake-meeting-token-${String(fake.tokens.length)}`);
    },
  };
  return fake;
}
