"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the server page a few times (every 2 s, 5 times) so a just-landed webhook shows up. */
export function CreditsRefresher() {
  const router = useRouter();
  useEffect(() => {
    let count = 0;
    const id = setInterval(() => {
      router.refresh();
      count += 1;
      if (count >= 5) clearInterval(id);
    }, 2000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}
