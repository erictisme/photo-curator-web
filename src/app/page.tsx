'use client';

import { useState, useCallback } from 'react';
import { Download, Loader2, Camera, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PhotoDropzone from '@/components/PhotoDropzone';
import EventGroup from '@/components/EventGroup';
import { groupByTimestamp, type Photo } from '@/lib/grouping';

interface ScoreEntry {
  filename: string;
  score: number;
}

interface EventResult {
  event_name: string;
  scores: ScoreEntry[];
  best: string;
  reason: string;
}

type Step = 'upload' | 'grouped' | 'scored';

async function resizeAndConvert(file: File, maxPx = 512): Promise<Blob> {
  const isHeic =
    file.name.toLowerCase().endsWith('.heic') ||
    file.name.toLowerCase().endsWith('.heif');

  let blob: Blob = file;

  if (isHeic) {
    try {
      const heic2any = (await import('heic2any')).default;
      const converted = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.7,
      });
      blob = Array.isArray(converted) ? converted[0] : converted;
      console.log(`[resize] HEIC converted: ${file.name} → ${(blob.size / 1024).toFixed(0)}KB`);
    } catch (err) {
      console.warn(`[resize] HEIC conversion failed for ${file.name}, trying direct:`, err);
    }
  }

  // Always resize via canvas to ensure we get a small JPEG
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxPx || height > maxPx) {
        const ratio = Math.min(maxPx / width, maxPx / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (result) => {
          const final = result || blob;
          console.log(`[resize] ${file.name}: ${width}x${height} → ${(final.size / 1024).toFixed(0)}KB`);
          resolve(final);
        },
        'image/jpeg',
        0.6
      );
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => {
      console.warn(`[resize] Canvas load failed for ${file.name}, using raw blob`);
      resolve(blob);
    };
    img.src = URL.createObjectURL(blob);
  });
}

async function fileToBase64(file: File): Promise<string> {
  const resized = await resizeAndConvert(file, 512);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(resized);
  });
}

export default function Home() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [groups, setGroups] = useState<Photo[][]>([]);
  const [results, setResults] = useState<EventResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<Step>('upload');
  const [progress, setProgress] = useState('');

  const handlePhotosLoaded = useCallback((loaded: Photo[]) => {
    setPhotos(loaded);
    setStep('upload');
    setResults([]);
    setGroups([]);
  }, []);

  const handleGroupAndScore = useCallback(async () => {
    if (photos.length === 0) return;

    setLoading(true);
    setStep('grouped');

    // Step 1: Group by timestamp
    const photoGroups = groupByTimestamp(photos, 30);
    setGroups(photoGroups);

    // Step 2: Score each group via the API
    const allResults: EventResult[] = [];

    for (let i = 0; i < photoGroups.length; i++) {
      const group = photoGroups[i];
      setProgress(
        `Scoring group ${i + 1} of ${photoGroups.length} (${group.length} photos)...`
      );

      try {
        // Convert files to base64 (one at a time to avoid memory spikes with HEIC)
        const images: { filename: string; base64: string }[] = [];
        for (const photo of group) {
          const base64 = await fileToBase64(photo.file);
          images.push({ filename: photo.filename, base64 });
        }

        console.log(`[score] Group ${i + 1}: ${images.length} photos, total base64 size: ${(images.reduce((sum, img) => sum + img.base64.length, 0) / 1024).toFixed(0)}KB`);

        // Split into batches of max 8 photos to avoid request size limits
        const MAX_BATCH = 8;
        const batches: typeof images[] = [];
        for (let b = 0; b < images.length; b += MAX_BATCH) {
          batches.push(images.slice(b, b + MAX_BATCH));
        }

        // Score each batch
        const batchResults: EventResult[] = [];
        for (const batch of batches) {
          const response = await fetch('/api/score', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ images: batch }),
          });

          if (!response.ok) {
            const err = await response.json();
            console.error('API error for group', i, err);
            batchResults.push({
              event_name: `Group ${i + 1} (error)`,
              scores: batch.map((p) => ({ filename: p.filename, score: 0 })),
              best: batch[0]?.filename ?? '',
              reason: err.error || 'Scoring failed for this batch.',
            });
            continue;
          }

          const result: EventResult = await response.json();
          batchResults.push(result);
        }

        // If only one batch, use its result directly
        if (batchResults.length === 1) {
          allResults.push(batchResults[0]);
        } else {
          // Merge multiple batch results into one group result
          const mergedScores = batchResults.flatMap((r) => r.scores);
          const bestEntry = mergedScores.reduce((best, entry) =>
            entry.score > best.score ? entry : best
          );
          allResults.push({
            event_name: batchResults[0].event_name,
            scores: mergedScores,
            best: bestEntry.filename,
            reason: batchResults.find((r) => r.best === bestEntry.filename)?.reason || batchResults[0].reason,
          });
        }
      } catch (err) {
        console.error('Fetch error for group', i, err);
        allResults.push({
          event_name: `Group ${i + 1} (error)`,
          scores: group.map((p) => ({ filename: p.filename, score: 0 })),
          best: group[0]?.filename ?? '',
          reason: 'Network error while scoring this group.',
        });
      }
    }

    setResults(allResults);
    setStep('scored');
    setLoading(false);
    setProgress('');
  }, [photos]);

  const handleDownloadCurated = useCallback(async () => {
    if (results.length === 0) return;

    // Collect the best photo from each group
    const bestFilenames = results.map((r) => r.best);
    const bestPhotos = photos.filter((p) =>
      bestFilenames.includes(p.filename)
    );

    if (bestPhotos.length === 0) return;

    // If only one photo, download directly
    if (bestPhotos.length === 1) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(bestPhotos[0].file);
      link.download = bestPhotos[0].filename;
      link.click();
      URL.revokeObjectURL(link.href);
      return;
    }

    // Multiple photos: zip them up
    const JSZip = (await import('jszip')).default;
    const { saveAs } = await import('file-saver');

    const zip = new JSZip();
    for (const photo of bestPhotos) {
      zip.file(photo.filename, photo.file);
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    saveAs(blob, 'curated-photos.zip');
  }, [results, photos]);

  const handleStartOver = useCallback(() => {
    // Revoke preview URLs to free memory
    for (const photo of photos) {
      URL.revokeObjectURL(photo.preview);
    }
    setPhotos([]);
    setGroups([]);
    setResults([]);
    setStep('upload');
    setLoading(false);
    setProgress('');
  }, [photos]);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-10 text-center">
          <div className="mb-4 flex items-center justify-center gap-3">
            <Camera className="h-8 w-8 text-primary" />
            <h1 className="text-4xl font-bold tracking-tight">Photo Curator</h1>
          </div>
          <p className="text-lg text-muted-foreground">
            Drop your photos. AI picks the best ones.
          </p>
        </div>

        {/* Upload step */}
        {step === 'upload' && (
          <div className="space-y-6">
            <PhotoDropzone
              onPhotosLoaded={handlePhotosLoaded}
              disabled={loading}
            />

            {photos.length > 0 && (
              <div className="flex flex-col items-center gap-4">
                {/* Preview thumbnails */}
                <div className="flex flex-wrap justify-center gap-2">
                  {photos.slice(0, 12).map((photo) => (
                    <div
                      key={photo.filename}
                      className="h-16 w-16 overflow-hidden rounded-md bg-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.preview}
                        alt={photo.filename}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ))}
                  {photos.length > 12 && (
                    <div className="flex h-16 w-16 items-center justify-center rounded-md bg-muted text-sm text-muted-foreground">
                      +{photos.length - 12}
                    </div>
                  )}
                </div>

                <Button
                  size="lg"
                  onClick={handleGroupAndScore}
                  disabled={loading}
                  className="px-8"
                >
                  Group &amp; Score
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Loading / grouped step */}
        {step === 'grouped' && loading && (
          <div className="space-y-6">
            <div className="flex flex-col items-center gap-4 py-16">
              <Loader2 className="h-10 w-10 animate-spin text-primary" />
              <div className="text-center">
                <p className="text-lg font-medium">Analyzing your photos...</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {progress || 'Grouping by timestamp...'}
                </p>
              </div>
            </div>

            {/* Show groups as they're formed */}
            {groups.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">
                  Found {groups.length} group{groups.length !== 1 ? 's' : ''}:
                </p>
                {groups.map((group, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3"
                  >
                    <span className="text-sm font-medium">
                      Group {i + 1}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {group.length} photo{group.length !== 1 ? 's' : ''}
                    </span>
                    {results[i] ? (
                      <span className="text-sm text-green-600 dark:text-green-400">
                        Scored
                      </span>
                    ) : (
                      <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Scored step: show results */}
        {step === 'scored' && (
          <div className="space-y-6">
            {/* Action bar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <Button variant="ghost" onClick={handleStartOver}>
                <ArrowLeft className="h-4 w-4" />
                Start Over
              </Button>

              <Button onClick={handleDownloadCurated} className="gap-2">
                <Download className="h-4 w-4" />
                Download Curated ({results.length} photo{results.length !== 1 ? 's' : ''})
              </Button>
            </div>

            {/* Event groups */}
            <div className="space-y-6">
              {results.map((result, i) => (
                <EventGroup
                  key={i}
                  result={result}
                  photos={groups[i] || []}
                />
              ))}
            </div>

            {/* Bottom action */}
            <div className="flex justify-center pt-4">
              <Button
                size="lg"
                onClick={handleDownloadCurated}
                className="gap-2 px-8"
              >
                <Download className="h-4 w-4" />
                Download Curated Photos
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
