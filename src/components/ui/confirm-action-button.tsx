"use client";

import type { ReactNode } from "react";

export function ConfirmActionButton({
  action,
  children,
  confirmation,
  className,
}: {
  action: (formData: FormData) => void | Promise<void>;
  children: ReactNode;
  confirmation: string;
  className?: string;
}) {
  return <form action={action} onSubmit={(event) => {
    if (!window.confirm(confirmation)) event.preventDefault();
  }}>
    <button type="submit" className={className}>{children}</button>
  </form>;
}
