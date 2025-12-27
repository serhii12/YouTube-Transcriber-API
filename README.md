# YouTube Transcriber API

An end-to-end API service that downloads YouTube videos, speeds up the audio, and transcribes using OpenAI's Whisper API. Built with Next.js for deployment on Vercel.

## Features

- 🎬 **YouTube Download** - Extract audio from any YouTube video
- ⚡ **Speed Control** - Speed up audio (0.5x to 4x, default 2x)
- 🎤 **AI Transcription** - Uses OpenAI Whisper for accurate transcription
- ⏱️ **Timestamps** - Get timestamped segments for navigation
- 🌐 **Multi-language** - Supports all languages Whisper understands
- 🎨 **Beautiful UI** - Modern dark-themed interface included

## Quick Start

### Prerequisites

- Node.js 18+
- OpenAI API key
- Vercel account (for deployment)

### Local Development

1. **Clone and install dependencies:**
   ```bash
   git clone <your-repo>
   cd youtube-transcriber
   npm install
   ```

2. **Set up environment variables:**
   ```bash
   cp .env.example .env.local
   # Edit .env.local and add your OpenAI API key
   ```

3. **Run the development server:**
   ```bash
   npm run dev
   ```

4. **Open http://localhost:3000**

## API Reference

### POST /api/transcribe

Transcribe a YouTube video.

**Request Body:**

```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID",
  "speed": 2,
  "language": "en",
  "includeSegments": true
}
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `url` | string | required | YouTube video URL |
| `speed` | number | 2 | Playback speed (0.5-4) |
| `language` | string | auto | ISO language code |
| `includeSegments` | boolean | true | Include timestamped segments |

**Response:**

```json
{
  "success": true,
  "videoTitle": "Video Title Here",
  "originalDuration": 600,
  "processedDuration": 300,
  "speedMultiplier": 2,
  "transcription": {
    "text": "Full transcription text...",
    "language": "en",
    "segments": [
      {
        "id": 0,
        "start": 0,
        "end": 5.5,
        "text": "First segment..."
      }
    ]
  }
}
```

### GET /api/transcribe

Health check and API documentation.

## Deployment to Vercel

### Option 1: Vercel CLI

```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
vercel

# Set your OpenAI API key as a secret
vercel secrets add openai-api-key sk-your-key-here
```

### Option 2: GitHub Integration

1. Push your code to GitHub
2. Go to [vercel.com](https://vercel.com) and import your repository
3. Add environment variable:
   - Name: `OPENAI_API_KEY`
   - Value: Your OpenAI API key
4. Deploy!

## Usage Examples

### cURL

```bash
curl -X POST https://your-app.vercel.app/api/transcribe \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://www.youtube.com/watch?v=po-XWF8AhTk",
    "speed": 2
  }'
```

### JavaScript/TypeScript

```typescript
const response = await fetch('/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    url: 'https://www.youtube.com/watch?v=po-XWF8AhTk',
    speed: 2,
    language: 'en'
  })
});

const data = await response.json();
console.log(data.transcription.text);
```

### Python

```python
import requests

response = requests.post(
    'https://your-app.vercel.app/api/transcribe',
    json={
        'url': 'https://www.youtube.com/watch?v=po-XWF8AhTk',
        'speed': 2
    }
)

data = response.json()
print(data['transcription']['text'])
```

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐     ┌──────────────┐
│   Client    │────▶│  Next.js API │────▶│   FFmpeg    │────▶│ OpenAI       │
│  (Browser)  │     │    Route     │     │  (Process)  │     │ Whisper API  │
└─────────────┘     └──────────────┘     └─────────────┘     └──────────────┘
                           │
                           ▼
                    ┌──────────────┐
                    │   ytdl-core  │
                    │  (Download)  │
                    └──────────────┘
```

## Limitations

- **Video Length**: Works best with videos under 30 minutes (Whisper 25MB limit)
- **Vercel Timeout**: 300 seconds max on Pro plan, 60 seconds on Hobby
- **Rate Limits**: Subject to OpenAI API rate limits

## Cost Estimation

OpenAI Whisper pricing: ~$0.006 per minute of audio

| Video Length | At 2x Speed | Approx. Cost |
|--------------|-------------|--------------|
| 10 min       | 5 min       | $0.03        |
| 30 min       | 15 min      | $0.09        |
| 60 min       | 30 min      | $0.18        |

## Tech Stack

- **Framework**: Next.js 14 (App Router)
- **YouTube Download**: @distube/ytdl-core
- **Audio Processing**: fluent-ffmpeg + ffmpeg-static
- **Transcription**: OpenAI Whisper API
- **Deployment**: Vercel

## Troubleshooting

### "Audio file too large"
The video is too long. Try a shorter video or use a chunked transcription approach.

### "Invalid YouTube URL"
Ensure the URL is a valid YouTube video link. Supported formats:
- `https://www.youtube.com/watch?v=VIDEO_ID`
- `https://youtu.be/VIDEO_ID`

### "OPENAI_API_KEY not set"
Make sure your environment variable is properly configured in Vercel dashboard or `.env.local`.

## License

MIT
