/**
 * VQC v6.2 — Cloud Storage Artifact & Orphan Cleanup Service
 * Cleans up private GCS objects when Clips or Snaps are deleted or reprocessed,
 * and provides orphan detection for administrative maintenance.
 */

import fs from 'fs';
import { GCPConfig } from '../config/gcpConfig';
import { CloudStorageService } from './cloudStorageService';
import { ClipRecord, SnapMaster } from '../types/football';

export class StorageCleanupService {
  /**
   * Safely deletes a single GCS object if it exists. Ignores 404 Not Found.
   */
  public static async deleteObjectIfExists(
    storageBucket: string,
    storageObjectPath: string
  ): Promise<boolean> {
    if (!storageBucket || !storageObjectPath) return false;
    if (CloudStorageService.isLocalMediaBucket(storageBucket)) {
      // Development disk storage: only a file that really lives inside VQC_LOCAL_MEDIA_ROOT (resolveLocalMediaPath confines it).
      const localPath = CloudStorageService.resolveLocalMediaPath(storageBucket, storageObjectPath);
      if (!localPath) return false;
      try {
        await fs.promises.unlink(localPath);
        return true;
      } catch (err: any) {
        console.warn(`[StorageCleanupService] Failed to delete the local file ${storageObjectPath}: ${err.message || err}`);
        return false;
      }
    }
    try {
      const storage = GCPConfig.getStorage();
      const bucket = storage.bucket(storageBucket);
      const file = bucket.file(storageObjectPath);
      await file.delete({ ignoreNotFound: true });
      return true;
    } catch (err: any) {
      console.warn(
        `[StorageCleanupService] Failed to delete gs://${storageBucket}/${storageObjectPath}: ${err.message || err}`
      );
      return false;
    }
  }

  /**
   * Deletes all GCS artifacts associated with a SnapMaster (sliced snap sub-clip + all extracted JPEG frames).
   */
  public static async deleteSnapArtifacts(snap: SnapMaster): Promise<number> {
    const defaultBucket = CloudStorageService.defaultStorageBucket(); // 'LOCAL' in development disk mode, else the GCS bucket
    let deletedCount = 0;

    if (snap.snapClipObjectPath) {
      const ok = await this.deleteObjectIfExists(defaultBucket, snap.snapClipObjectPath);
      if (ok) deletedCount++;
    }

    if (Array.isArray(snap.extractedFrames)) {
      for (const frame of snap.extractedFrames) {
        const bucket = frame.storageBucket || defaultBucket;
        if (frame.storageObjectPath) {
          const ok = await this.deleteObjectIfExists(bucket, frame.storageObjectPath);
          if (ok) deletedCount++;
        }
      }
    }

    return deletedCount;
  }

  /**
   * Deletes the original master MP4 in GCS for a ClipRecord.
   */
  public static async deleteClipArtifacts(clip: ClipRecord): Promise<number> {
    if (!clip.storageBucket || !clip.storageObjectPath) return 0;
    const ok = await this.deleteObjectIfExists(clip.storageBucket, clip.storageObjectPath);
    return ok ? 1 : 0;
  }

  /**
   * Scans the user's GCS prefix `vqc-film/users/{userId}/` and identifies any objects
   * not referenced by active ClipRecord or SnapMaster documents.
   */
  public static async findOrphanedObjects(params: {
    userId: string;
    activeClips: ClipRecord[];
    activeSnaps: SnapMaster[];
    deleteOrphans?: boolean;
  }): Promise<{ orphanedPaths: string[]; deletedCount: number }> {
    const bucketName = CloudStorageService.getBucketName();
    if (!bucketName) {
      return { orphanedPaths: [], deletedCount: 0 };
    }

    const referencedPaths = new Set<string>();
    for (const clip of params.activeClips) {
      if (clip.storageObjectPath) referencedPaths.add(clip.storageObjectPath);
    }
    for (const snap of params.activeSnaps) {
      if (snap.snapClipObjectPath) referencedPaths.add(snap.snapClipObjectPath);
      if (Array.isArray(snap.extractedFrames)) {
        for (const frame of snap.extractedFrames) {
          if (frame.storageObjectPath) referencedPaths.add(frame.storageObjectPath);
        }
      }
    }

    const cleanUser = (params.userId || 'user').replace(/[^a-zA-Z0-9._-]/g, '_');
    const prefix = `vqc-film/users/${cleanUser}/`;

    try {
      const storage = GCPConfig.getStorage();
      const bucket = storage.bucket(bucketName);
      const [files] = await bucket.getFiles({ prefix });

      const orphanedPaths: string[] = [];
      let deletedCount = 0;

      for (const f of files) {
        if (!referencedPaths.has(f.name)) {
          orphanedPaths.push(f.name);
          if (params.deleteOrphans) {
            const ok = await this.deleteObjectIfExists(bucketName, f.name);
            if (ok) deletedCount++;
          }
        }
      }

      return { orphanedPaths, deletedCount };
    } catch (err: any) {
      console.warn(`[StorageCleanupService] Orphan scan warning: ${err.message || err}`);
      return { orphanedPaths: [], deletedCount: 0 };
    }
  }
}
