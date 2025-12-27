import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'YouTube Transcriber API',
    description: 'Download YouTube videos, speed up audio, and transcribe using OpenAI Whisper',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <body>{children}</body>
        </html>
    );
}
