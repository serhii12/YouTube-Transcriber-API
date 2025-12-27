'use client';

import { useState, useEffect, useCallback } from 'react';

interface TranscriptionSegment {
    id: number;
    start: number;
    end: number;
    text: string;
    speaker?: string;
}

interface TranscribeResponse {
    success: boolean;
    videoId?: string;
    videoTitle?: string;
    originalDuration?: number;
    processedDuration?: number;
    speedMultiplier?: number;
    transcription?: {
        text: string;
        language?: string;
        segments?: TranscriptionSegment[];
        source: 'youtube-manual' | 'youtube-auto' | 'whisper' | 'diarized';
        status: 'final' | 'refining';
        jobId?: string;
    };
    error?: string;
}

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

function formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getSourceBadge(source: string): { text: string; color: string } {
    switch (source) {
        case 'youtube-manual':
            return { text: 'YouTube (Manual)', color: '#22c55e' };
        case 'youtube-auto':
            return { text: 'YouTube (Auto)', color: '#f59e0b' };
        case 'whisper':
            return { text: 'Whisper AI', color: '#8b5cf6' };
        case 'diarized':
            return { text: 'AI Diarized', color: '#06b6d4' };
        default:
            return { text: source, color: '#6b7280' };
    }
}

export default function Home() {
    const [url, setUrl] = useState('');
    const [speed, setSpeed] = useState(2);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<TranscribeResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refiningStatus, setRefiningStatus] = useState<
        'idle' | 'refining' | 'complete' | 'failed'
    >('idle');
    const [refinedResult, setRefinedResult] = useState<StatusResponse | null>(null);
    const [elapsedTime, setElapsedTime] = useState(0);

    // Poll for refined result
    const pollForResult = useCallback(async (jobId: string) => {
        setRefiningStatus('refining');
        const startTime = Date.now();

        const poll = async () => {
            try {
                const response = await fetch(`/api/transcribe/${jobId}`);
                const data: StatusResponse = await response.json();

                setElapsedTime(Math.floor((Date.now() - startTime) / 1000));

                if (data.status === 'complete') {
                    setRefinedResult(data);
                    setRefiningStatus('complete');
                    return;
                }

                if (data.status === 'failed') {
                    setRefiningStatus('failed');
                    return;
                }

                // Keep polling
                setTimeout(poll, 2000);
            } catch (err) {
                console.error('Polling error:', err);
                setTimeout(poll, 3000);
            }
        };

        poll();
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        setResult(null);
        setRefinedResult(null);
        setRefiningStatus('idle');
        setElapsedTime(0);

        try {
            const response = await fetch('/api/transcribe', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    url,
                    speed,
                    includeSegments: true,
                }),
            });

            const data: TranscribeResponse = await response.json();

            if (!data.success) {
                setError(data.error || 'An error occurred');
            } else {
                setResult(data);

                // Start polling if refining
                if (data.transcription?.status === 'refining' && data.transcription?.jobId) {
                    pollForResult(data.transcription.jobId);
                }
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to transcribe');
        } finally {
            setLoading(false);
        }
    };

    // Use refined result if available, otherwise use initial result
    const displayResult = refinedResult?.transcription || result?.transcription;
    const isRefined = !!refinedResult?.transcription;

    return (
        <div style={styles.container}>
            <div style={styles.card}>
                <h1 style={styles.title}>YouTube Transcriber</h1>
                <p style={styles.subtitle}>Instant transcripts with AI-powered refinement</p>

                <form onSubmit={handleSubmit} style={styles.form}>
                    <div style={styles.inputGroup}>
                        <label style={styles.label}>YouTube URL</label>
                        <input
                            type="text"
                            value={url}
                            onChange={e => setUrl(e.target.value)}
                            placeholder="https://www.youtube.com/watch?v=..."
                            style={styles.input}
                            required
                        />
                    </div>

                    <div style={styles.inputGroup}>
                        <label style={styles.label}>Speed Multiplier: {speed}x</label>
                        <input
                            type="range"
                            min="0.5"
                            max="4"
                            step="0.5"
                            value={speed}
                            onChange={e => setSpeed(parseFloat(e.target.value))}
                            style={styles.slider}
                        />
                        <div style={styles.sliderLabels}>
                            <span>0.5x</span>
                            <span>4x</span>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        style={{
                            ...styles.button,
                            ...(loading ? styles.buttonDisabled : {}),
                        }}
                    >
                        {loading ? 'Processing...' : 'Transcribe'}
                    </button>
                </form>

                {loading && (
                    <div style={styles.loadingBox}>
                        <div style={styles.spinner}></div>
                        <p>Fetching transcript...</p>
                    </div>
                )}

                {error && (
                    <div style={styles.errorBox}>
                        <strong>Error:</strong> {error}
                    </div>
                )}

                {displayResult && (
                    <div style={styles.resultBox}>
                        {/* Status Banner */}
                        <div style={styles.statusBanner}>
                            <div style={styles.statusLeft}>
                                <span
                                    style={{
                                        ...styles.badge,
                                        background: getSourceBadge(displayResult.source).color,
                                    }}
                                >
                                    {getSourceBadge(displayResult.source).text}
                                </span>
                                {refiningStatus === 'refining' && (
                                    <span style={{ ...styles.badge, background: '#f59e0b' }}>
                                        Refining... ({elapsedTime}s)
                                    </span>
                                )}
                                {refiningStatus === 'complete' && isRefined && (
                                    <span style={{ ...styles.badge, background: '#22c55e' }}>
                                        Refined!
                                    </span>
                                )}
                            </div>
                            {displayResult.language && (
                                <span style={styles.langBadge}>{displayResult.language}</span>
                            )}
                        </div>

                        {/* Transcript */}
                        <div style={styles.transcriptBox}>
                            <div style={styles.transcriptHeader}>
                                <h3 style={styles.transcriptTitle}>Transcript</h3>
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(displayResult.text || '');
                                    }}
                                    style={styles.copyButton}
                                >
                                    Copy
                                </button>
                            </div>
                            <p style={styles.transcriptText}>{displayResult.text}</p>
                        </div>

                        {/* Segments with Speaker Labels */}
                        {displayResult.segments && displayResult.segments.length > 0 && (
                            <div style={styles.segmentsBox}>
                                <h3 style={styles.segmentsTitle}>
                                    Timestamped Segments
                                    {displayResult.segments[0]?.speaker && ' (with Speaker Labels)'}
                                </h3>
                                <div style={styles.segments}>
                                    {displayResult.segments.map(segment => (
                                        <div key={segment.id} style={styles.segment}>
                                            <span style={styles.timestamp}>
                                                {formatTime(segment.start)}
                                            </span>
                                            {segment.speaker && (
                                                <span style={styles.speaker}>
                                                    {segment.speaker}
                                                </span>
                                            )}
                                            <span style={styles.segmentText}>{segment.text}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div style={styles.apiDocs}>
                <h2>API Usage</h2>
                <pre style={styles.codeBlock}>
                    {`POST /api/transcribe
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID",
  "speed": 2,
  "language": "en",
  "includeSegments": true
}

Response includes jobId for polling refined results:
GET /api/transcribe/{jobId}`}
                </pre>
            </div>

            <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
        </div>
    );
}

const styles: { [key: string]: React.CSSProperties } = {
    container: {
        minHeight: '100vh',
        padding: '2rem',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
        color: '#fff',
    },
    card: {
        maxWidth: '800px',
        margin: '0 auto',
        padding: '2rem',
        background: 'rgba(255, 255, 255, 0.05)',
        borderRadius: '16px',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
    },
    title: {
        fontSize: '2rem',
        marginBottom: '0.5rem',
        textAlign: 'center' as const,
        fontWeight: '600',
    },
    subtitle: {
        textAlign: 'center' as const,
        color: 'rgba(255, 255, 255, 0.7)',
        marginBottom: '2rem',
    },
    form: {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '1.5rem',
    },
    inputGroup: {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '0.5rem',
    },
    label: {
        fontSize: '0.9rem',
        fontWeight: '600',
    },
    input: {
        padding: '1rem',
        fontSize: '1rem',
        border: '1px solid rgba(255, 255, 255, 0.2)',
        borderRadius: '8px',
        background: 'rgba(255, 255, 255, 0.1)',
        color: '#fff',
        outline: 'none',
    },
    slider: {
        width: '100%',
        height: '8px',
        borderRadius: '4px',
        cursor: 'pointer',
    },
    sliderLabels: {
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '0.8rem',
        color: 'rgba(255, 255, 255, 0.5)',
    },
    button: {
        padding: '1rem 2rem',
        fontSize: '1.1rem',
        fontWeight: '600',
        border: 'none',
        borderRadius: '8px',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        color: '#fff',
        cursor: 'pointer',
        transition: 'transform 0.2s, box-shadow 0.2s',
    },
    buttonDisabled: {
        opacity: 0.7,
        cursor: 'not-allowed',
    },
    loadingBox: {
        marginTop: '2rem',
        textAlign: 'center' as const,
        padding: '2rem',
        background: 'rgba(102, 126, 234, 0.1)',
        borderRadius: '8px',
    },
    spinner: {
        width: '40px',
        height: '40px',
        border: '4px solid rgba(255, 255, 255, 0.2)',
        borderTopColor: '#667eea',
        borderRadius: '50%',
        margin: '0 auto 1rem',
        animation: 'spin 1s linear infinite',
    },
    errorBox: {
        marginTop: '2rem',
        padding: '1rem',
        background: 'rgba(239, 68, 68, 0.2)',
        border: '1px solid rgba(239, 68, 68, 0.5)',
        borderRadius: '8px',
        color: '#fca5a5',
    },
    resultBox: {
        marginTop: '2rem',
        background: 'rgba(255, 255, 255, 0.03)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        borderRadius: '12px',
        overflow: 'hidden',
    },
    statusBanner: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '1rem',
        background: 'rgba(0, 0, 0, 0.2)',
        borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
    },
    statusLeft: {
        display: 'flex',
        gap: '0.5rem',
        alignItems: 'center',
    },
    badge: {
        padding: '0.25rem 0.75rem',
        borderRadius: '9999px',
        fontSize: '0.75rem',
        fontWeight: '600',
        color: '#fff',
    },
    langBadge: {
        padding: '0.25rem 0.5rem',
        borderRadius: '4px',
        fontSize: '0.75rem',
        background: 'rgba(255, 255, 255, 0.1)',
        color: 'rgba(255, 255, 255, 0.7)',
    },
    transcriptBox: {
        padding: '1.5rem',
    },
    transcriptHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '1rem',
    },
    transcriptTitle: {
        margin: 0,
        fontSize: '1rem',
        fontWeight: '600',
    },
    transcriptText: {
        lineHeight: '1.8',
        whiteSpace: 'pre-wrap' as const,
        color: 'rgba(255, 255, 255, 0.9)',
    },
    copyButton: {
        padding: '0.5rem 1rem',
        fontSize: '0.85rem',
        border: '1px solid rgba(255, 255, 255, 0.2)',
        borderRadius: '6px',
        background: 'transparent',
        color: '#fff',
        cursor: 'pointer',
    },
    segmentsBox: {
        padding: '1.5rem',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        background: 'rgba(0, 0, 0, 0.1)',
    },
    segmentsTitle: {
        margin: '0 0 1rem 0',
        fontSize: '1rem',
        fontWeight: '600',
    },
    segments: {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '0.5rem',
        maxHeight: '400px',
        overflowY: 'auto' as const,
    },
    segment: {
        display: 'flex',
        gap: '0.75rem',
        padding: '0.75rem',
        background: 'rgba(255, 255, 255, 0.03)',
        borderRadius: '6px',
        fontSize: '0.9rem',
        alignItems: 'flex-start',
    },
    timestamp: {
        color: '#667eea',
        fontFamily: 'monospace',
        minWidth: '45px',
        flexShrink: 0,
    },
    speaker: {
        color: '#06b6d4',
        fontWeight: '600',
        minWidth: '80px',
        flexShrink: 0,
    },
    segmentText: {
        flex: 1,
        color: 'rgba(255, 255, 255, 0.85)',
    },
    apiDocs: {
        maxWidth: '800px',
        margin: '2rem auto',
        padding: '1.5rem',
        background: 'rgba(255, 255, 255, 0.03)',
        borderRadius: '12px',
        border: '1px solid rgba(255, 255, 255, 0.1)',
    },
    codeBlock: {
        background: 'rgba(0, 0, 0, 0.3)',
        padding: '1rem',
        borderRadius: '8px',
        overflow: 'auto',
        fontSize: '0.85rem',
        lineHeight: '1.6',
    },
};
