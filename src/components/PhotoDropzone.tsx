'use client';

import { useCallback, useRef, useState } from 'react';
import { Upload, ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Photo } from '@/lib/grouping';

interface PhotoDropzoneProps {
  onPhotosLoaded: (photos: Photo[]) => void;
  disabled?: boolean;
}

async function extractTimestamp(file: File): Promise<Date | null> {
  try {
    const exifr = (await import('exifr')).default;
    const exif = await exifr.parse(file);
    const ts = exif?.DateTimeOriginal;
    if (ts instanceof Date) return ts;
    if (typeof ts === 'string') return new Date(ts);
    return null;
  } catch {
    return null;
  }
}

async function fileToPreviewUrl(file: File): Promise<string> {
  const isHeic =
    file.name.toLowerCase().endsWith('.heic') ||
    file.name.toLowerCase().endsWith('.heif');

  if (isHeic) {
    try {
      const heic2any = (await import('heic2any')).default;
      const converted = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.5,
      });
      const blob = Array.isArray(converted) ? converted[0] : converted;
      console.log(`[preview] HEIC converted: ${file.name} → ${(blob.size / 1024).toFixed(0)}KB`);
      return URL.createObjectURL(blob);
    } catch (err) {
      console.warn(`[preview] heic2any failed for ${file.name}:`, err);
      // Fallback: try creating URL directly (Safari handles HEIC natively)
      return URL.createObjectURL(file);
    }
  }

  return URL.createObjectURL(file);
}

export default function PhotoDropzone({
  onPhotosLoaded,
  disabled = false,
}: PhotoDropzoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [loadedCount, setLoadedCount] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFiles = useCallback(
    async (files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((f) =>
        /\.(jpe?g|png|heic|heif)$/i.test(f.name)
      );

      if (imageFiles.length === 0) return;

      setIsProcessing(true);

      // Process files one at a time to avoid memory issues with HEIC conversion
      const photos: Photo[] = [];
      for (const file of imageFiles) {
        const [preview, timestamp] = await Promise.all([
          fileToPreviewUrl(file),
          extractTimestamp(file),
        ]);
        photos.push({
          file,
          preview,
          filename: file.name,
          timestamp,
        });
      }

      setLoadedCount(photos.length);
      setIsProcessing(false);
      onPhotosLoaded(photos);
    },
    [onPhotosLoaded]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      if (disabled) return;
      processFiles(e.dataTransfer.files);
    },
    [disabled, processFiles]
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (!disabled) setIsDragOver(true);
    },
    [disabled]
  );

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleClick = useCallback(() => {
    if (!disabled) fileInputRef.current?.click();
  }, [disabled]);

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files) processFiles(e.target.files);
    },
    [processFiles]
  );

  return (
    <div className="w-full">
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={handleClick}
        className={`
          relative flex min-h-[240px] cursor-pointer flex-col items-center justify-center
          rounded-xl border-2 border-dashed p-8 transition-all
          ${
            isDragOver
              ? 'border-primary bg-primary/5 scale-[1.01]'
              : 'border-muted-foreground/25 hover:border-muted-foreground/50 hover:bg-muted/50'
          }
          ${disabled ? 'pointer-events-none opacity-50' : ''}
        `}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.heic,.heif"
          onChange={handleFileInput}
          className="hidden"
        />

        {isProcessing ? (
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground/25 border-t-primary" />
            <p className="text-sm text-muted-foreground">
              Reading photos...
            </p>
          </div>
        ) : loadedCount > 0 ? (
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
              <ImageIcon className="h-7 w-7 text-primary" />
            </div>
            <p className="text-lg font-medium">
              {loadedCount} photo{loadedCount !== 1 ? 's' : ''} loaded
            </p>
            <p className="text-sm text-muted-foreground">
              Drop more or click to add
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
              <Upload className="h-7 w-7 text-muted-foreground" />
            </div>
            <div className="text-center">
              <p className="text-lg font-medium">
                Drop your photos here
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                HEIC, JPEG, or PNG -- click or drag and drop
              </p>
            </div>
          </div>
        )}
      </div>

      {loadedCount > 0 && !disabled && (
        <div className="mt-4 flex justify-center">
          <Button
            size="lg"
            onClick={(e) => {
              e.stopPropagation();
              // The parent handles this via the step flow
              // This button is wired up from page.tsx
            }}
            className="hidden"
            id="group-score-trigger"
          >
            Group &amp; Score
          </Button>
        </div>
      )}
    </div>
  );
}
