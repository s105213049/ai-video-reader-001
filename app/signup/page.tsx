import type { Metadata } from "next";

import { AuthCard } from "@/components/auth-card";

export const metadata: Metadata = {
  title: "Create an account — Video Speed Reader",
  description: "Create a Video Speed Reader account and turn videos into transcripts.",
};

export default function SignUpPage() {
  return <AuthCard mode="signup" />;
}
