/**
 * Determines whether a remote record should overwrite local state based on tombstone conflict rules:
 * - Never resurrect a locally tombstoned record from an active remote copy.
 * - A remote tombstone always propagates to an active local copy.
 * - If both records are tombstoned, the later deletion timestamp wins.
 * - If both records are active, the newer timestamp wins.
 */
export function shouldApplyRemoteRecord(local: any, mappedRemote: any): boolean {
  if (!local) return true;

  const localDeletedAt = local.deletedAt ? new Date(local.deletedAt).getTime() : 0;
  const remoteDeletedAt = mappedRemote.deletedAt ? new Date(mappedRemote.deletedAt).getTime() : 0;

  // Local tombstone protection: an active remote copy must not overwrite it,
  // even after the local tombstone has already been synced (no resurrection).
  if (local.deletedAt && !mappedRemote.deletedAt) {
    return false;
  }

  // Remote tombstone always wins over an active local copy.
  if (mappedRemote.deletedAt && !local.deletedAt) {
    return true;
  }

  // Both tombstoned: last delete wins.
  if (local.deletedAt && mappedRemote.deletedAt) {
    return remoteDeletedAt >= localDeletedAt;
  }

  // Both active: newer timestamp wins.
  const localUpdated = local.updatedAt || local.updated || local.created || local.createdAt || '';
  const remoteUpdated =
    mappedRemote.updatedAt || mappedRemote.updated || mappedRemote.created || mappedRemote.createdAt || '';

  if (!localUpdated) return true;
  if (!remoteUpdated) return false;

  return new Date(remoteUpdated).getTime() > new Date(localUpdated).getTime();
}
