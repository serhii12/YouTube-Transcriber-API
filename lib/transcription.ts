import OpenAI from 'openai';
import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export interface TranscriptionResult {
    text: string;
    duration?: number;
    language?: string;
    segments?: TranscriptionSegment[];
}

export interface TranscriptionSegment {
    id: number;
    start: number;
    end: number;
    text: string;
    speaker?: string;
}

export interface DiarizedTranscriptionResult {
    text: string;
    segments: TranscriptionSegment[];
    language?: string;
}

const MAX_FILE_SIZE_MB = 24; // Keep under 25MB limit with some buffer
const CHUNK_DURATION_SECONDS = 90; // 90 seconds = faster individual API calls, more parallelism

// Singleton OpenAI client for connection pooling
let _openaiClient: OpenAI | null = null;
function getOpenAI(): OpenAI {
    if (!_openaiClient) {
        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            throw new Error('OPENAI_API_KEY environment variable is not set');
        }
        _openaiClient = new OpenAI({
            apiKey,
            maxRetries: 3,
        });
    }
    return _openaiClient;
}

/**
 * Get audio duration using ffprobe
 */
async function getAudioDuration(audioPath: string): Promise<number> {
    const { stdout } = await execAsync(
        `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`
    );
    return parseFloat(stdout.trim());
}

/**
 * Split audio file into chunks - PARALLEL processing with ffmpeg
 */
async function splitAudioIntoChunks(
    audioPath: string,
    chunkDurationSeconds: number
): Promise<string[]> {
    const duration = await getAudioDuration(audioPath);
    const numChunks = Math.ceil(duration / chunkDurationSeconds);

    const dir = path.dirname(audioPath);
    const ext = path.extname(audioPath);
    const baseName = path.basename(audioPath, ext);

    console.log(
        `Splitting audio into ${numChunks} chunks (${chunkDurationSeconds}s each) in PARALLEL...`
    );

    // Create all chunk paths upfront
    const chunkInfos = Array.from({ length: numChunks }, (_, i) => ({
        index: i,
        startTime: i * chunkDurationSeconds,
        chunkPath: path.join(dir, `${baseName}_chunk_${i}${ext}`),
    }));

    // Run ALL ffmpeg commands in parallel
    await Promise.all(
        chunkInfos.map(async ({ index, startTime, chunkPath }) => {
            await execAsync(
                `ffmpeg -y -i "${audioPath}" -ss ${startTime} -t ${chunkDurationSeconds} -c copy "${chunkPath}"`
            );
            // Log after completion
            if (fs.existsSync(chunkPath)) {
                const stats = fs.statSync(chunkPath);
                console.log(
                    `Created chunk ${index + 1}/${numChunks}: ${(
                        stats.size /
                        (1024 * 1024)
                    ).toFixed(2)} MB`
                );
            }
        })
    );

    // Return valid chunk paths in order
    return chunkInfos
        .map(info => info.chunkPath)
        .filter(p => fs.existsSync(p) && fs.statSync(p).size > 0);
}

/**
 * Clean up chunk files
 */
function cleanupChunks(chunkPaths: string[]): void {
    for (const chunkPath of chunkPaths) {
        try {
            if (fs.existsSync(chunkPath)) {
                fs.unlinkSync(chunkPath);
            }
        } catch (error) {
            console.error(`Failed to cleanup chunk: ${chunkPath}`, error);
        }
    }
}

/**
 * Transcribe a single audio chunk using OpenAI gpt-4o-transcribe
 */
async function transcribeChunk(
    openai: OpenAI,
    chunkPath: string,
    options: {
        language?: string;
        prompt?: string;
    }
): Promise<{ text: string }> {
    const audioFile = fs.createReadStream(chunkPath);

    const transcription = await openai.audio.transcriptions.create({
        file: audioFile,
        model: 'gpt-4o-transcribe',
        language: options.language,
        prompt: options.prompt,
        response_format: 'text',
    });

    return { text: transcription as unknown as string };
}

/**
 * Transcribe audio file using OpenAI gpt-4o-transcribe
 * Automatically handles large files by splitting into chunks
 */
export async function transcribeAudio(
    audioPath: string,
    options: {
        language?: string;
        prompt?: string;
        responseFormat?: 'json' | 'text';
    } = {}
): Promise<TranscriptionResult> {
    const openai = getOpenAI(); // Use singleton
    const { language, prompt } = options;

    console.log('Starting transcription with OpenAI gpt-4o-transcribe...');

    // Check file size
    const stats = fs.statSync(audioPath);
    const fileSizeMB = stats.size / (1024 * 1024);
    console.log(`Audio file size: ${fileSizeMB.toFixed(2)} MB`);

    // If file is small enough, transcribe directly
    if (fileSizeMB <= MAX_FILE_SIZE_MB) {
        const audioFile = fs.createReadStream(audioPath);

        const transcription = await openai.audio.transcriptions.create({
            file: audioFile,
            model: 'gpt-4o-transcribe',
            language: language,
            prompt: prompt,
            response_format: 'text',
        });

        console.log('Transcription complete');
        return { text: transcription as unknown as string };
    }

    // File is too large - split into chunks and transcribe each
    console.log(`File exceeds ${MAX_FILE_SIZE_MB}MB limit. Splitting into chunks...`);

    const chunkPaths = await splitAudioIntoChunks(audioPath, CHUNK_DURATION_SECONDS);

    if (chunkPaths.length === 0) {
        throw new Error('Failed to split audio into chunks');
    }

    try {
        const transcriptions: string[] = [];

        for (let i = 0; i < chunkPaths.length; i++) {
            console.log(`Transcribing chunk ${i + 1}/${chunkPaths.length}...`);

            // Use the last few words of previous transcription as context
            const contextPrompt =
                transcriptions.length > 0
                    ? transcriptions[transcriptions.length - 1].split(' ').slice(-50).join(' ')
                    : prompt;

            const result = await transcribeChunk(openai, chunkPaths[i], {
                language,
                prompt: contextPrompt,
            });

            transcriptions.push(result.text);
            console.log(`Chunk ${i + 1} complete`);
        }

        // Combine all transcriptions
        const fullText = transcriptions.join(' ');

        console.log('All chunks transcribed successfully');
        return { text: fullText };
    } finally {
        // Always cleanup chunks
        cleanupChunks(chunkPaths);
    }
}

/**
 * Transcribe large audio files by chunking
 * @deprecated Use transcribeAudio directly - it now handles large files automatically
 */
export async function transcribeLargeAudio(audioPath: string): Promise<TranscriptionResult> {
    return transcribeAudio(audioPath);
}

/**
 * Transcribe audio with speaker diarization using gpt-4o-transcribe-diarize
 * Returns segments with speaker labels and timestamps
 */
export async function transcribeWithDiarization(
    audioPath: string,
    language?: string
): Promise<DiarizedTranscriptionResult> {
    const openai = getOpenAI(); // Use singleton

    console.log('Starting diarized transcription with gpt-4o-transcribe-diarize...');

    // Check file size
    const stats = fs.statSync(audioPath);
    const fileSizeMB = stats.size / (1024 * 1024);
    console.log(`Audio file size: ${fileSizeMB.toFixed(2)} MB`);

    // For files > 25MB, we need to chunk first
    if (fileSizeMB > MAX_FILE_SIZE_MB) {
        console.log(`File exceeds ${MAX_FILE_SIZE_MB}MB limit. Splitting into chunks...`);
        return transcribeDiarizedChunks(openai, audioPath, language);
    }

    const audioFile = fs.createReadStream(audioPath);

    // Use diarized transcription
    // Note: gpt-4o-transcribe-diarize requires chunking_strategy for audio >30s
    // MUST use 'diarized_json' format to get speaker annotations (not 'json')
    const transcription = await openai.audio.transcriptions.create({
        file: audioFile,
        model: 'gpt-4o-transcribe-diarize' as string,
        response_format: 'diarized_json' as string,
        // chunking_strategy is required but not in types yet
        ...({ chunking_strategy: 'auto' } as Record<string, unknown>),
        language: language,
    } as unknown as Parameters<typeof openai.audio.transcriptions.create>[0]);

    console.log('Diarized transcription complete');

    // Parse the response
    const result = transcription as unknown as {
        text: string;
        segments: Array<{
            speaker?: string;
            text: string;
            start: number;
            end: number;
        }>;
        language?: string;
    };

    return {
        text: result.text || result.segments?.map(s => s.text).join(' ') || '',
        segments: (result.segments || []).map((seg, i) => ({
            id: i,
            start: seg.start,
            end: seg.end,
            text: seg.text,
            speaker: seg.speaker || 'speaker_0',
        })),
        language: result.language,
    };
}

/**
 * Transcribe a single chunk with diarization - helper for parallel processing
 */
async function transcribeSingleChunk(
    openai: OpenAI,
    chunkPath: string,
    chunkIndex: number,
    timeOffset: number,
    language?: string
): Promise<{ chunkIndex: number; segments: TranscriptionSegment[] }> {
    console.log(`Transcribing chunk ${chunkIndex + 1} with diarization...`);

    const audioFile = fs.createReadStream(chunkPath);

    // MUST use 'diarized_json' format to get speaker annotations
    const transcription = await openai.audio.transcriptions.create({
        file: audioFile,
        model: 'gpt-4o-transcribe-diarize' as string,
        response_format: 'diarized_json' as string,
        ...({ chunking_strategy: 'auto' } as Record<string, unknown>),
        language: language,
    } as unknown as Parameters<typeof openai.audio.transcriptions.create>[0]);

    // Debug: log raw response structure
    console.log(`Chunk ${chunkIndex + 1} raw response keys:`, Object.keys(transcription || {}));

    const result = transcription as unknown as {
        text?: string;
        segments?: Array<{
            speaker?: string;
            text: string;
            start: number;
            end: number;
        }>;
    };

    // Handle case where we only get text (no segments)
    let segments: TranscriptionSegment[];
    if (result.segments && result.segments.length > 0) {
        segments = result.segments.map((seg, j) => ({
            id: j,
            start: seg.start + timeOffset,
            end: seg.end + timeOffset,
            text: seg.text,
            speaker: seg.speaker || 'speaker_0',
        }));
    } else if (result.text) {
        // Fallback: create a single segment from the full text
        segments = [
            {
                id: 0,
                start: timeOffset,
                end: timeOffset + 300, // Approximate chunk duration
                text: result.text,
                speaker: 'speaker_0',
            },
        ];
    } else {
        segments = [];
    }

    console.log(
        `Chunk ${chunkIndex + 1} complete (${segments.length} segments, text: ${
            result.text?.substring(0, 50) || 'none'
        }...)`
    );
    return { chunkIndex, segments };
}

/**
 * Create a single chunk and immediately transcribe it (early start)
 */
async function createAndTranscribeChunk(
    openai: OpenAI,
    audioPath: string,
    chunkIndex: number,
    chunkDurationSeconds: number,
    language?: string
): Promise<{ chunkIndex: number; segments: TranscriptionSegment[]; chunkPath: string }> {
    const dir = path.dirname(audioPath);
    const ext = path.extname(audioPath);
    const baseName = path.basename(audioPath, ext);
    const startTime = chunkIndex * chunkDurationSeconds;
    const timeOffset = startTime; // Time offset based on chunk position
    const chunkPath = path.join(dir, `${baseName}_chunk_${chunkIndex}${ext}`);

    // Create chunk
    await execAsync(
        `ffmpeg -y -i "${audioPath}" -ss ${startTime} -t ${chunkDurationSeconds} -c copy "${chunkPath}"`
    );

    // Immediately start transcription (don't wait for other chunks)
    const result = await transcribeSingleChunk(openai, chunkPath, chunkIndex, timeOffset, language);

    return { ...result, chunkPath };
}

/**
 * Transcribe large audio files with diarization - PROGRESSIVE PARALLEL processing
 * Creates each chunk and immediately starts transcribing (no waiting)
 */
async function transcribeDiarizedChunks(
    openai: OpenAI,
    audioPath: string,
    language?: string
): Promise<DiarizedTranscriptionResult> {
    const duration = await getAudioDuration(audioPath);
    const numChunks = Math.ceil(duration / CHUNK_DURATION_SECONDS);

    console.log(
        `Progressive parallel: ${numChunks} chunks (${CHUNK_DURATION_SECONDS}s each), starting immediately...`
    );

    // PROGRESSIVE PARALLEL: Create chunk + transcribe immediately for each chunk
    // All chunks are processed in parallel, each starting transcription as soon as its chunk is ready
    const results = await Promise.all(
        Array.from({ length: numChunks }, (_, i) =>
            createAndTranscribeChunk(openai, audioPath, i, CHUNK_DURATION_SECONDS, language)
        )
    );

    // Cleanup all chunk files
    for (const result of results) {
        try {
            if (fs.existsSync(result.chunkPath)) {
                fs.unlinkSync(result.chunkPath);
            }
        } catch {
            // Ignore cleanup errors
        }
    }

    // Merge results - sort by chunk index and flatten segments
    const sortedResults = results.sort((a, b) => a.chunkIndex - b.chunkIndex);
    const allSegments = sortedResults.flatMap(r => r.segments);

    // Reassign sequential IDs
    allSegments.forEach((seg, i) => {
        seg.id = i;
    });

    const fullText = allSegments.map(s => s.text).join(' ');

    console.log(`All ${numChunks} chunks transcribed with progressive parallelization`);
    return {
        text: fullText,
        segments: allSegments,
    };
}
