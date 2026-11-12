import type { AppConfig } from "@slate/config";
import { FfmpegAudioPreprocessor } from "./audio-preprocessor.js";
import { HttpDiarizationProvider, NoopDiarizationProvider } from "./diarization.js";
import { MockDiarizationProvider, MockTranscriptionProvider } from "./mock-providers.js";
import {
  MockNotesProvider,
  OllamaNotesProvider,
  OpenAiNotesProvider,
  type NotesGenerationProvider,
} from "./notes.js";
import { OpenAiTranscriptionProvider } from "./stt-openai.js";
import { WhisperCliTranscriptionProvider } from "./stt-whisper-cli.js";
import {
  ProviderConfigurationError,
  ProviderRegistry,
  type AudioPreprocessor,
  type DiarizationProvider,
  type TranscriptionProvider,
} from "./types.js";

export interface ProviderSuite {
  registry: ProviderRegistry;
  preprocessor: AudioPreprocessor;
  sttProvider: TranscriptionProvider;
  diarizationProvider: DiarizationProvider;
  notesProvider: NotesGenerationProvider;
}

export function createNotesProvider(config: AppConfig): NotesGenerationProvider {
  if (config.notesProvider === "openai") {
    if (!config.openaiApiKey) {
      throw new ProviderConfigurationError(
        "OPENAI_API_KEY must be set when NOTES_PROVIDER=openai.",
      );
    }
    return new OpenAiNotesProvider({
      apiKey: config.openaiApiKey,
      baseUrl: config.openaiBaseUrl,
      model: config.openaiNotesModel,
    });
  }
  if (config.notesProvider === "ollama") {
    return new OllamaNotesProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
    });
  }
  return new MockNotesProvider();
}

export function createAudioProviderSuite(config: AppConfig): ProviderSuite {
  const registry = new ProviderRegistry();
  const preprocessor = new FfmpegAudioPreprocessor(config.ffmpegPath, config.ffprobePath);
  registry.register(preprocessor.capabilities);

  let sttProvider: TranscriptionProvider;
  if (config.sttProvider === "openai") {
    if (!config.openaiApiKey) {
      throw new ProviderConfigurationError("OPENAI_API_KEY must be set when STT_PROVIDER=openai.");
    }
    sttProvider = new OpenAiTranscriptionProvider({
      apiKey: config.openaiApiKey,
      baseUrl: config.openaiBaseUrl,
      model: config.openaiSttModel,
    });
  } else if (config.sttProvider === "whisper_cli") {
    sttProvider = new WhisperCliTranscriptionProvider(config.whisperCliPath, config.whisperModel);
  } else {
    sttProvider = new MockTranscriptionProvider();
  }
  registry.register(sttProvider.capabilities);

  let diarizationProvider: DiarizationProvider;
  if (config.diarizationProvider === "none") {
    diarizationProvider = new NoopDiarizationProvider();
  } else if (config.diarizationProvider === "pyannote_http") {
    if (!config.diarizationServiceUrl) {
      throw new ProviderConfigurationError(
        "DIARIZATION_SERVICE_URL must be set when DIARIZATION_PROVIDER=pyannote_http.",
      );
    }
    diarizationProvider = new HttpDiarizationProvider(config.diarizationServiceUrl);
  } else {
    diarizationProvider = new MockDiarizationProvider();
  }
  registry.register(diarizationProvider.capabilities);

  const notesProvider = createNotesProvider(config);
  registry.register(notesProvider.capabilities);

  return {
    registry,
    preprocessor,
    sttProvider,
    diarizationProvider,
    notesProvider,
  };
}
