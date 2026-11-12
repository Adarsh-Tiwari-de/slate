import { z } from "zod";
import { TranscriptLanguageModeSchema } from "./transcripts.js";

export const NotesSourceSchema = z.enum(["MACHINE", "TEACHER_EDIT", "REPROCESS", "IMPORT"]);
export type NotesSource = z.infer<typeof NotesSourceSchema>;

export const NotesVersionStatusSchema = z.enum(["DRAFT", "CURRENT", "SUPERSEDED"]);
export type NotesVersionStatus = z.infer<typeof NotesVersionStatusSchema>;

export const NotesGenerationLanguageModeSchema = z.enum(["SOURCE", "ENGLISH"]);
export type NotesGenerationLanguageMode = z.infer<typeof NotesGenerationLanguageModeSchema>;

export const StructuredNotesDefinitionSchema = z.object({
  term: z.string().trim().min(1, "Term is required.").max(200),
  definition: z.string().trim().min(1, "Definition is required.").max(2000),
});
export type StructuredNotesDefinition = z.infer<typeof StructuredNotesDefinitionSchema>;

export const StructuredNotesSectionSchema = z.object({
  heading: z.string().trim().min(1, "Section heading is required.").max(300),
  summary: z.string().trim().min(1, "Section summary is required.").max(4000),
  keyPoints: z.array(z.string().trim().min(1).max(1000)).max(30),
  definitions: z.array(StructuredNotesDefinitionSchema).max(30),
  examples: z.array(z.string().trim().min(1).max(2000)).max(20),
  sourceSegmentIds: z.array(z.string().uuid()).max(100),
});
export type StructuredNotesSection = z.infer<typeof StructuredNotesSectionSchema>;

export const StructuredNotesTermSchema = z.object({
  term: z.string().trim().min(1, "Term is required.").max(200),
  explanation: z.string().trim().min(1, "Explanation is required.").max(2000),
});
export type StructuredNotesTerm = z.infer<typeof StructuredNotesTermSchema>;

export const StructuredNotesContentSchema = z.object({
  schemaVersion: z.literal(1),
  title: z.string().trim().min(1, "Notes title is required.").max(300),
  overview: z.string().trim().min(1, "Overview is required.").max(5000),
  learningObjectives: z.array(z.string().trim().min(1).max(500)).max(20),
  sections: z
    .array(StructuredNotesSectionSchema)
    .min(1, "At least one section is required.")
    .max(30),
  importantTerms: z.array(StructuredNotesTermSchema).max(50),
  recap: z.array(z.string().trim().min(1).max(1000)).max(30),
  questionsForRevision: z.array(z.string().trim().min(1).max(1000)).max(30),
  unclearPoints: z.array(z.string().trim().min(1).max(1000)).max(20).optional(),
});
export type StructuredNotesContent = z.infer<typeof StructuredNotesContentSchema>;

export const NotesVersionSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  lectureId: z.string().uuid(),
  transcriptVersionId: z.string().uuid(),
  transcriptVersionNumber: z.number().int().positive(),
  versionNumber: z.number().int().positive(),
  source: NotesSourceSchema,
  status: NotesVersionStatusSchema,
  languageMode: TranscriptLanguageModeSchema,
  schemaVersion: z.number().int().positive(),
  providerId: z.string().nullable(),
  modelId: z.string().nullable(),
  processingRunId: z.string().uuid().nullable(),
  createdByUserId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type NotesVersionSummaryDto = z.infer<typeof NotesVersionSummaryDtoSchema>;

export const NotesDetailDtoSchema = z.object({
  lectureId: z.string().uuid(),
  version: NotesVersionSummaryDtoSchema,
  content: StructuredNotesContentSchema,
  renderedMarkdown: z.string(),
});
export type NotesDetailDto = z.infer<typeof NotesDetailDtoSchema>;

export const NotesVersionListResponseSchema = z.object({
  items: z.array(NotesVersionSummaryDtoSchema),
});
export type NotesVersionListResponse = z.infer<typeof NotesVersionListResponseSchema>;

export const GenerateNotesRequestSchema = z.object({
  transcriptVersionId: z.string().uuid().optional(),
  targetLanguageMode: NotesGenerationLanguageModeSchema.default("SOURCE"),
  confirmOverwriteEdited: z.boolean().default(false),
});
export type GenerateNotesRequest = z.infer<typeof GenerateNotesRequestSchema>;

export const CreateNotesVersionRequestSchema = z.object({
  baseVersionId: z.string().uuid(),
  makeCurrent: z.boolean().default(true),
  content: StructuredNotesContentSchema,
});
export type CreateNotesVersionRequest = z.infer<typeof CreateNotesVersionRequestSchema>;

export const UpdateNotesRequestSchema = z.object({
  ifMatchVersion: z.number().int().positive(),
  content: StructuredNotesContentSchema,
});
export type UpdateNotesRequest = z.infer<typeof UpdateNotesRequestSchema>;

export function renderStructuredNotesToMarkdown(content: StructuredNotesContent): string {
  const lines: string[] = [];
  lines.push(`# ${content.title}`);
  lines.push("");
  lines.push("## Overview");
  lines.push(content.overview);

  if (content.learningObjectives.length > 0) {
    lines.push("");
    lines.push("## Learning Objectives");
    for (const obj of content.learningObjectives) {
      lines.push(`- ${obj}`);
    }
  }

  for (const section of content.sections) {
    lines.push("");
    lines.push(`## ${section.heading}`);
    lines.push(section.summary);

    if (section.keyPoints.length > 0) {
      lines.push("");
      lines.push("### Key Points");
      for (const kp of section.keyPoints) {
        lines.push(`- ${kp}`);
      }
    }

    if (section.definitions.length > 0) {
      lines.push("");
      lines.push("### Definitions");
      for (const def of section.definitions) {
        lines.push(`- **${def.term}**: ${def.definition}`);
      }
    }

    if (section.examples.length > 0) {
      lines.push("");
      lines.push("### Examples");
      for (const ex of section.examples) {
        lines.push(`- ${ex}`);
      }
    }
  }

  if (content.importantTerms.length > 0) {
    lines.push("");
    lines.push("## Important Terms");
    for (const term of content.importantTerms) {
      lines.push(`- **${term.term}**: ${term.explanation}`);
    }
  }

  if (content.recap.length > 0) {
    lines.push("");
    lines.push("## Recap");
    for (const item of content.recap) {
      lines.push(`- ${item}`);
    }
  }

  if (content.questionsForRevision.length > 0) {
    lines.push("");
    lines.push("## Questions for Revision");
    for (const q of content.questionsForRevision) {
      lines.push(`- ${q}`);
    }
  }

  if (content.unclearPoints && content.unclearPoints.length > 0) {
    lines.push("");
    lines.push("## Clarifications Needed");
    for (const unclear of content.unclearPoints) {
      lines.push(`- ${unclear}`);
    }
  }

  return lines.join("\n").trim();
}
