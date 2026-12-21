import Link from "next/link";

import { splitTextLinks } from "@/lib/text-links";

export function LinkifiedText({ text, className = "" }: { text: string; className?: string }) {
  return <span className={className}>{splitTextLinks(text).map((segment, index) => {
    if (!segment.href) return <span key={index}>{segment.text}</span>;
    const linkClass = "break-all font-medium underline decoration-current/50 underline-offset-2 hover:decoration-current";
    return segment.external
      ? <a key={index} href={segment.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{segment.text}</a>
      : <Link key={index} href={segment.href} className={linkClass}>{segment.text}</Link>;
  })}</span>;
}
