import { useState, useCallback } from "react";
import { useAuthStore } from "@/stores/authStore";

/**
 * XHR upload with progress. `endpoint` defaults to the image upload;
 * pass "/api/upload/resume" for PDFs (resolves with the updated User).
 */
export function useFileUpload<T = { url: string; filename: string }>(endpoint = "/api/upload") {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(
    (file: File): Promise<T> => {
      setUploading(true);
      setProgress(0);
      setError(null);

      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) setProgress((e.loaded / e.total) * 100);
        });

        xhr.addEventListener("load", () => {
          setUploading(false);
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText).data as T);
          } else {
            let msg = `Upload failed (${xhr.status})`;
            try {
              msg = JSON.parse(xhr.responseText).error ?? msg;
            } catch {
              /* keep default */
            }
            setError(msg);
            reject(new Error(msg));
          }
        });

        xhr.addEventListener("error", () => {
          setUploading(false);
          setError("Upload failed");
          reject(new Error("Upload failed"));
        });

        const formData = new FormData();
        formData.append("file", file, file.name);

        xhr.open("POST", endpoint);
        const token = useAuthStore.getState().token;
        if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.send(formData);
      });
    },
    [endpoint],
  );

  return { upload, uploading, progress, error };
}
