import type { Metadata } from "next";

import { AuthCard } from "@/components/auth-card";

export const metadata: Metadata = {
  title: "Sign in — Video Speed Reader",
  description: "Sign in to Video Speed Reader to get your transcripts.",
};

export default function SignInPage() {
  return <AuthCard mode="signin" />;
}
