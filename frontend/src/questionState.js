/**
 * Keep clarification questions scoped to the project currently being edited.
 *
 * Re-running analysis for the same project should retain custom questions, but
 * starting a new project must never inherit questions from the previous one.
 */
export function questionsForAnalysisStart(currentQuestions = [], { sameProject = false } = {}) {
  if (!sameProject) return [];
  return currentQuestions.filter((question) => question?.source !== "analysis");
}

