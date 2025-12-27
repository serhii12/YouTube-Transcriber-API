import { defineConfig } from "@trigger.dev/sdk";
import { ffmpeg, aptGet } from "@trigger.dev/build/extensions/core";

export default defineConfig({
  project: "proj_rrrbidljsurykdniqlso",
  dirs: ["./trigger"],
  maxDuration: 1800, // 30 minutes max for long video transcription
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
  build: {
    extensions: [
      ffmpeg(),
      // Install yt-dlp via apt (available in Debian repos)
      aptGet({ packages: ["yt-dlp"] }),
    ],
    external: ["fluent-ffmpeg"],
  },
});
