export const categories = [
  "Finance",
  "Legal",
  "Travel",
  "Spreadsheet",
  "Document",
  "Image",
  "Presentation",
  "Archive",
  "Other",
] as const;
export function classify(name: string) {
  if (/invoice|receipt|statement|payment|payslip/i.test(name)) return "Finance";
  if (/contract|agreement|\bnda\b/i.test(name)) return "Legal";
  if (/itinerary|boarding|flight|ticket/i.test(name)) return "Travel";
  const ext = name.split(".").pop()?.toLowerCase();
  if (!ext || !/^[a-z0-9]+$/.test(ext) || ext === "constructor") return "Other";
  return (
    (
      {
        xlsx: "Spreadsheet",
        xls: "Spreadsheet",
        csv: "Spreadsheet",
        tsv: "Spreadsheet",
        pdf: "Document",
        docx: "Document",
        doc: "Document",
        txt: "Document",
        jpg: "Image",
        jpeg: "Image",
        png: "Image",
        webp: "Image",
        ppt: "Presentation",
        pptx: "Presentation",
        zip: "Archive",
        gz: "Archive",
      } as Record<string, string>
    )[ext || ""] || "Other"
  );
}
