import {
  ArtifactStoreError,
  isValidStorageKey,
  storageKeyFor,
  type ArtifactStore,
  type StoredArtifact,
} from "../api/empirical/artifact-store-boundary";

const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

/** Private, immutable, content-addressed storage behind the existing boundary. */
export class R2ArtifactStore implements ArtifactStore {
  constructor(private readonly bucket: R2Bucket) {}

  async put(bytes: Uint8Array): Promise<StoredArtifact> {
    const contentHash = await sha256Hex(bytes);
    const storageKey = storageKeyFor(contentHash);
    const existing = await this.bucket.head(storageKey);
    if (existing)
      return {
        storageKey, contentHash, byteSize: bytes.byteLength, created: false,
        rollbackDeletionSafe: false,
      };

    const stored = await this.bucket.put(storageKey, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      sha256: contentHash,
      customMetadata: { contentHash },
    });
    return {
      storageKey,
      contentHash,
      byteSize: bytes.byteLength,
      created: stored !== null,
      // A second request can adopt this hash between PUT and metadata failure.
      // Immediate deletion could then corrupt that committed attachment. A
      // harmless unreferenced content-addressed object is the safe outcome.
      rollbackDeletionSafe: false,
    };
  }

  async read(storageKey: string): Promise<Uint8Array> {
    if (!isValidStorageKey(storageKey))
      throw new ArtifactStoreError(`Refusing an artifact locator: ${storageKey}`);
    const object = await this.bucket.get(storageKey);
    if (!object)
      throw new ArtifactStoreError(`No stored artifact ${storageKey}.`);
    return new Uint8Array(await object.arrayBuffer());
  }

  async remove(storageKey: string): Promise<void> {
    if (!isValidStorageKey(storageKey))
      throw new ArtifactStoreError(`Refusing an artifact locator: ${storageKey}`);
    await this.bucket.delete(storageKey);
  }
}
