# YouTube Transcriber API

A high-performance API service that transcribes YouTube videos with speaker diarization. Features instant results via YouTube captions with background AI refinement using OpenAI's gpt-4o-transcribe-diarize model.

## Features

- **Instant Results** - Get YouTube captions in 1-2 seconds while AI transcription runs in background
- **Speaker Diarization** - Identifies different speakers with labels (Speaker 1, Speaker 2, etc.)
- **Parallel Processing** - Transcribes 1-hour videos in ~60 seconds using progressive parallelization
- **Background Jobs** - Powered by Trigger.dev for reliable async processing
- **Smart Caching** - 7-day caption cache for instant repeat requests
- **Streaming Pipeline** - yt-dlp → ffmpeg streaming (no intermediate disk writes)

## Performance

| Video Length | Previous | Optimized | Speedup |
|--------------|----------|-----------|---------|
| 10 min       | ~2 min   | ~30 sec   | 4x      |
| 30 min       | ~6 min   | ~45 sec   | 8x      |
| 60 min       | 12+ min  | **~60 sec** | **12x** |

### Optimization Techniques

1. **90-second chunks** - More parallelism, faster individual API responses
2. **Progressive parallelization** - Start transcribing as chunks are created
3. **Streaming pipeline** - yt-dlp pipes directly to ffmpeg
4. **Singleton OpenAI client** - Connection pooling for lower latency
5. **Caption caching** - Instant response for repeated videos

## Quick Start

### Prerequisites

- Node.js 18+
- OpenAI API key
- Trigger.dev account (for background jobs)
- ffmpeg installed locally

### Installation

```bash
git clone <your-repo>
cd youtube-transcriber
npm install
```

### Environment Variables

```bash
cp .env.example .env.local
```

Required variables:
```env
OPENAI_API_KEY=sk-your-openai-key
TRIGGER_SECRET_KEY=tr_dev_your-trigger-key
```

### Development

```bash
# Terminal 1: Start Next.js
npm run dev

# Terminal 2: Start Trigger.dev worker
npx trigger.dev@latest dev
```

Open http://localhost:3000

## API Reference

### POST /api/transcribe

Transcribe a YouTube video with speaker diarization.

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

**Response (Instant - from YouTube captions):**
```json
{
  "success": true,
  "videoId": "VIDEO_ID",
  "transcription": {
    "text": "Full transcription text...",
    "language": "en",
    "segments": [
      { "id": 0, "start": 0, "end": 5.5, "text": "First segment..." }
    ]
  },
  "source": "youtube-captions",
  "backgroundJobId": "run_xxx"
}
```

### GET /api/transcribe/[videoId]

Poll for background transcription status.

**Response (Completed):**
```json
{
  "status": "completed",
  "transcription": {
    "text": "Full transcription with diarization...",
    "segments": [
      {
        "id": 0,
        "start": 0,
        "end": 5.5,
        "text": "Hello everyone...",
        "speaker": "speaker_0"
      }
    ]
  }
}
```

## Architecture

```
Request
   │
   ├─→ YouTube Captions (1-2 sec) ─→ Instant Response
   │
   └─→ Trigger.dev Background Job
              │
              ▼
       ┌─────────────────────────────────────────┐
       │  STREAMING PIPELINE                     │
       │                                         │
       │  yt-dlp ──pipe──→ ffmpeg (2x speed)    │
       │                        │                │
       │         ┌──────────────┼──────────────┐ │
       │         ▼              ▼              ▼ │
       │     Chunk 0        Chunk 1    ...  N   │
       │         │              │              │ │
       │         ▼              ▼              ▼ │
       │   OpenAI API     OpenAI API    OpenAI  │
       │   (parallel)     (parallel)   (parallel)│
       │         └──────────────┴──────────────┘ │
       │                        │                │
       │                   Merge Results         │
       └─────────────────────────────────────────┘
              │
              ▼
       Refined Transcription with Speaker Labels
```

## Tech Stack

- **Framework**: Next.js 14 (App Router)
- **Background Jobs**: Trigger.dev
- **YouTube Download**: yt-dlp (via ytdlp-nodejs)
- **Audio Processing**: fluent-ffmpeg
- **Transcription**: OpenAI gpt-4o-transcribe-diarize
- **Captions**: youtube-transcript-plus

## Deployment

### Vercel + Trigger.dev

1. Deploy to Vercel:
   ```bash
   vercel
   ```

2. Set environment variables in Vercel dashboard:
   - `OPENAI_API_KEY`
   - `TRIGGER_SECRET_KEY`

3. Deploy Trigger.dev worker:
   ```bash
   npx trigger.dev@latest deploy
   ```

### Required Extensions (trigger.config.ts)

```typescript
import { defineConfig } from "@trigger.dev/sdk";
import { ffmpeg, aptGet } from "@trigger.dev/build/extensions/core";

export default defineConfig({
  project: "your-project-id",
  build: {
    extensions: [
      ffmpeg(),
      aptGet({ packages: ["yt-dlp"] }),
    ],
  },
});
```

## Usage Examples

### cURL

```bash
# Start transcription
curl -X POST http://localhost:3000/api/transcribe \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.youtube.com/watch?v=VIDEO_ID"}'

# Poll for results
curl http://localhost:3000/api/transcribe/VIDEO_ID
```

### JavaScript

```typescript
// Start transcription
const response = await fetch('/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    url: 'https://www.youtube.com/watch?v=VIDEO_ID'
  })
});

const { videoId, transcription, backgroundJobId } = await response.json();

// Instant result from YouTube captions
console.log(transcription.text);

// Poll for refined result with speaker diarization
const poll = async () => {
  const status = await fetch(`/api/transcribe/${videoId}`).then(r => r.json());
  if (status.status === 'completed') {
    console.log('Refined:', status.transcription);
  } else {
    setTimeout(poll, 5000);
  }
};
poll();
```

## Configuration

### Chunk Duration

Adjust in `lib/transcription.ts`:
```typescript
const CHUNK_DURATION_SECONDS = 90; // Default: 90s chunks
```

Smaller chunks = more parallelism but more API calls.

### Audio Quality

Adjust in `lib/youtube-processor.ts`:
```typescript
.audioBitrate("192k")  // Higher = better accuracy
.audioFrequency(16000) // 16kHz optimal for speech
```

### Cache TTL

Adjust in `lib/youtube-captions.ts`:
```typescript
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
```

## Cost Estimation

OpenAI gpt-4o-transcribe-diarize pricing: ~$0.006 per minute

| Video Length | At 2x Speed | Approx. Cost |
|--------------|-------------|--------------|
| 10 min       | 5 min       | $0.03        |
| 30 min       | 15 min      | $0.09        |
| 60 min       | 30 min      | $0.18        |

## Troubleshooting

### "No captions available"
Video doesn't have YouTube captions. The API will still run background transcription.

### "yt-dlp not found"
Install yt-dlp: `brew install yt-dlp` (macOS) or `apt install yt-dlp` (Linux)

### "Streaming failed, falling back..."
Streaming pipeline unavailable. Falls back to sequential download (still works, slightly slower).

### Background job stuck
Check Trigger.dev dashboard for logs. Ensure worker is running with `npx trigger.dev@latest dev`.

## License

MIT
