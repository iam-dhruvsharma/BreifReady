import assert from "node:assert/strict";
import test from "node:test";
import { questionsForAnalysisStart } from "../src/questionState.js";

const customQuestion = { id: "custom-a", source: "custom", text: "Which reminder method should we use?" };
const generatedQuestion = { id: "analysis-a", source: "analysis", text: "What is the launch date?" };

test("a new project starts with no questions from another project", () => {
  assert.deepEqual(questionsForAnalysisStart([customQuestion, generatedQuestion]), []);
});

test("re-running analysis for the same project preserves custom questions only", () => {
  assert.deepEqual(
    questionsForAnalysisStart([customQuestion, generatedQuestion], { sameProject: true }),
    [customQuestion],
  );
});

