import type { Metadata } from "next";

import LandingPage from "@/views/landing";

export const metadata: Metadata = {
  title: "Video Speed Reader — 上傳影片，三分鐘內拿到逐字稿",
  description:
    "Upload your video, get a clean transcript in three minutes. Whisper-powered transcripts in Chinese and English for creators, educators and engineers.",
};

export default function Page() {
  return <LandingPage />;
}
