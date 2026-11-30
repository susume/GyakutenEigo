import assert from "node:assert/strict";
import test from "node:test";
import { SpeakingStructuredPlanSchema, type SpeakingActivity, type SpeakingTurn } from "@quizstrike/shared";
import { adaptiveProgress, assessStructuredConversation, structuredProgress } from "./speakingStructured.js";
import { createSpeakingProviders } from "./speakingProviders.js";

const plan = SpeakingStructuredPlanSchema.parse({ steps: [
  { question: "What do you like to read?", objective: "Say what you like to read.", concepts: ["like books"], followUp: "Can you give an example?" },
  { question: "What would you like to ask me?", objective: "Ask a question.", kind: "question" }
] });
const turn = (id: string, text: string, transcriptionUncertain = false): SpeakingTurn => ({ id, text, transcriptionUncertain, participantId: "student", speaker: "student", createdAt: "2026-11-26T00:00:00Z" });

test("structured replies accept alternate wording, clarify, branch and finish by replaying turns", () => {
  const turns = [turn("uncertain", "Books?", true)];
  assert.match(structuredProgress(plan, turns).reply, /Let me ask again/);
  turns.push(turn("preference", "I really enjoy books about animals."));
  assert.equal(structuredProgress(plan, turns).reply, "Can you give an example?");
  turns.push(turn("detail", "A story about a dog."));
  assert.equal(structuredProgress(plan, turns).reply, "What would you like to ask me?");
  turns.push(turn("question", "Do you like picture books?"));
  const result = structuredProgress(plan, turns);
  assert.equal(result.complete, true);
  assert.deepEqual([...result.evidence.values()], [["preference"], ["question"]]);
});

test("provisional scores cite transcript evidence and leave unsupported criteria for review", () => {
  const activity = {
    nativeLanguage: "ja",
    rubric: ["task_achievement", "interaction", "fluency", "intonation", "language_control"].map((id) => ({ id, name: id, description: id, enabled: true }))
  } as SpeakingActivity;
  const evaluate = (text: string) => assessStructuredConversation(plan, activity, [turn("preference", text)], "student", "2026-11-26T00:00:00Z");
  const alternate = evaluate("I like reading comics.");
  assert.equal(alternate.assessmentStatus, "insufficient_evidence");
  assert.equal(alternate.goalCompletion?.requirements[0]?.status, "uncertain");
  assert.ok(Object.values(alternate.scores).every((score) => score === null));
  const matched = evaluate("I enjoy books.");
  assert.equal(matched.scores.task_achievement, null);
  assert.equal(matched.goalCompletion?.requirements[0]?.status, "completed");
  const complete = assessStructuredConversation(plan, activity, [turn("preference", "I enjoy books."), turn("detail", "Animal stories."), turn("question", "What do you like?")], "student", "2026-11-26T00:00:00Z");
  assert.equal(complete.scores.task_achievement, 4);
  assert.equal(matched.scores.fluency, null);
  assert.equal(matched.scores.intonation, null);
});

test("a provider-independent production process needs no provider credentials", () => {
  const providers = createSpeakingProviders({
    NODE_ENV: "production", SPEAKING_PROVIDER_INDEPENDENT_ONLY: "true",
    SPEAKING_AI_PROVIDER: "gemini", SPEAKING_TRANSCRIPTION_PROVIDER: "gemini"
  });
  assert.ok(Object.values(providers).every((provider) => provider.providerName === "mock"));
});
test("adaptive plans branch on alternate, negative, uncertain and corrected responses", () => {
  const step = {
    question: "Where did you go last Sunday?", objective: "Say where you went",
    kind: "answer" as const, concepts: ["Kyoto"], alternateConcepts: ["home"],
    followUp: "What did you do there?", alternateFollowUp: "What did you do at home?", clarification: "Where were you on Sunday?"
  };
  const plan = { version: 2 as const, maxResponses: 4, steps: [step] };
  const answers = (...values: string[]) => values.map((text, index) => ({
    id: `t${index}`, participantId: "synthetic", speaker: "student" as const, createdAt: "", text
  }));
  assert.equal(structuredProgress(plan, answers("I went to Kyoto.")).reply, step.followUp);
  assert.equal(structuredProgress(plan, answers("I stayed home.")).reply, step.alternateFollowUp);
  const repaired = structuredProgress(plan, answers("I went to Kyoto.", "Actually, I stayed home."));
  assert.equal(repaired.reply, step.alternateFollowUp);
  assert.deepEqual(repaired.evidence.get(0), ["t1"]);
  assert.equal(structuredProgress(plan, answers("My cousin went to Kyoto.")).evidence.size, 0);
  assert.equal(structuredProgress(plan, answers("I don't understand.")).reply, step.clarification);
  assert.equal(structuredProgress(plan, answers("dinosaurs", "still dinosaurs")).complete, true);
  const unsure = structuredProgress(plan, [{ ...answers("I went to Kyoto.")[0], transcriptionUncertain: true }]);
  assert.deepEqual(unsure.uncertainTurnIds, ["t0"]);
  const negative = { version: 2 as const, steps: [{
    ...step, question: "Do you like sports?", concepts: ["soccer"], acceptsNegative: true,
    negativeFollowUp: "What do you like doing instead?"
  }] };
  assert.equal(structuredProgress(negative, answers("No, I don’t.")).reply, "What do you like doing instead?");
  assert.equal(structuredProgress(negative, answers("No, I don’t.")).evidence.size, 1);
  const breakfast = { version: 2 as const, steps: [{ ...step, question: "What did you eat for breakfast?", concepts: ["eat breakfast"] }] };
  assert.equal(structuredProgress(breakfast, answers("I didn't eat breakfast.")).evidence.size, 0);
});

test("adaptive preview uses conservative evidence across a synthetic conversation matrix", () => {
  const plan = SpeakingStructuredPlanSchema.parse({ version: 2, steps: [
    { question: "Do you like soccer?", objective: "Say whether you like soccer", concepts: ["like soccer"],
      acceptsNegative: true, followUp: "How often do you play?", negativeFollowUp: "What do you like instead?" },
    { question: "Where did you go?", objective: "Say where you went", concepts: ["went shopping"], alternateConcepts: ["stayed home"],
      alternateFollowUp: "What did you do at home?" }
  ] });
  for (const [response, branch, evidence] of [
    ["I love football.", "primary", true], ["I like soccer yes.", "primary", true],
    ["No, I don't.", "negative", true], ["Not really.", "negative", true],
    ["I like baseball, not soccer.", "negative", true], ["I used to like soccer.", "clarify", false],
    ["Yes and no.", "clarify", false], ["I do not dislike it, but I do not like it.", "clarify", false],
    ["My friend likes soccer.", "clarify", false], ["Could you repeat that?", "clarify", false],
    ["What time is it?", "clarify", false]
  ] as const) {
    const result = adaptiveProgress(plan, [turn("sample", response)]);
    assert.equal(result.decision, branch, response);
    assert.equal(result.evidence.has(0), evidence, response);
  }
  const withdrawn = adaptiveProgress(plan, [turn("sample", "I love soccer."), turn("corrected", "Actually, I used to like soccer.")]);
  assert.equal(withdrawn.evidence.has(0), false);
  assert.equal(withdrawn.decision, "clarify");
  const home = adaptiveProgress(plan, [
    turn("sample", "I like soccer"), turn("detail", "Every day"), turn("home", "Nothing. I stayed home with my sister.")
  ]);
  assert.deepEqual(home.evidence.get(1), ["home"]);
  assert.equal(home.decision, "alternate");
});
