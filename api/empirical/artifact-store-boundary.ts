export interface StoredArtifact {
  storageKey: string;
  contentHash: string;
  byteSize: number;
  /** False when these exact bytes were already stored. Rollback must not delete those. */
  created: boolean;
  /**
   * True only when immediate rollback deletion cannot race with another
   * request adopting these bytes. Local synchronous storage has that property;
   * distributed object storage does not.
   */
  rollbackDeletionSafe: boolean;
}

export interface ArtifactStore {
  put(bytes: Uint8Array): Promise<StoredArtifact>;
  read(storageKey: string): Promise<Uint8Array>;
  /** Undo of a put that created bytes. Never a general evidence-deletion API. */
  remove(storageKey: string): Promise<void>;
}

export class ArtifactStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactStoreError";
  }
}

export const storageKeyFor = (contentHash: string): string =>
  `${contentHash.slice(0, 2)}/${contentHash.slice(2, 4)}/${contentHash}`;

const KEY_PATTERN = /^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}$/;

export const isValidStorageKey = (key: string): boolean => KEY_PATTERN.test(key);
