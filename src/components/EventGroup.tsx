'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { Photo } from '@/lib/grouping';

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

interface EventGroupProps {
  result: EventResult;
  photos: Photo[];
}

export default function EventGroup({ result, photos }: EventGroupProps) {
  // Build a map from filename to photo for quick lookup
  const photoMap = new Map<string, Photo>();
  for (const p of photos) {
    photoMap.set(p.filename, p);
  }

  // Sort scores highest first
  const ranked = [...result.scores].sort((a, b) => b.score - a.score);

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-3">
          <CardTitle className="text-lg">{result.event_name}</CardTitle>
          <Badge variant="secondary">
            {result.scores.length} photo{result.scores.length !== 1 ? 's' : ''}
          </Badge>
        </div>
        <CardDescription className="italic">
          &ldquo;{result.reason}&rdquo;
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {ranked.map((entry, index) => {
            const photo = photoMap.get(entry.filename);
            const isFirst = index === 0;

            return (
              <div
                key={entry.filename}
                className={`
                  group relative overflow-hidden rounded-lg
                  ${isFirst ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-background' : ''}
                `}
              >
                {/* Thumbnail */}
                <div className="relative aspect-square bg-muted">
                  {photo ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={photo.preview}
                      alt={entry.filename}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No preview
                    </div>
                  )}

                  {/* Rank number overlay */}
                  <div
                    className={`
                      absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center
                      rounded-full text-xs font-bold shadow-sm
                      ${
                        isFirst
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-black/60 text-white'
                      }
                    `}
                  >
                    {index + 1}
                  </div>

                  {/* Score badge overlay */}
                  <div className="absolute bottom-1.5 right-1.5">
                    <Badge
                      variant={isFirst ? 'default' : 'secondary'}
                      className={`
                        text-xs font-mono shadow-sm
                        ${isFirst ? 'bg-amber-400 text-amber-950 hover:bg-amber-400' : ''}
                      `}
                    >
                      {entry.score}
                    </Badge>
                  </div>
                </div>

                {/* Filename below */}
                <p className="mt-1 truncate px-1 text-[11px] text-muted-foreground">
                  {entry.filename}
                </p>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
