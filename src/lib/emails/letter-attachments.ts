import type { SupabaseClient } from "@supabase/supabase-js";

import { generateLetterPdf } from "@/lib/letters/pdf";
import { getLetter } from "@/lib/letters/server";

const MAX_LETTER_PDF_BYTES = 20 * 1024 * 1024;

export type EmailPdfAttachment = {
  filename: string;
  content: Buffer;
  contentType: "application/pdf";
};

export class EmailLetterAttachmentError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = "EmailLetterAttachmentError";
  }
}

export async function createLetterPdfAttachments(input: {
  supabase: SupabaseClient;
  workspaceId: string;
  workspace: Parameters<typeof generateLetterPdf>[1];
  letterIds: string[];
  canDownload: boolean;
}): Promise<EmailPdfAttachment[]> {
  const ids = [...new Set(input.letterIds)];
  if (!ids.length) return [];
  if (!input.canDownload) {
    throw new EmailLetterAttachmentError("You need letter download access to email a letter as a PDF.", 403);
  }

  const attachments: EmailPdfAttachment[] = [];
  let totalBytes = 0;
  for (const id of ids) {
    const { letter, error } = await getLetter(input.supabase, input.workspaceId, id);
    if (error || !letter) throw new EmailLetterAttachmentError("A linked letter could not be loaded as a PDF.", 404);

    let content: Buffer;
    try {
      // Render a sharing copy from the saved letter, including finalized records with older PDFs.
      content = generateLetterPdf(letter, input.workspace);
    } catch {
      throw new EmailLetterAttachmentError("The letter PDF could not be generated with its official letterhead.", 500);
    }

    totalBytes += content.byteLength;
    if (totalBytes > MAX_LETTER_PDF_BYTES) {
      throw new EmailLetterAttachmentError("The linked letter PDFs exceed the 20 MB email attachment limit. Send fewer letters or download and compress the files.");
    }

    const safeReference = letter.reference_number.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100) || "letter";
    attachments.push({ filename: `${safeReference}.pdf`, content, contentType: "application/pdf" });
  }
  return attachments;
}
