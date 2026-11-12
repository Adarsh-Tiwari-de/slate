# 05 — Audio Processing, Transcription and AI Notes

## 1. Goals and quality principles

Slate's defining capability is a detailed, near-verbatim lecture transcript that remains useful for study. The pipeline must:
- support Hindi, English and Hinglish/code-switching;
- preserve the spoken language and writing system as accurately as possible;
- preserve relevant student questions and teacher answers;
- label speakers where evidence supports it;
- attach timestamps to transcript segments;
- prioritize identifying the teacher without erasing other speakers;
- avoid hallucinating speech or adding context not present in the recording;
- make uncertainty visible to the teacher during review.

Do not optimize for a short summary at the expense of transcript fidelity.

## 2. End-to-end processing stages

```text
Upload accepted
   ↓
Security/file validation + checksum
   ↓
Media inspection
   ↓
Audio normalization
   ↓
Optional conservative denoise / VAD
   ↓
Speech-to-text
   ↓
Speaker diarization
   ↓
Alignment / timestamp normalization
   ↓
Canonical transcript validation
   ↓
Persist machine transcript version
   ↓
Generate structured notes
   ↓
Persist notes version linked to transcript version
   ↓
REVIEW_REQUIRED
   ↓
Teacher review and publication
```

Stages should be persisted as processing checkpoints. The worker must be able to resume or safely rerun.

## 3. Upload validation

- Allow audio formats only. Proposed initial allow-list: WAV, MP3, M4A/AAC and WebM/Opus where the media stack supports decoding.
- Do not trust extension or browser `Content-Type`. Inspect file signature/container and decode metadata.
- Proposed maximum duration: 2 hours (DECIDED).
- Maximum byte size is an OPEN CONFIGURATION; define `MAX_AUDIO_UPLOAD_BYTES` based on storage, proxy and worker capacity. Enforce at API, reverse proxy and storage layers.
- Reject malformed, zero-byte, unsupported, truncated or suspicious files.
- Generate a random storage key; never use the user filename as a path.
- Compute SHA-256 checksum.
- Scan with available malware scanning in production; at minimum, decode in a restricted worker environment.
- Store original file privately and immutably.
- Validate actual duration from decoded media, not user metadata.

## 4. Media preprocessing

1. Probe codec, sample rate, channels, duration and bitrate.
2. Convert to a canonical working format supported by selected provider (commonly mono PCM WAV at a provider/model-supported sample rate).
3. Preserve original audio unchanged.
4. Optional denoising must be conservative. Save a derived file and retain original.
5. Avoid aggressive noise gates that clip quiet student questions or word endings.
6. Use voice activity detection to identify speech regions and manage chunking; do not treat VAD output as a transcript.
7. Normalize loudness only where it improves model input and does not distort dynamics.
8. Keep preprocessing configuration/version in processing provenance.

Teacher speech priority means:
- teacher voice may be used as a reference for speaker matching if the institution enables it and consent is obtained;
- the diarization stage should attempt to identify the teacher as the primary speaker;
- student questions and answers remain in the transcript;
- low-confidence speaker assignment should remain `UNKNOWN` rather than falsely labelling.

## 5. Language handling

Expected input:
- Hindi (spoken Hindi, generally rendered in Devanagari unless teacher/institution selects another output policy).
- English.
- Hinglish/code-switching, including English technical terms inside Hindi sentences and vice versa.

Requirements:
- Do not force the whole recording into one language if the speaker switches languages.
- Keep original spoken language; do not translate by default.
- Preserve technical terms, acronyms, names and code identifiers.
- Admin/teacher may supply subject-specific vocabulary hints.
- Provider language hints should include Hindi and English when the recording is mixed.
- Use context only as recognition guidance. Do not let prompts insert words that were not spoken.
- Store detected language metadata at transcript and, where possible, segment level.
- If the provider cannot identify segment language, set it to unknown rather than infer with false certainty.

## 6. Canonical transcript schema

Example:
```json
{
  "schemaVersion": 1,
  "languageMode": "HINGLISH",
  "languagesDetected": ["hi", "en"],
  "speakers": [
    {
      "id": "speaker-uuid",
      "providerLabel": "SPEAKER_00",
      "displayLabel": "Teacher",
      "kind": "TEACHER",
      "isPrimaryTeacher": true
    }
  ],
  "segments": [
    {
      "id": "segment-uuid",
      "sequence": 0,
      "startMs": 1250,
      "endMs": 5420,
      "text": "Today we will discuss normalization.",
      "speakerId": "speaker-uuid",
      "language": "en",
      "confidence": 0.91,
      "isEdited": false
    }
  ]
}
```

Rules:
- `startMs` and `endMs` are non-negative integers.
- `endMs >= startMs`.
- Segment ordering follows start time, with stable ordering for overlapping speech.
- Do not require every segment to have a speaker ID.
- Confidence is optional and provider-dependent; do not fabricate it.
- Text must be Unicode-safe and preserve punctuation/script.
- Keep original provider label separate from teacher-editable display label.
- Speaker IDs are version-scoped.
- Segment timestamps must be anchored to the original audio timeline, not a temporary chunk timeline.

## 7. Long audio and chunking

A two-hour recording may exceed a provider's file-size or duration limits. Implement chunking as a first-class pipeline feature:
- Split on VAD/silence boundaries where possible.
- Use small overlap windows between chunks to avoid clipping words.
- Keep each chunk's absolute start offset.
- Carry limited prior transcript/context where supported, but avoid prompt contamination.
- Merge segment timestamps using the chunk offset.
- Deduplicate overlap text conservatively; do not drop repeated words that were genuinely spoken.
- Reconcile speaker identities across chunks using embeddings/reference matching when supported.
- Preserve overlapping speech where possible.
- Store chunk manifest and provider call metadata for retry/debugging.
- A failed chunk should be retryable without reprocessing successful chunks if checkpoint design supports it.

## 8. Speaker diarization and teacher reference samples

Diarization answers “who spoke when”; it does not inherently know a person's real identity. Provider labels such as `SPEAKER_00` are anonymous until mapped.

MVP:
- Generate anonymous speaker labels.
- Teacher can rename labels in the editor.
- Where provider supports it, allow teacher reference audio to help map the teacher voice to a speaker.
- Any reference recording must be voluntarily supplied with explicit consent, stored privately, and deletable.
- A voice reference is for speaker identification only; no voice cloning or speech synthesis.
- A match is a suggestion, not a guaranteed identity. Teacher must be able to correct it.
- Avoid storing reusable voice embeddings indefinitely without a documented policy.

## 9. Provider strategy

The STT provider must be swappable. Implement adapters and a capability matrix. Potential approaches:
- Local Whisper-family models or compatible local inference.
- WhisperX-style alignment and diarization workflow with compatible local components.
- pyannote.audio for diarization where license, model access and deployment conditions permit.
- A cloud provider only if institution configuration explicitly allows it.

Important current-provider caveat:
OpenAI's current speech-to-text guide recommends `gpt-transcribe` for recorded audio. The guide states that several older transcription models, including the diarization-specific `gpt-4o-transcribe-diarize`, are deprecated with shutdown scheduled for 26 February 2027. Its new general transcription path should not be assumed to provide the exact same diarization/word-timestamp behavior as the deprecated specialized models. Therefore:
- do not hard-code that provider's deprecated diarization model as Slate's architecture;
- separate transcription, diarization and alignment interfaces;
- verify current provider capabilities immediately before integration;
- test representative Hindi, English and Hinglish audio.

A provider's advertised language support is not sufficient. Build a representative evaluation set and measure quality.

## 10. Notes generation

Notes are generated only after a valid transcript version exists. They must be grounded in that transcript, not general model knowledge.

Suggested structured schema:
```json
{
  "schemaVersion": 1,
  "title": "Database Normalization",
  "overview": "A concise overview of the lecture.",
  "learningObjectives": [
    "Explain functional dependencies.",
    "Differentiate 1NF, 2NF and 3NF."
  ],
  "sections": [
    {
      "heading": "Functional Dependencies",
      "summary": "A concise explanation based on the lecture.",
      "keyPoints": ["..."],
      "definitions": [
        {"term": "Functional dependency", "definition": "..."}
      ],
      "examples": ["..."],
      "sourceSegmentIds": ["segment-uuid"]
    }
  ],
  "importantTerms": [
    {"term": "Normalization", "explanation": "..."}
  ],
  "recap": ["..."],
  "questionsForRevision": ["..."]
}
```

Rules:
- Preserve the source lecture's language by default. If the lecture is mixed, use a readable consistent language while preserving technical terms; teacher can select English or source-language mode.
- Do not invent definitions, examples, dates or claims absent from the transcript.
- If a concept is unclear or incomplete in the lecture, mark it as unclear rather than filling gaps with unsupported facts.
- Notes should be structured and concise, but the transcript remains the authoritative record of what was said.
- Include source segment references internally so teacher can trace generated content.
- Never expose raw model reasoning.
- Validate generated JSON with Zod. Retry once with a repair prompt for malformed structure; if still invalid, mark generation failed and show a safe error.
- A teacher-edited notes version must never be silently overwritten by regeneration.
- Store the transcript version ID used for every notes version.

## 11. Teacher review experience requirements

Transcript editor:
- Segment list with timestamp, speaker label and editable text.
- Click timestamp to seek audio if playback is enabled.
- Rename speakers.
- Add/delete/merge/split segments only if implemented with timestamp validation.
- Save as a new version.
- Indicate machine-generated vs teacher-edited segments.
- Warn on unsaved changes.
- Provide search within transcript.
- Support large transcripts with virtualization or pagination.

Notes editor:
- Structured sections rather than one giant text area.
- Edit heading, overview, objectives, sections, definitions, key points and recap.
- Show “Generated from transcript version N”.
- Regenerate only after explicit confirmation.
- Preview student rendering.

## 12. Evaluation and quality assurance

Create a consented, institution-owned evaluation set containing:
- clean English lecture
- clean Hindi lecture
- code-switched Hinglish lecture
- lecture with quiet student questions
- lecture with background fan/room noise
- lecture with multiple speakers and interruptions
- lecture with technical terms/acronyms
- long recording spanning multiple chunks

Track:
- Word Error Rate (WER), with language/script-appropriate normalization.
- Character Error Rate (CER) for Hindi where appropriate.
- Speaker diarization error rate (DER) if reliable ground truth exists.
- Timestamp alignment error.
- Teacher speech recall.
- Student-question recall.
- Human correction time.
- Notes factuality and unsupported-claim rate.

Do not claim an accuracy percentage until measured on the target lecture domain.
