import { useEffect, useState } from "react";
import { attachmentUrl } from "../api";

/** Адрес картинки вложения (blob:) — после загрузки с заголовками; null — грузится; "failed" — не вышло. */
export function useAttachmentUrl(id: number, enabled = true): string | null | "failed" {
  const [url, setUrl] = useState<string | null | "failed">(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setUrl(null);
    attachmentUrl(id).then((u) => live && setUrl(u), () => live && setUrl("failed"));
    return () => { live = false; };
  }, [id, enabled]);
  return url;
}
