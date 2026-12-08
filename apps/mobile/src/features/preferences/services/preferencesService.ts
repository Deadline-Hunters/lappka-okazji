import AsyncStorage from "@react-native-async-storage/async-storage";

import { DEFAULT_PREFERENCES, type UserPreferencesDto } from "../types";

const STORAGE_KEY = "lappka.preferences.v1";

export interface IPreferencesService {
  getPreferences(): Promise<UserPreferencesDto>;
  savePreferences(preferences: UserPreferencesDto): Promise<void>;
  waitForPendingWrites(): Promise<void>;
}

/**
 * Stores preferences on the device until the Supabase `preferences` table exists.
 * The interface matches the future remote version:
 * `supabase.from('preferences').select().eq('user_id', uid).single()` / `.upsert(...)`.
 */
export class LocalPreferencesService implements IPreferencesService {
  // Tail of the write queue: every save starts only after the previous one
  // settled, so storage always ends up with the last value that was requested.
  private writeQueue: Promise<void> = Promise.resolve();

  async getPreferences(): Promise<UserPreferencesDto> {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);

    try {
      const saved = stored
        ? (JSON.parse(stored) as Partial<UserPreferencesDto>)
        : {};
      // Merge over the defaults so fields added in later versions get a value.
      return { ...DEFAULT_PREFERENCES, ...saved };
    } catch {
      // Corrupted entry: start from the defaults instead of failing the screen.
      return DEFAULT_PREFERENCES;
    }
  }

  savePreferences(preferences: UserPreferencesDto): Promise<void> {
    // Serialize the snapshot now, so later mutations cannot leak into this write.
    const serialized = JSON.stringify(preferences);
    const write = this.writeQueue.then(() =>
      AsyncStorage.setItem(STORAGE_KEY, serialized),
    );
    // A failed write must not block the writes queued behind it.
    this.writeQueue = write.catch(() => undefined);
    return write;
  }

  async waitForPendingWrites(): Promise<void> {
    // Writes may be queued while waiting, so wait until the queue stays idle.
    let tail: Promise<void>;
    do {
      tail = this.writeQueue;
      await tail;
    } while (tail !== this.writeQueue);
  }
}

export const preferencesService: IPreferencesService =
  new LocalPreferencesService();
