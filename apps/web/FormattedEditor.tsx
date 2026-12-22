import { useLayoutEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Unlink,
  RemoveFormatting,
} from "lucide-react";
import { formattedMail, linkTarget } from "../formattedMail";

const buttons = [
  ["bold", "Bold", Bold],
  ["italic", "Italic", Italic],
  ["underline", "Underline", Underline],
  ["insertUnorderedList", "Bulleted list", List],
  ["insertOrderedList", "Numbered list", ListOrdered],
  ["createLink", "Add link", Link2],
  ["unlink", "Remove link", Unlink],
  ["removeFormat", "Clear formatting", RemoveFormatting],
] as const;
export function FormattedEditor({
  html,
  update,
  plain,
}: {
  html: string;
  update: (body: string, html: string) => void;
  plain: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, toggle] = useState(false);
  const [error, notify] = useState("");
  useLayoutEffect(() => {
    const node = ref.current!;
    if (node.innerHTML !== html) node.innerHTML = formattedMail(html).html;
  }, [html]);
  function sync() {
    const raw = ref.current!.innerHTML;
    update(formattedMail(raw).plain, raw);
  }
  function format(command: string) {
    const editor = ref.current!;
    const selection = window.getSelection();
    if (
      !editor.contains(selection?.anchorNode || null) ||
      !editor.contains(selection?.focusNode || null)
    )
      editor.focus();
    let value = "";
    if (command === "createLink") {
      if (!window.getSelection()?.toString()) {
        notify("Select some text for the link first.");
        return;
      }
      const input = window.prompt("Enter a web address starting with https://");
      if (input === null) return;
      value = linkTarget(input);
      if (!value) {
        notify("Enter a valid HTTP or HTTPS address.");
        return;
      }
    }
    notify("");
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(command, false, value);
    sync();
  }
  return (
    <div className="mx-format">
      <div className="mx-row" role="group" aria-label="Text formatting">
        {!preview &&
          buttons.map(([command, title, Icon]) => (
            <button
              key={command}
              title={title}
              aria-label={title}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format(command)}
            >
              <Icon />
            </button>
          ))}
        <button type="button" onClick={() => toggle(!preview)}>
          {preview ? "Edit message" : "Preview message"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirm("Remove formatting and keep the plain text?")) plain();
          }}
        >
          Plain text
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      <div
        hidden={preview}
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        className="mx-formatted"
        role="textbox"
        aria-multiline="true"
        aria-label="Formatted message"
        onInput={sync}
        onDrop={(e) => e.preventDefault()}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand(
            "insertText",
            false,
            e.clipboardData.getData("text/plain"),
          );
          sync();
        }}
      />
      {preview && (
        <div
          aria-label="Message preview"
          className="mx-formatted"
          onClick={(e) => e.preventDefault()}
          dangerouslySetInnerHTML={{ __html: formattedMail(html).html }}
        />
      )}
    </div>
  );
}
