import { unzipSync, strFromU8 } from "fflate";
import { Parser } from "htmlparser2";

// Read only document text, shared strings and cached cell values. Never resolve relationships.
export function office(data: Uint8Array, word: boolean) {
  let bytes = 0,
    entries = 0;
  const files = unzipSync(data, {
    filter(f) {
      if (++entries > 2000) throw Error();
      if (
        !(word
          ? f.name === "word/document.xml"
          : /^xl\/(sharedStrings|worksheets\/sheet[1-3])\.xml$/.test(f.name))
      )
        return false;
      if ((bytes += f.originalSize) > 6000000) throw Error();
      return true;
    },
  });
  let output = "";
  const strings: string[] = [];
  for (const path of Object.keys(files).sort()) {
    if (output.length >= 30000) break;
    const shared = path === "xl/sharedStrings.xml";
    if (!word && !shared)
      output += "\n" + path.split("/").pop()!.replace(".xml", "") + "\n";
    const xml = strFromU8(files[path]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error();
    let capture = false,
      value = "",
      type = "",
      cell = "",
      depth = 0;
    const parser = new Parser(
      {
        onopentag(tag, attr) {
          if (++depth > 128) throw Error();
          if (tag === "c") {
            type = attr.t || "";
            cell = attr.r || "";
            value = "";
          }
          if (tag === "si") value = "";
          capture = word ? tag === "w:t" : tag === "v" || tag === "t";
          if (word && tag === "w:br") output += "\n";
        },
        ontext(t) {
          if (capture) {
            if (word) output += t;
            else value += t;
          }
        },
        onclosetag(tag) {
          depth--;
          capture = false;
          if (word && tag === "w:p") output += "\n";
          if (shared && tag === "si") {
            if (strings.length >= 100000) throw Error();
            strings.push(value);
          }
          if (!word && !shared) {
            if (tag === "c") {
              const display = type === "s" ? strings[Number(value)] : value;
              if (display) output += (cell ? cell + "  " : "") + display + "\t";
            }
            if (tag === "row") output += "\n";
          }
          if (output.length >= 30000) parser.pause();
        },
      },
      { xmlMode: true },
    );
    parser.end(xml);
  }
  if (!output.trim()) throw Error();
  return output.trim().slice(0, 30000);
}
