/** The only thing the rest of the app knows about video calls. Replace the adapter, not the app. */
export interface VideoProvider {
  /**
   * Makes a private room with the given name, or returns the one that already has it.
   * Calling it again with the same name must be safe.
   */
  createRoom(input: CreateRoomInput): Promise<VideoRoom>;
  /** Removes a room. A room that is already gone is a success. */
  deleteRoom(roomName: string): Promise<void>;
  /** A short-lived pass for one person in one room. */
  createMeetingToken(input: MeetingTokenInput): Promise<string>;
}

export interface CreateRoomInput {
  name: string;
  /** Nobody can join before this. */
  notBefore: Date;
  /** Nobody can join after this. */
  expiresAt: Date;
  maxParticipants: number;
}

export interface VideoRoom {
  name: string;
  url: string;
}

export interface MeetingTokenInput {
  roomName: string;
  role: 'buyer' | 'seller';
  notBefore: Date;
  expiresAt: Date;
}

/** The provider could not do it right now; trying again later may work. */
export class VideoProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'VideoProviderError';
  }
}
