/**
 * Single source of truth for the AI model (configured in code only; hidden from user Settings).
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

/**
 * Optional Gemini API Study Companion.
 * Uses the user's own API key saved ONLY in local IndexedDB settings (never bundled or committed).
 */
export async function callGemini(params: {
  apiKey: string;
  prompt: string;
  imagePngBase64?: string;
}): Promise<string> {
  const key = params.apiKey.trim();
  if (!key) {
    throw new Error('Add your Gemini API key in Settings → AI Assistant to unlock handwriting OCR, summaries, math help, and AI flashcards.');
  }
  const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];

  if (params.imagePngBase64) {
    const clean = params.imagePngBase64.replace(/^data:image\/\w+;base64,/, '');
    parts.push({
      inline_data: {
        mime_type: 'image/png',
        data: clean,
      },
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_GEMINI_MODEL)}:generateContent`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: 8192,
        thinkingConfig: {
          thinkingLevel: 'low',
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API returned ${res.status}: ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return text;
}
