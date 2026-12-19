import type { Metadata } from "next";

import { EmploymentSigningPage } from "@/components/employment/employment-signing-page";

export const metadata: Metadata = {
  title: "Review employment agreement",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default function EmploymentSignPage() {
  return <EmploymentSigningPage />;
}
