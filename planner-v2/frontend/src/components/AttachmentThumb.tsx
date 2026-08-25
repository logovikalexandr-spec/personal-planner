import { useState } from "react";
import { attachmentSrc } from "../api";
import type { Attachment } from "../types";

export function AttachmentThumb({
  attachment,
  className,
  onClick,
}: {
  attachment: Attachment;
  className: string;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);

  if (attachment.kind === "link") {
    return (
      <span
        className={`${className} att-fallback`}
        role="img"
        aria-label="Ссылка"
        onClick={onClick}
      >
        🔗
      </span>
    );
  }

  if (failed) {
    return (
      <span
        className={`${className} att-fallback`}
        role="img"
        aria-label="Вложение недоступно"
        onClick={onClick}
      >
        {attachment.kind === "photo" ? "🖼️" : "📎"}
      </span>
    );
  }

  return (
    <img
      className={className}
      src={attachmentSrc(attachment.id)}
      alt=""
      onClick={onClick}
      onError={() => setFailed(true)}
    />
  );
}
