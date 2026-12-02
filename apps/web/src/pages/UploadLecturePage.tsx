import {
  ALLOWED_AUDIO_EXTENSIONS,
  type AudioLanguageHint,
  type LectureSummaryDto,
  type ScopedSubjectDto,
  type UploadContentUploadedDto,
  type UploadSessionResponseDto,
} from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { apiRequest, type ApiClientError, uploadBinaryRequest } from "../lib/api-client";

const ACCEPTED_FILE_INPUT = `${ALLOWED_AUDIO_EXTENSIONS.join(",")},audio/*`;

export function UploadLecturePage() {
  const navigate = useNavigate();

  const subjectsQuery = useQuery<{ items: ScopedSubjectDto[] }, ApiClientError>({
    queryKey: ["academics", "my-subjects"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: ScopedSubjectDto[] }>("/api/v1/academics/my-subjects", { signal }),
    retry: false,
  });

  const [subjectId, setSubjectId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [lectureDate, setLectureDate] = useState("");
  const [languageHint, setLanguageHint] = useState<AudioLanguageHint>("AUTO");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const subjects = subjectsQuery.data?.items ?? [];
  const effectiveSubjectId = subjectId || subjects[0]?.subjectId || "";

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!effectiveSubjectId) {
      setErrorMessage("Please select an assigned subject.");
      return;
    }
    if (!selectedFile) {
      setErrorMessage("Please select an audio file to upload.");
      return;
    }

    const mimeType = selectedFile.type || "audio/wav";
    try {
      setUploadStage("Creating upload session...");
      const sessionInfo = await apiRequest<UploadSessionResponseDto>("/api/v1/lectures/uploads", {
        method: "POST",
        body: {
          subjectId: effectiveSubjectId,
          title: title.trim(),
          description: description.trim(),
          lectureDate: lectureDate || null,
          languageHint,
          filename: selectedFile.name,
          mimeType,
          sizeBytes: selectedFile.size,
        },
      });

      setUploadStage("Uploading audio stream...");
      await uploadBinaryRequest<UploadContentUploadedDto>(
        sessionInfo.uploadPath,
        selectedFile,
        mimeType,
      );

      setUploadStage("Inspecting audio-only media...");
      const lecture = await apiRequest<LectureSummaryDto>(sessionInfo.completePath, {
        method: "POST",
        body: {},
      });

      void navigate(`/lectures/${lecture.id}`);
    } catch (err) {
      setUploadStage(null);
      setErrorMessage(err instanceof Error ? err.message : "Audio upload failed.");
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Upload Lecture Audio</h1>
        <p className="text-sm text-text-muted mt-1">
          Audio-only uploads (WAV, MP3, M4A, AAC, WebM, OGG/Opus). Maximum 2 hours per lecture.
          Video files are rejected automatically.
        </p>
      </div>

      {subjectsQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading assigned subjects...
        </div>
      ) : subjects.length === 0 ? (
        <div
          role="status"
          className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted"
        >
          You have no assigned subjects yet. Ask an institution administrator to assign your
          subjects before uploading lecture audio.
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-4"
        >
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
            >
              {errorMessage}
            </div>
          ) : null}

          {uploadStage ? (
            <div
              role="status"
              className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-sm text-text"
            >
              {uploadStage}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="upload-subject"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Subject
            </label>
            <select
              id="upload-subject"
              required
              value={effectiveSubjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            >
              {subjects.map((subj) => (
                <option key={subj.subjectId} value={subj.subjectId}>
                  {subj.courseCode} · {subj.semesterName} · {subj.subjectCode} — {subj.subjectTitle}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="upload-title"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Lecture title
            </label>
            <input
              id="upload-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Week 4 — Dynamic Programming & Recurrences"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="upload-language"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Spoken language hint
              </label>
              <select
                id="upload-language"
                value={languageHint}
                onChange={(e) => setLanguageHint(e.target.value as AudioLanguageHint)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="AUTO">Auto (Hindi / English / Hinglish)</option>
                <option value="HINGLISH">Hinglish (Code-switched)</option>
                <option value="HI">Hindi</option>
                <option value="EN">English</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="upload-date"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Lecture date (optional)
              </label>
              <input
                id="upload-date"
                type="date"
                max={(() => {
                  const now = new Date();
                  const y = now.getFullYear();
                  const m = String(now.getMonth() + 1).padStart(2, "0");
                  const d = String(now.getDate()).padStart(2, "0");
                  return `${y}-${m}-${d}`;
                })()}
                value={lectureDate}
                onChange={(e) => {
                  const now = new Date();
                  const maxDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
                  const val = e.target.value;
                  if (val && val > maxDate) {
                    setLectureDate(maxDate);
                  } else {
                    setLectureDate(val);
                  }
                }}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="upload-desc" className="block text-xs font-medium text-text-muted mb-1">
              Topic summary (optional)
            </label>
            <textarea
              id="upload-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key topics covered or student Q&A highlights"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="upload-file" className="block text-xs font-medium text-text-muted mb-1">
              Audio file
            </label>
            <input
              id="upload-file"
              type="file"
              required
              accept={ACCEPTED_FILE_INPUT}
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] ?? null);
                setErrorMessage(null);
              }}
              className="block w-full text-sm text-text file:mr-4 file:rounded-md file:border file:border-border file:bg-surface-elevated file:px-3 file:py-1.5 file:text-xs file:font-medium"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={Boolean(uploadStage)}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
            >
              {uploadStage ? "Uploading..." : "Upload Lecture Audio"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
