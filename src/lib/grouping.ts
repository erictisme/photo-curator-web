export interface Photo {
  file: File;
  preview: string;
  filename: string;
  timestamp: Date | null;
}

/**
 * Groups photos by time proximity.
 * Sorts by timestamp, then starts a new group whenever the gap between
 * consecutive photos exceeds `gapMinutes`.
 * Photos with no timestamp go into their own group at the end.
 */
export function groupByTimestamp(
  photos: Photo[],
  gapMinutes: number = 30
): Photo[][] {
  const withTimestamp = photos.filter((p) => p.timestamp !== null);
  const withoutTimestamp = photos.filter((p) => p.timestamp === null);

  // Sort by timestamp ascending
  withTimestamp.sort(
    (a, b) => a.timestamp!.getTime() - b.timestamp!.getTime()
  );

  const groups: Photo[][] = [];
  let currentGroup: Photo[] = [];

  for (const photo of withTimestamp) {
    if (currentGroup.length === 0) {
      currentGroup.push(photo);
      continue;
    }

    const lastTimestamp = currentGroup[currentGroup.length - 1].timestamp!;
    const gapMs = photo.timestamp!.getTime() - lastTimestamp.getTime();
    const gapMins = gapMs / (1000 * 60);

    if (gapMins > gapMinutes) {
      // Gap is too big — start a new group
      groups.push(currentGroup);
      currentGroup = [photo];
    } else {
      currentGroup.push(photo);
    }
  }

  // Push the last group if it has photos
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  // Photos without timestamps get their own group
  if (withoutTimestamp.length > 0) {
    groups.push(withoutTimestamp);
  }

  return groups;
}
