import { useRef } from "react";
import { Bold, Italic, Code, Strikethrough } from "lucide-react";
import { formatting } from "../api/mailFormatting";

const marks = [
  ["Bold", "**", Bold],
  ["Italic", "_", Italic],
  ["Code", "`", Code],
  ["Strike", "~~", Strikethrough],
] as const;
export function MailEditor({
  body,
  rich,
  onChange,
}: {
  body: string;
  rich: boolean;
  onChange: (body: string, rich: boolean) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  function mark(delimiter: string) {
    const field = input.current!;
    const { selectionStart: start, selectionEnd: end } = field;
    const selection = body.slice(start, end) || "text";
    const formatted =
      body.slice(0, start) +
      delimiter +
      selection +
      delimiter +
      body.slice(end);
    if (formatted.length > 100000) return;
    onChange(formatted, true);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(
        start + delimiter.length,
        start + delimiter.length + selection.length,
      );
    });
  }
  return (
    <div>
      <div className="mx-row">
        {marks.map(([label, syntax, Icon]) => (
          <button
            key={label}
            type="button"
            onClick={() => mark(syntax)}
            title={label}
            aria-label={label}
          >
            <Icon />
          </button>
        ))}
        <button
          type="button"
          aria-pressed={rich}
          onClick={() => onChange(body, !rich)}
        >
          {rich ? "Rich text enabled" : "Plain text"}
        </button>
      </div>
      <textarea
        ref={input}
        aria-label="Message"
        rows={7}
        maxLength={100000}
        value={body}
        placeholder="Write a message…"
        style={{ width: "100%" }}
        onChange={(e) => onChange(e.target.value, rich)}
      />
      {rich && (
        <div>
          <small>Delivery preview · inline formatting only</small>
          <div className="mx-body">
            {formatting(body).map(({ text, tag: Tag }, i) =>
              Tag ? <Tag key={i}>{text}</Tag> : text,
            )}
          </div>
        </div>
      )}
    </div>
  );
}
