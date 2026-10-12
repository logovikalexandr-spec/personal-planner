import { useAttachmentUrl } from "../lib/useAttachmentUrl";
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
  const url = useAttachmentUrl(attachment.id, attachment.kind !== "link");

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

  if (url === "failed") {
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

  if (url === null) {  // грузится — место под картинку уже стоит, без прыжка
    return <span className={`${className} att-fallback`} role="img" aria-label="Загружается" onClick={onClick} />;
  }

  return <img className={className} src={url} alt="" onClick={onClick} />;
}
