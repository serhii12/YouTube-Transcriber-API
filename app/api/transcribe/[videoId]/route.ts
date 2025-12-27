import { NextRequest, NextResponse } from 'next/server';
import { runs } from '@trigger.dev/sdk';
import { TranscriptionSegment } from '@/lib/transcription';
import type { TranscribeResult } from '@/trigger/transcribe';

export const dynamic = 'force-dynamic';

interface StatusResponse {
    runId: string;
    status: 'pending' | 'processing' | 'complete' | 'failed' | 'not_found';
    transcription?: {
        text: string;
        language?: string;
        segments?: TranscriptionSegment[];
        source: 'diarized';
        status: 'final';
    };
    error?: string;
    elapsedMs?: number;
}

/**
 * GET /api/transcribe/{runId}
 * Check the status of a Trigger.dev background transcription job
 * Returns diarized transcription with speaker labels when complete
 */
export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ videoId: string }> }
): Promise<NextResponse<StatusResponse>> {
    // Note: the param is named videoId in the route but it's actually the Trigger.dev run ID
    const { videoId: runId } = await params;

    if (!runId) {
        return NextResponse.json(
            { runId: '', status: 'not_found', error: 'Run ID is required' },
            { status: 400 }
        );
    }

    try {
        // Retrieve run status from Trigger.dev
        const run = await runs.retrieve(runId);

        if (!run) {
            return NextResponse.json({
                runId,
                status: 'not_found',
                error: 'No job found with this ID',
            });
        }

        // Calculate elapsed time
        const startedAt = run.startedAt ? new Date(run.startedAt).getTime() : Date.now();
        const elapsedMs = Date.now() - startedAt;

        // Map Trigger.dev status to our status
        if (run.status === 'COMPLETED') {
            const result = run.output as TranscribeResult;
            return NextResponse.json({
                runId,
                status: 'complete',
                transcription: {
                    text: result.text,
                    language: result.language,
                    segments: result.segments,
                    source: 'diarized',
                    status: 'final',
                },
                elapsedMs,
            });
        }

        if (
            run.status === 'FAILED' ||
            run.status === 'CRASHED' ||
            run.status === 'SYSTEM_FAILURE'
        ) {
            return NextResponse.json({
                runId,
                status: 'failed',
                error: run.error?.message || 'Transcription failed',
                elapsedMs,
            });
        }

        if (run.status === 'EXPIRED' || run.status === 'TIMED_OUT') {
            return NextResponse.json({
                runId,
                status: 'failed',
                error: 'Job expired or timed out',
                elapsedMs,
            });
        }

        // Still processing (PENDING_VERSION, QUEUED, DEQUEUED, EXECUTING, WAITING, DELAYED, etc.)
        const processingStatus =
            run.status === 'QUEUED' || run.status === 'DELAYED' ? 'pending' : 'processing';
        return NextResponse.json({
            runId,
            status: processingStatus,
            elapsedMs,
        });
    } catch (error) {
        console.error('Error retrieving Trigger.dev run:', error);
        return NextResponse.json({
            runId,
            status: 'not_found',
            error: error instanceof Error ? error.message : 'Failed to retrieve job status',
        });
    }
}
