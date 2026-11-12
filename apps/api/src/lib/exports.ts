import fs from "node:fs";
import zlib from "node:zlib";
import {
  type LectureSummaryDto,
  type NotesDetailDto,
  type NotesExportFormat,
  renderStructuredNotesToMarkdown,
  type TranscriptDetailDto,
  type TranscriptExportFormat,
} from "@slate/contracts";
import PDFDocument from "pdfkit";

export interface GeneratedExportFile {
  filename: string;
  contentType: string;
  data: Buffer;
}

interface DocumentLine {
  kind: "h1" | "h2" | "meta" | "body" | "bullet";
  text: string;
}

const CANDIDATE_UNICODE_FONTS = [
  "C:/Windows/Fonts/Nirmala.ttc",
  "C:/Windows/Fonts/segoeui.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
];

let cachedFontPath: string | null | undefined;

function detectUnicodeFontPath(): string | null {
  if (cachedFontPath !== undefined) {
    return cachedFontPath;
  }
  for (const candidate of CANDIDATE_UNICODE_FONTS) {
    try {
      if (candidate.endsWith(".ttf") && fs.existsSync(candidate)) {
        cachedFontPath = candidate;
        return cachedFontPath;
      }
    } catch {
      // Ignore inaccessible system font paths
    }
  }
  cachedFontPath = null;
  return null;
}

export function sanitizeExportFilenameBase(title: string): string {
  const cleaned = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
  return (cleaned || "slate-lecture").slice(0, 64);
}

export function buildContentDisposition(filename: string): string {
  const safeAscii = filename.replace(/["\\\r\n;]/g, "_");
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(safeAscii)}`;
}

function formatTimestampMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = zlib.deflateRawSync(entry.content);
    const crc = crc32(entry.content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function buildDocxBuffer(lines: DocumentLine[]): Buffer {
  const paragraphs = lines
    .map((line) => {
      const sizeHalfPt =
        line.kind === "h1" ? 32 : line.kind === "h2" ? 24 : line.kind === "meta" ? 18 : 22;
      const boldXml = line.kind === "h1" || line.kind === "h2" ? "<w:b/>" : "";
      const colorXml = line.kind === "meta" ? '<w:color w:val="555555"/>' : "";
      const text = line.kind === "bullet" ? `• ${line.text}` : line.text;
      return `<w:p><w:r><w:rPr>${boldXml}${colorXml}<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
    })
    .join("");

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildZipArchive([
    { name: "[Content_Types].xml", content: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", content: Buffer.from(relsXml, "utf8") },
    { name: "word/document.xml", content: Buffer.from(documentXml, "utf8") },
  ]);
}

async function buildPdfBuffer(lines: DocumentLine[]): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const fontPath = detectUnicodeFontPath();
    if (fontPath) {
      try {
        doc.font(fontPath);
      } catch {
        doc.font("Helvetica");
      }
    } else {
      doc.font("Helvetica");
    }

    for (const line of lines) {
      if (line.kind === "h1") {
        doc.fontSize(17).fillColor("#111827").text(line.text);
        doc.moveDown(0.4);
      } else if (line.kind === "h2") {
        doc.moveDown(0.4);
        doc.fontSize(13).fillColor("#1f2937").text(line.text);
        doc.moveDown(0.2);
      } else if (line.kind === "meta") {
        doc.fontSize(9).fillColor("#6b7280").text(line.text);
      } else if (line.kind === "bullet") {
        doc.fontSize(10.5).fillColor("#111827").text(`• ${line.text}`, { indent: 12 });
      } else {
        doc.fontSize(10.5).fillColor("#111827").text(line.text);
      }
      doc.moveDown(0.15);
    }

    doc.end();
  });
}

function buildTranscriptLines(
  lecture: LectureSummaryDto,
  transcript: TranscriptDetailDto,
): DocumentLine[] {
  const speakerMap = new Map(transcript.speakers.map((sp) => [sp.id, sp]));
  const lines: DocumentLine[] = [
    { kind: "h1", text: lecture.title },
    {
      kind: "meta",
      text: `${lecture.courseCode} · ${lecture.semesterName} · ${lecture.subjectCode} (${lecture.subjectTitle})`,
    },
    {
      kind: "meta",
      text: `Transcript v${transcript.version.versionNumber} (${transcript.version.source}) · Language: ${transcript.version.languageMode}`,
    },
  ];

  for (const seg of transcript.segments) {
    const sp = seg.speakerId ? speakerMap.get(seg.speakerId) : undefined;
    const speakerLabel = sp ? `${sp.displayLabel} (${sp.speakerKind})` : "Unassigned";
    lines.push({
      kind: "body",
      text: `[${formatTimestampMs(seg.startMs)} - ${formatTimestampMs(seg.endMs)}] ${speakerLabel}: ${seg.text}`,
    });
  }

  return lines;
}

function buildNotesLines(lecture: LectureSummaryDto, notes: NotesDetailDto): DocumentLine[] {
  const c = notes.content;
  const lines: DocumentLine[] = [
    { kind: "h1", text: c.title },
    {
      kind: "meta",
      text: `${lecture.courseCode} · ${lecture.subjectCode} (${lecture.subjectTitle}) · Notes v${notes.version.versionNumber} · Generated from transcript v${notes.version.transcriptVersionNumber}`,
    },
    { kind: "h2", text: "Overview" },
    { kind: "body", text: c.overview },
  ];

  if (c.learningObjectives.length > 0) {
    lines.push({ kind: "h2", text: "Learning Objectives" });
    for (const obj of c.learningObjectives) {
      lines.push({ kind: "bullet", text: obj });
    }
  }

  for (const section of c.sections) {
    lines.push({ kind: "h2", text: section.heading });
    lines.push({ kind: "body", text: section.summary });
    for (const kp of section.keyPoints) {
      lines.push({ kind: "bullet", text: kp });
    }
    for (const def of section.definitions) {
      lines.push({ kind: "bullet", text: `${def.term}: ${def.definition}` });
    }
    for (const ex of section.examples) {
      lines.push({ kind: "bullet", text: `Example: ${ex}` });
    }
  }

  if (c.importantTerms.length > 0) {
    lines.push({ kind: "h2", text: "Important Terms" });
    for (const term of c.importantTerms) {
      lines.push({ kind: "bullet", text: `${term.term}: ${term.explanation}` });
    }
  }

  if (c.recap.length > 0) {
    lines.push({ kind: "h2", text: "Recap" });
    for (const item of c.recap) {
      lines.push({ kind: "bullet", text: item });
    }
  }

  if (c.questionsForRevision.length > 0) {
    lines.push({ kind: "h2", text: "Questions for Revision" });
    for (const q of c.questionsForRevision) {
      lines.push({ kind: "bullet", text: q });
    }
  }

  return lines;
}

export async function generateTranscriptExport(
  lecture: LectureSummaryDto,
  transcript: TranscriptDetailDto,
  format: TranscriptExportFormat,
): Promise<GeneratedExportFile> {
  const base = sanitizeExportFilenameBase(lecture.title);
  const lines = buildTranscriptLines(lecture, transcript);

  if (format === "txt") {
    const text = lines.map((line) => line.text).join("\n\n");
    return {
      filename: `${base}-transcript-v${transcript.version.versionNumber}.txt`,
      contentType: "text/plain; charset=utf-8",
      data: Buffer.from(text, "utf8"),
    };
  }

  if (format === "docx") {
    return {
      filename: `${base}-transcript-v${transcript.version.versionNumber}.docx`,
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      data: buildDocxBuffer(lines),
    };
  }

  return {
    filename: `${base}-transcript-v${transcript.version.versionNumber}.pdf`,
    contentType: "application/pdf",
    data: await buildPdfBuffer(lines),
  };
}

export async function generateNotesExport(
  lecture: LectureSummaryDto,
  notes: NotesDetailDto,
  format: NotesExportFormat,
): Promise<GeneratedExportFile> {
  const base = sanitizeExportFilenameBase(lecture.title);

  if (format === "md") {
    const markdown = renderStructuredNotesToMarkdown(notes.content);
    const header = `<!-- Slate Notes v${notes.version.versionNumber} · Generated from transcript v${notes.version.transcriptVersionNumber} -->\n\n`;
    return {
      filename: `${base}-notes-v${notes.version.versionNumber}.md`,
      contentType: "text/markdown; charset=utf-8",
      data: Buffer.from(`${header}${markdown}\n`, "utf8"),
    };
  }

  const lines = buildNotesLines(lecture, notes);

  if (format === "txt") {
    const text = lines
      .map((line) => (line.kind === "bullet" ? `- ${line.text}` : line.text))
      .join("\n\n");
    return {
      filename: `${base}-notes-v${notes.version.versionNumber}.txt`,
      contentType: "text/plain; charset=utf-8",
      data: Buffer.from(text, "utf8"),
    };
  }

  if (format === "docx") {
    return {
      filename: `${base}-notes-v${notes.version.versionNumber}.docx`,
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      data: buildDocxBuffer(lines),
    };
  }

  return {
    filename: `${base}-notes-v${notes.version.versionNumber}.pdf`,
    contentType: "application/pdf",
    data: await buildPdfBuffer(lines),
  };
}
