import { task, logger } from "@trigger.dev/sdk";
import { downloadAndProcessAudio, cleanup } from "../lib/youtube-processor";
import { transcribeWithDiarization } from "../lib/transcription";

export interface TranscribePayload {
  videoId: string;
  videoUrl: string;
  speed?: number;
  language?: string;
}

export interface TranscribeResult {
  videoId: string;
  text: string;
  segments: Array<{
    id: number;
    start: number;
    end: number;
    text: string;
    speaker?: string;
  }>;
  language?: string;
}

/**
 * Background transcription task with speaker diarization
 * Uses gpt-4o-transcribe-diarize for high accuracy + speaker labels
 */
export const transcribeVideo = task({
  id: "transcribe-video",
  maxDuration: 1800, // 30 minutes max for long videos
  retry: {
    maxAttempts: 3,
  },
  run: async (payload: TranscribePayload): Promise<TranscribeResult> => {
    const { videoId, videoUrl, speed = 2, language } = payload;
    let audioPath: string | null = null;

    try {
      logger.info("Starting diarized transcription", { videoId, videoUrl, speed });

      // Download and process audio
      logger.info("Downloading and processing audio...");
      const { audioPath: processedPath } = await downloadAndProcessAudio(videoUrl, speed);
      audioPath = processedPath;
      logger.info("Audio processing complete", { audioPath });

      // Transcribe with diarization
      logger.info("Starting transcription with gpt-4o-transcribe-diarize...");
      const result = await transcribeWithDiarization(audioPath, language);
      logger.info("Transcription complete", {
        segmentCount: result.segments.length,
        textLength: result.text.length
      });

      return {
        videoId,
        text: result.text,
        segments: result.segments,
        language: result.language,
      };

    } finally {
      // Always cleanup audio file
      if (audioPath) {
        logger.info("Cleaning up audio file");
        cleanup(audioPath);
      }
    }
  },
});
