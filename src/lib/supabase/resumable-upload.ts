"use client";

import { Upload } from "tus-js-client";
import { createClient } from "@/lib/supabase/client";
import { getSupabasePublicConfig } from "@/lib/env";

export const MAX_PRIVATE_UPLOAD_BYTES = 50 * 1024 * 1024;

export async function uploadPrivateFileResumable(
  bucketName: string,
  objectName: string,
  file: File,
  onProgress?: (percentage: number) => void,
) {
  if (file.size > MAX_PRIVATE_UPLOAD_BYTES) throw new Error("Files may be up to 50 MB each.");
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session expired. Sign in again before uploading.");

  const config = getSupabasePublicConfig();
  const projectHost = new URL(config.NEXT_PUBLIC_SUPABASE_URL);
  const storageHost = projectHost.hostname.endsWith(".supabase.co")
    ? projectHost.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co")
    : projectHost.host;
  const storageOrigin = projectHost.hostname.endsWith(".supabase.co") ? `https://${storageHost}` : `${projectHost.protocol}//${storageHost}`;
  const endpoint = `${storageOrigin}/storage/v1/upload/resumable`;

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint,
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000],
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: {
        authorization: `Bearer ${token}`,
        apikey: config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        "x-upsert": "false",
      },
      metadata: {
        bucketName,
        objectName,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      onError: reject,
      onProgress: (uploadedBytes, totalBytes) => onProgress?.(Math.floor(uploadedBytes / totalBytes * 100)),
      onSuccess: () => resolve(),
    });
    upload.start();
  });
}
