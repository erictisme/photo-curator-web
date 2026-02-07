import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';

interface ImageInput {
  filename: string;
  base64: string;
}

interface RequestBody {
  images: ImageInput[];
}

interface ClaudeScoreResponse {
  event_name: string;
  scores: number[];
  best_index: number;
  reason: string;
}

const SCORING_PROMPT = `You are a PARENT picking your favorite photos to frame on the wall — NOT a photography contest judge. You care about the FEELING of the photo, not whether it's technically perfect.

I'm giving you a set of photos taken around the same time (same event).

For each photo (numbered starting at 1), score based on these priorities (in order of importance):
1. EXPRESSION & PERSONALITY (highest weight) — cheeky smiles, genuine laughs, playful looks, mischievous expressions, candid moments that show who someone really is
2. EMOTIONAL STORYTELLING — does this photo capture a feeling you'd want to remember? A moment that tells a story? The kind of photo that makes you smile years later?
3. CUTENESS & CHARM — especially for babies, kids, and pets. The 'aww' factor. Messy faces, curious eyes, silly poses are GOOD things.
4. TECHNICAL QUALITY (lowest weight, tiebreaker only) — sharpness, lighting, composition. Only matters if two photos are equally charming.

IMPORTANT: A slightly blurry photo of a genuinely funny expression beats a perfectly sharp photo of a neutral face. Personality > perfection.

Respond in STRICT JSON (no markdown, no code fences) with exactly this format:
{
  "event_name": "Short Descriptive Name (2-4 words)",
  "scores": [85, 72, 91],
  "best_index": 3,
  "reason": "One sentence explaining the EMOTIONAL quality that makes the best photo special"
}

Rules:
- event_name should describe WHAT is happening (e.g. 'Beach Sunset', 'Family Dinner')
- scores is a list of integers 0-100, one per photo, in order
- best_index is 1-based (first photo = 1)
- If there's only 1 photo, still score it and pick it as best
- In your reason, describe the FEELING, not the technical quality`;

function guessMediaType(
  _filename: string
): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  // All images are converted to JPEG on the client side before being sent here
  // (including HEIC files), so always return image/jpeg
  return 'image/jpeg';
}

function stripCodeFences(text: string): string {
  let cleaned = text.trim();
  // Remove ```json ... ``` or ``` ... ```
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '');
    cleaned = cleaned.replace(/\n?\s*```$/, '');
  }
  return cleaned.trim();
}

export async function POST(request: NextRequest) {
  try {
    // Validate API key exists
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'ANTHROPIC_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    // Parse request body
    const body: RequestBody = await request.json();

    if (!body.images || !Array.isArray(body.images) || body.images.length === 0) {
      return NextResponse.json(
        { error: 'Request must include a non-empty "images" array.' },
        { status: 400 }
      );
    }

    // Build the message content array: prompt text + interleaved images with labels
    const content: Anthropic.Messages.ContentBlockParam[] = [
      { type: 'text', text: SCORING_PROMPT },
    ];

    for (let i = 0; i < body.images.length; i++) {
      const img = body.images[i];

      if (!img.filename || !img.base64) {
        return NextResponse.json(
          { error: `Image at index ${i} is missing "filename" or "base64".` },
          { status: 400 }
        );
      }

      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: guessMediaType(img.filename),
          data: img.base64,
        },
      });

      content.push({
        type: 'text',
        text: `(Photo ${i + 1}: ${img.filename})`,
      });
    }

    // Call Claude
    const client = new Anthropic({ apiKey });

    const response = await client.messages.create({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content,
        },
      ],
    });

    // Extract text from response
    const textBlock = response.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      return NextResponse.json(
        { error: 'Claude returned no text in its response.' },
        { status: 502 }
      );
    }

    // Parse JSON from Claude's response (strip code fences if present)
    const rawJson = stripCodeFences(textBlock.text);
    let parsed: ClaudeScoreResponse;

    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return NextResponse.json(
        {
          error: 'Failed to parse Claude response as JSON.',
          raw: textBlock.text,
        },
        { status: 502 }
      );
    }

    // Validate the parsed response has the fields we expect
    if (
      !parsed.event_name ||
      !Array.isArray(parsed.scores) ||
      typeof parsed.best_index !== 'number' ||
      !parsed.reason
    ) {
      return NextResponse.json(
        {
          error: 'Claude response is missing required fields.',
          raw: parsed,
        },
        { status: 502 }
      );
    }

    // Transform into the output format the frontend expects
    const scores = parsed.scores.map((score, i) => ({
      filename: body.images[i]?.filename ?? `photo_${i + 1}`,
      score,
    }));

    const bestFilename =
      body.images[parsed.best_index - 1]?.filename ?? `photo_${parsed.best_index}`;

    return NextResponse.json({
      event_name: parsed.event_name,
      scores,
      best: bestFilename,
      reason: parsed.reason,
    });
  } catch (error: unknown) {
    // Handle Anthropic API errors specifically
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json(
        {
          error: `Anthropic API error: ${error.message}`,
          status_code: error.status,
        },
        { status: error.status || 502 }
      );
    }

    // Generic error fallback
    const message =
      error instanceof Error ? error.message : 'An unexpected error occurred.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
