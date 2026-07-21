// Workers AI → pluggable transcription (self-host).
//
// The app's only Workers AI usage is Whisper voice transcription via
// `env.AI.run('@cf/openai/whisper', { audio, language })`. This adapter keeps
// that exact call shape and routes it to a configurable provider. Default
// provider is OpenAI Whisper when OPENAI_API_KEY is set; otherwise voice
// features fail loudly with a clear message instead of silently returning ''.
//
// To add a local/offline provider (e.g. whisper.cpp) implement `transcribe`.

export interface TranscribeConfig {
  openaiApiKey?: string;
  /** Override the whole transcription step (e.g. a local whisper.cpp call). */
  transcribe?: (audio: Uint8Array, language?: string) => Promise<string>;
}

export interface AIBinding {
  run(model: string, inputs: any): Promise<any>;
}

export function makeAI(config: TranscribeConfig = {}): AIBinding {
  return {
    async run(model: string, inputs: any): Promise<any> {
      if (model === '@cf/openai/whisper') {
        const audioBytes = new Uint8Array(inputs.audio as number[]);
        const language: string | undefined = inputs.language;

        if (config.transcribe) {
          return { text: await config.transcribe(audioBytes, language) };
        }
        if (config.openaiApiKey) {
          return { text: await openaiWhisper(audioBytes, language, config.openaiApiKey) };
        }
        throw new Error(
          'Voice transcription requires a provider. Set OPENAI_API_KEY (OpenAI Whisper) ' +
            'or supply a local `transcribe` function. Voice capture is optional — text capture works without it.',
        );
      }
      throw new Error(`AI model "${model}" is not supported by the self-host build`);
    },
  };
}

async function openaiWhisper(audio: Uint8Array, language: string | undefined, apiKey: string): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/webm' }), 'audio.webm');
  form.append('model', 'whisper-1');
  if (language) form.append('language', language);

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`OpenAI transcription failed: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as { text: string };
  return json.text;
}
