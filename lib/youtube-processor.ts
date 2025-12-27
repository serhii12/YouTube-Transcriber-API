import { YtDlp } from 'ytdlp-nodejs';
import ffmpeg from 'fluent-ffmpeg';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// Lazy-load YtDlp to avoid binary check at import time (needed for Trigger.dev)
let _ytdlp: YtDlp | null = null;
function getYtDlp(): YtDlp {
    if (!_ytdlp) {
        // Try common binary paths for yt-dlp
        const possiblePaths = [
            '/opt/homebrew/bin/yt-dlp', // macOS Homebrew ARM
            '/usr/local/bin/yt-dlp', // macOS Homebrew Intel / Linux
            '/usr/bin/yt-dlp', // Linux system install
            'yt-dlp', // PATH lookup
        ];

        for (const binaryPath of possiblePaths) {
            try {
                _ytdlp = new YtDlp({ binaryPath });
                break;
            } catch {
                continue;
            }
        }

        if (!_ytdlp) {
            _ytdlp = new YtDlp(); // Fallback to default
        }
    }
    return _ytdlp;
}

export interface ProcessingResult {
    audioPath: string;
    videoTitle: string;
    duration: number;
}

// Get yt-dlp binary path
function getYtDlpPath(): string {
    const possiblePaths = [
        '/opt/homebrew/bin/yt-dlp', // macOS Homebrew ARM
        '/usr/local/bin/yt-dlp', // macOS Homebrew Intel / Linux
        '/usr/bin/yt-dlp', // Linux system install
        'yt-dlp', // PATH lookup
    ];
    for (const p of possiblePaths) {
        try {
            require('child_process').execSync(`which ${p} 2>/dev/null || where ${p} 2>/dev/null`, {
                stdio: 'ignore',
            });
            return p;
        } catch {
            if (p === 'yt-dlp') return p; // Fallback to PATH
        }
    }
    return 'yt-dlp';
}

/**
 * Extract video ID from various YouTube URL formats
 */
export function extractVideoId(url: string): string | null {
    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/,
        /youtube\.com\/watch\?.*v=([^&\n?#]+)/,
    ];

    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match && match[1]) {
            return match[1];
        }
    }
    return null;
}

/**
 * Download YouTube video as audio and speed it up
 * Uses streaming pipeline: yt-dlp → ffmpeg (no intermediate disk write)
 */
export async function downloadAndProcessAudio(
    youtubeUrl: string,
    speedMultiplier: number = 2
): Promise<ProcessingResult> {
    // Create temp directory for processing
    const tempDir = path.join(os.tmpdir(), `yt-transcribe-${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });

    const videoId = extractVideoId(youtubeUrl);
    if (!videoId) {
        throw new Error('Invalid YouTube URL');
    }

    // Get video info using yt-dlp (fast metadata fetch)
    const ytdlp = getYtDlp();
    const info = await ytdlp.getInfoAsync(youtubeUrl);
    if (info._type !== 'video') {
        throw new Error('URL is not a video');
    }

    const videoTitle = (info.title || videoId).replace(/[^a-zA-Z0-9]/g, '_');
    const originalDuration = info.duration || 0;
    const processedAudioPath = path.join(tempDir, `${videoTitle}_processed.mp3`);

    console.log(`Downloading: ${info.title}`);
    console.log(`Original duration: ${originalDuration}s`);

    // STREAMING PIPELINE: yt-dlp stdout → ffmpeg stdin → output file
    // This eliminates disk I/O for the raw audio file
    const ytdlpPath = getYtDlpPath();
    const streamCmd =
        `${ytdlpPath} -f bestaudio -o - "${youtubeUrl}" | ` +
        `ffmpeg -i pipe:0 -af "atempo=${speedMultiplier}" ` +
        `-ar 16000 -ac 1 -b:a 192k "${processedAudioPath}" -y 2>/dev/null`;

    try {
        await execAsync(streamCmd, { maxBuffer: 100 * 1024 * 1024 }); // 100MB buffer
        console.log('Download complete. Processing audio (converting to mp3 + 2x speed)...');
        console.log('Audio processing complete');
    } catch (error) {
        // Fallback to sequential method if streaming fails
        console.log('Streaming failed, falling back to sequential download...');
        return downloadAndProcessAudioFallback(youtubeUrl, speedMultiplier, tempDir, info);
    }

    return {
        audioPath: processedAudioPath,
        videoTitle: info.title || videoId,
        duration: originalDuration / speedMultiplier,
    };
}

/**
 * Fallback method using sequential download (for compatibility)
 */
async function downloadAndProcessAudioFallback(
    youtubeUrl: string,
    speedMultiplier: number,
    tempDir: string,
    info: { title?: string; duration?: number; _type: string }
): Promise<ProcessingResult> {
    const videoId = extractVideoId(youtubeUrl);
    const videoTitle = (info.title || videoId || 'video').replace(/[^a-zA-Z0-9]/g, '_');
    const originalDuration = info.duration || 0;
    const rawAudioPath = path.join(tempDir, `${videoTitle}_raw`);
    const processedAudioPath = path.join(tempDir, `${videoTitle}_processed.mp3`);

    const ytdlp = getYtDlp();
    await ytdlp.downloadAsync(youtubeUrl, {
        format: 'bestaudio',
        output: rawAudioPath,
    });

    const files = fs.readdirSync(tempDir);
    const rawFile = files.find(f => f.startsWith(`${videoTitle}_raw`));
    if (!rawFile) {
        throw new Error('Downloaded audio file not found');
    }
    const actualRawPath = path.join(tempDir, rawFile);

    await new Promise<void>((resolve, reject) => {
        ffmpeg(actualRawPath)
            .audioFilters(`atempo=${speedMultiplier}`)
            .audioBitrate('192k')
            .audioChannels(1)
            .audioFrequency(16000)
            .output(processedAudioPath)
            .on('end', () => resolve())
            .on('error', (err: Error) => reject(err))
            .run();
    });

    if (fs.existsSync(actualRawPath)) {
        fs.unlinkSync(actualRawPath);
    }

    return {
        audioPath: processedAudioPath,
        videoTitle: info.title || videoId || 'video',
        duration: originalDuration / speedMultiplier,
    };
}

/**
 * Clean up temporary files
 */
export function cleanup(filePath: string): void {
    try {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
        // Also try to remove the parent temp directory
        const tempDir = path.dirname(filePath);
        if (fs.existsSync(tempDir) && fs.readdirSync(tempDir).length === 0) {
            fs.rmdirSync(tempDir);
        }
    } catch (error) {
        console.error('Cleanup error:', error);
    }
}
