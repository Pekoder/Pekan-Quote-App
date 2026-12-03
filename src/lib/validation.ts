import { MAX_OPTIONS, MIN_OPTIONS, QUIZ_MAX_QUESTIONS, QUIZ_MIN_QUESTIONS } from "./config";

export interface OptionInput {
  label: string;
  isCorrect: boolean;
}

export interface QuestionInput {
  prompt: string;
  explanation: string;
  sourceReference: string;
  topic?: string;
  difficulty?: string;
  options: OptionInput[];
}

export interface QuizInput {
  title: string;
  description?: string;
  questions: QuestionInput[];
}

export interface ValidationIssue {
  /** Question number (1-based) the issue belongs to, or null for quiz-level issues. */
  question: number | null;
  message: string;
}

/**
 * Publication gate (FR-12). A quiz may only be approved or published when every
 * question has a prompt, a valid single answer key, an explanation and a source.
 */
export function validateQuizForPublish(quiz: QuizInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!quiz.title.trim()) issues.push({ question: null, message: "Quiz needs a title." });

  const n = quiz.questions.length;
  if (n < QUIZ_MIN_QUESTIONS || n > QUIZ_MAX_QUESTIONS) {
    issues.push({
      question: null,
      message: `Quiz must have between ${QUIZ_MIN_QUESTIONS} and ${QUIZ_MAX_QUESTIONS} questions (has ${n}).`,
    });
  }

  const seenPrompts = new Set<string>();
  quiz.questions.forEach((q, i) => {
    const num = i + 1;
    if (!q.prompt.trim()) issues.push({ question: num, message: "Missing question text." });
    if (!q.explanation.trim()) issues.push({ question: num, message: "Missing explanation." });
    if (!q.sourceReference.trim()) issues.push({ question: num, message: "Missing source/reference." });

    const labels = q.options.map((o) => o.label.trim());
    if (labels.length < MIN_OPTIONS || labels.length > MAX_OPTIONS) {
      issues.push({ question: num, message: `Needs ${MIN_OPTIONS}–${MAX_OPTIONS} answer options.` });
    }
    if (labels.some((l) => !l)) issues.push({ question: num, message: "An answer option is empty." });
    const lower = labels.map((l) => l.toLowerCase()).filter(Boolean);
    if (new Set(lower).size !== lower.length) issues.push({ question: num, message: "Answer options must be distinct." });

    const correct = q.options.filter((o) => o.isCorrect).length;
    if (correct !== 1) {
      issues.push({ question: num, message: correct === 0 ? "No correct answer marked." : "More than one correct answer marked." });
    }

    const norm = normalizePrompt(q.prompt);
    if (norm && seenPrompts.has(norm)) issues.push({ question: num, message: "Duplicate of another question in this quiz." });
    seenPrompts.add(norm);
  });

  return issues;
}

export function normalizePrompt(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/['\u2019]/g, "") // "what's" -> "whats"
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOPWORDS = new Set(
  "a an the of in on at to is are was were which what whats who whos whom whose where when how why does do did by for from with and or as its it this that these those be".split(" "),
);

function tokens(s: string): Set<string> {
  return new Set(normalizePrompt(s).split(" ").filter((t) => t.length > 1 && !STOPWORDS.has(t)));
}

/** Jaccard similarity of content words — cheap check for near-duplicate questions. */
export function promptSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 && tb.size === 0) return normalizePrompt(a) === normalizePrompt(b) ? 1 : 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export const SIMILARITY_THRESHOLD = 0.6;
