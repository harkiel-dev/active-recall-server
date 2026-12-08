// server/src/services/ai.service.js
const { GoogleGenAI, Type } = require('@google/genai');
const {
  STUDY_PACK_SYSTEM_PROMPT,
  buildStudyPackUserPrompt,
} = require('../config/prompts');

const MODEL_NAME = 'gemini-2.5-flash';
const REQUEST_TIMEOUT_MS = 25000;
const MAX_RETRIES = 2;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

function sanitizeText(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLength);
}

function extractJsonObject(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Empty response returned by AI model.');
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Model response did not contain valid JSON.');
  }
}

function validateAndSanitizeStudyPack(parsed, fallbackTitle) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Parsed study pack is not an object.');
  }

  const summary = sanitizeText(parsed.summary, 1500);
  if (!summary) {
    throw new Error('Study pack missing valid summary.');
  }

  const keyConcepts = Array.isArray(parsed.keyConcepts)
    ? parsed.keyConcepts.map((c) => sanitizeText(c, 160)).filter(Boolean).slice(0, 8)
    : [];

  const flashcards = Array.isArray(parsed.flashcards)
    ? parsed.flashcards
        .map((card) => ({
          front: sanitizeText(card?.front, 400),
          back: sanitizeText(card?.back, 1000),
        }))
        .filter((card) => card.front && card.back)
        .slice(0, 10)
    : [];

  const quizQuestions = Array.isArray(parsed.quizQuestions)
    ? parsed.quizQuestions
        .map((q) => {
          const question = sanitizeText(q?.question, 500);
          const options = Array.isArray(q?.options)
            ? q.options.map((opt) => sanitizeText(opt, 250)).filter(Boolean).slice(0, 6)
            : [];
          const rawCorrect = sanitizeText(q?.correctAnswer, 250);
          const correctAnswer = options.includes(rawCorrect) ? rawCorrect : options[0] || '';
          const explanation = sanitizeText(q?.explanation, 600);

          return { question, options, correctAnswer, explanation };
        })
        .filter((q) => q.question && q.options.length >= 2 && q.correctAnswer)
        .slice(0, 8)
    : [];

  if (flashcards.length === 0 || quizQuestions.length === 0) {
    throw new Error('Study pack must include at least one flashcard and quiz question.');
  }

  return {
    title: sanitizeText(fallbackTitle, 160),
    summary,
    keyConcepts,
    flashcards,
    quizQuestions,
  };
}

function buildFallbackStudyPack({ title, sourceText }) {
  const safeTitle = sanitizeText(title, 160) || 'Study Session';
  const snippet = sanitizeText(sourceText, 240) || safeTitle;

  return {
    title: safeTitle,
    summary: `Key study overview for ${safeTitle}. Review the core definitions and test your recall with the generated flashcard and practice question below.`,
    keyConcepts: [safeTitle, 'Core Definitions', 'Exam Recall Check'],
    flashcards: [
      {
        front: `What is the main focus of "${safeTitle}"?`,
        back: snippet,
      },
      {
        front: `Which concept in "${safeTitle}" requires careful recall during exams?`,
        back: `Review how ${safeTitle} applies in practice and compare key terms from your notes.`,
      },
    ],
    quizQuestions: [
      {
        question: `Which study strategy best reinforces "${safeTitle}"?`,
        options: [
          'Active recall with flashcards and practice questions',
          'Passive re-reading without self-testing',
          'Skipping unfamiliar terms until exam morning',
          'Highlighting every sentence in full',
        ],
        correctAnswer: 'Active recall with flashcards and practice questions',
        explanation: 'Testing recall strengthens memory retrieval far more effectively than passive re-reading.',
      },
    ],
  };
}

async function callGeminiWithTimeout(userPrompt) {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: userPrompt,
      config: {
        systemInstruction: STUDY_PACK_SYSTEM_PROMPT,
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            keyConcepts: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            flashcards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  front: { type: Type.STRING },
                  back: { type: Type.STRING },
                },
                required: ['front', 'back'],
              },
            },
            quizQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  correctAnswer: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ['question', 'options', 'correctAnswer'],
              },
            },
          },
          required: ['summary', 'keyConcepts', 'flashcards', 'quizQuestions'],
        },
        abortSignal: controller.signal,
      },
    });

    return response.text || '';
  } finally {
    clearTimeout(timeoutId);
  }
}

async function generateStudyPack({ title, courseCode, sourceType, sourceText }) {
  if (!process.env.GEMINI_API_KEY) {
    return buildFallbackStudyPack({ title, sourceText });
  }

  const userPrompt = buildStudyPackUserPrompt({ title, courseCode, sourceType, sourceText });
  let lastError;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const rawOutput = await callGeminiWithTimeout(userPrompt);
      const parsed = extractJsonObject(rawOutput);
      return validateAndSanitizeStudyPack(parsed, title);
    } catch (err) {
      lastError = err;
      const status = err?.status || err?.statusCode;
      const isRetryable =
        err?.name === 'AbortError' ||
        status === 429 ||
        (typeof status === 'number' && status >= 500) ||
        err instanceof SyntaxError;

      if (!isRetryable || attempt === MAX_RETRIES) {
        break;
      }

      const backoffMs = 500 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }

  console.warn('Falling back to safe study pack after AI error:', lastError?.message);
  return buildFallbackStudyPack({ title, sourceText });
}

module.exports = {
  generateStudyPack,
  sanitizeText,
};