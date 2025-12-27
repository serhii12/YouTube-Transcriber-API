import { downloadAndProcessAudio, cleanup } from './youtube-processor';
import { transcribeWithDiarization, DiarizedTranscriptionResult } from './transcription';

export interface BackgroundJob {
    status: 'pending' | 'processing' | 'complete' | 'failed';
    result?: DiarizedTranscriptionResult;
    error?: string;
    startedAt: number;
    completedAt?: number;
}

// Use global to persist state across Next.js hot reloads and route handlers
declare global {
    // eslint-disable-next-line no-var
    var __backgroundJobs: Map<string, BackgroundJob> | undefined;
}

// In-memory job queue (for production, use Redis or a database)
const jobs =
    global.__backgroundJobs || (global.__backgroundJobs = new Map<string, BackgroundJob>());

/**
 * Start a background transcription job with diarization
 * Returns immediately, transcription runs in background
 */
export function startBackgroundTranscription(
    videoId: string,
    videoUrl: string,
    speed: number = 2,
    language?: string
): void {
    // Don't start if already processing
    const existingJob = jobs.get(videoId);
    if (existingJob && (existingJob.status === 'pending' || existingJob.status === 'processing')) {
        console.log(`Background job already running for ${videoId}`);
        return;
    }

    // Initialize job
    jobs.set(videoId, {
        status: 'pending',
        startedAt: Date.now(),
    });

    // Run transcription in background (don't await)
    runTranscription(videoId, videoUrl, speed, language);
}

async function runTranscription(
    videoId: string,
    videoUrl: string,
    speed: number,
    language?: string
): Promise<void> {
    let audioPath: string | null = null;

    try {
        // Update status to processing
        const job = jobs.get(videoId);
        if (job) {
            job.status = 'processing';
        }

        console.log(`[Background] Starting diarized transcription for ${videoId}`);

        // Download and process audio
        const { audioPath: processedPath } = await downloadAndProcessAudio(videoUrl, speed);
        audioPath = processedPath;

        // Transcribe with diarization (gpt-4o-transcribe-diarize)
        const result = await transcribeWithDiarization(audioPath, language);

        // Update job with result
        jobs.set(videoId, {
            status: 'complete',
            result,
            startedAt: jobs.get(videoId)?.startedAt || Date.now(),
            completedAt: Date.now(),
        });

        console.log(`[Background] Diarized transcription complete for ${videoId}`);
    } catch (error) {
        console.error(`[Background] Transcription failed for ${videoId}:`, error);

        jobs.set(videoId, {
            status: 'failed',
            error: error instanceof Error ? error.message : 'Unknown error',
            startedAt: jobs.get(videoId)?.startedAt || Date.now(),
            completedAt: Date.now(),
        });
    } finally {
        // Cleanup audio file
        if (audioPath) {
            cleanup(audioPath);
        }
    }
}

/**
 * Get the status of a background job
 */
export function getJobStatus(videoId: string): BackgroundJob | null {
    return jobs.get(videoId) || null;
}

/**
 * Clean up old completed/failed jobs (call periodically)
 */
export function cleanupOldJobs(maxAgeMs: number = 3600000): void {
    const now = Date.now();
    const entries = Array.from(jobs.entries());
    for (const [videoId, job] of entries) {
        if (job.completedAt && now - job.completedAt > maxAgeMs) {
            jobs.delete(videoId);
        }
    }
}
