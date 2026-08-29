import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";

import {
  ArtifactStoreError,
  isValidStorageKey,
  storageKeyFor,
  type ArtifactStore,
  type StoredArtifact,
} from "./artifact-store-boundary";

export {
  ArtifactStoreError,
  isValidStorageKey,
  storageKeyFor,
  type ArtifactStore,
  type StoredArtifact,
} from "./artifact-store-boundary";

/**
 * Immutable bytes on the local filesystem, addressed by their own content.
 *
 * SQLite owns identity, relation and metadata. This owns the bytes, and the two
 * halves meet at ONE value: a storage key this module generates.
 *
 * THE ORIGINAL FILENAME IS NEVER PART OF A PATH. It is a label the roaster
 * recognises, and it arrives from a browser, so treating it as a location is
 * how `../../.ssh/authorized_keys` gets written. A key here is derived only
 * from the SHA-256 of the file's own bytes, which cannot contain a separator,
 * a traversal segment or a drive letter.
 *
 * Content addressing also settles the collision question rather than managing
 * it: two roasters uploading `Screenshot 2026-08-28.png` produce two different
 * keys unless the files are byte-identical, in which case they are the same
 * artifact and sharing it overwrites nothing.
 *
 * Once written, bytes never change. Replacing an artifact means attaching
 * another one, and the record it replaces stays readable.
 */

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * Two nesting levels so one directory never holds a hundred thousand entries.
 * Both come from the hash, so the whole key is 64 hex characters and slashes.
 */
/**
 * The only gate between a stored key and a filesystem path.
 *
 * It is an allow-list, not a blocklist: nothing that is not exactly this shape
 * is a key, so `..`, an absolute path, a URL-encoded separator and a symlink
 * name all fail the same way — by not being 64 hex characters.
 */
export class FilesystemArtifactStore implements ArtifactStore {
  readonly #root: string;
  readonly #temporary: string;

  constructor(root: string) {
    this.#root = resolve(root);
    this.#temporary = join(this.#root, "tmp");
    mkdirSync(this.#temporary, { recursive: true });
  }

  /**
   * Write, then publish.
   *
   * The bytes land in a temporary file first and are RENAMED into place, which
   * is atomic within a filesystem. A crash mid-write therefore leaves a stray
   * temp file rather than a half-written artifact that a later read would
   * happily return as evidence.
   */
  put(bytes: Uint8Array): Promise<StoredArtifact> {
    const contentHash = sha256Hex(bytes);
    const storageKey = storageKeyFor(contentHash);
    const target = this.#resolveKey(storageKey);

    if (exists(target))
      return Promise.resolve({
        storageKey,
        contentHash,
        byteSize: bytes.byteLength,
        created: false,
        rollbackDeletionSafe: true,
      });

    const staging = join(this.#temporary, randomUUID());
    writeFileSync(staging, bytes, { flush: true });
    try {
      mkdirSync(join(target, ".."), { recursive: true });
      renameSync(staging, target);
    } catch (error) {
      rmSync(staging, { force: true });
      throw error;
    }
    return Promise.resolve({
      storageKey,
      contentHash,
      byteSize: bytes.byteLength,
      created: true,
      rollbackDeletionSafe: true,
    });
  }

  // `async` deliberately: #resolveKey throws, and a synchronous throw from a
  // promise-returning method makes a refused locator fail differently from a
  // missing file — so callers would need two error paths for one question.
  async read(storageKey: string): Promise<Uint8Array> {
    const path = this.#resolveKey(storageKey);
    if (!exists(path))
      throw new ArtifactStoreError(`No stored artifact ${storageKey}.`);
    return new Uint8Array(readFileSync(path));
  }

  async remove(storageKey: string): Promise<void> {
    rmSync(this.#resolveKey(storageKey), { force: true });
  }

  /**
   * Key to path, with the escape check kept even though the pattern above
   * already makes escaping impossible. Two independent checks cost nothing and
   * the failure they guard against is somebody loosening the pattern later.
   */
  #resolveKey(storageKey: string): string {
    if (!isValidStorageKey(storageKey) || isAbsolute(storageKey))
      throw new ArtifactStoreError(`Refusing an artifact locator: ${storageKey}`);
    const path = resolve(this.#root, storageKey);
    if (!path.startsWith(this.#root + sep))
      throw new ArtifactStoreError(`Artifact locator escapes the store: ${storageKey}`);
    return path;
  }
}

const exists = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
