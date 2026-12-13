import { useSiteTranslation } from "../../../ui/siteTranslation";
import { useEffect, useState } from "react";
import type { Choice, GameSession, PlayerSession, PublicQuestion } from "@quizstrike/shared";
import { RESPAWN_CORRECT_ANSWERS_REQUIRED, ZOMBIE_HUMAN_CORRECT_ENERGY, resolveHunterQuizReward } from "@quizstrike/shared";
import { CheckCircle2, Volume2, XCircle } from "lucide-react";
import { getApiUrl } from "../../../api/client";

const choices: Choice[] = ["A", "B", "C", "D"];

export interface QuizAnswerFeedback {
  selectedChoice: Choice;
  correctChoice: Choice;
  isCorrect: boolean;
  rewardLabel?: string;
  explanation?: string;
  supportingText?: string;
}

export default function QuizPanel({
  question,
  player,
  session,
  playerToken,
  onAnswer,
  answeringChoice,
  answerFeedback
}: {
  question: PublicQuestion | null;
  player: PlayerSession;
  session: GameSession;
  playerToken: string;
  onAnswer: (choice: Choice) => void;
  answeringChoice: Choice | null;
  answerFeedback: QuizAnswerFeedback | null;
}) {
  const { t } = useSiteTranslation();
  if (!question) return <div className="panel"><p>{t("Your next question will appear here.")}</p></div>;
  const strike = session.settings.gameMode === "classic" && player.isAlive;
  const isAthletics = session.settings.gameMode === "athletics";
  const isAthleticsRecovery = isAthletics && player.athletics?.recoveryActive === true;
  const isHunter = isAthletics && player.athletics?.role === "hunter";
  const hunterAmmo = player.athletics?.hunterAmmo ?? 0;
  const hunterReward = resolveHunterQuizReward({ isCorrect: true, currentAmmo: hunterAmmo, currentStreak: player.athletics?.hunterQuizStreak ?? 0 });
  const reward = isAthletics
    ? isAthleticsRecovery
      ? `${t("Recovery Questions")} ${player.athletics?.recoveryCorrectAnswers ?? 0} / ${player.athletics?.recoveryRequiredAnswers ?? 3}`
      : isHunter ? t("+{value0} foam ammo", { value0: hunterReward.ammo - hunterAmmo }) : t("+220 movement energy")
    : session.settings.gameMode === "zombie" && player.role !== "zombie"
    ? `+${ZOMBIE_HUMAN_CORRECT_ENERGY} movement energy`
    : player.isAlive || session.settings.deadPlayersEarnMoney
    ? `$${session.settings.correctAnswerReward}`
    : session.settings.deadPlayersCanPractice
      ? `Respawn ${player.respawnCorrectAnswers ?? 0}/${RESPAWN_CORRECT_ANSWERS_REQUIRED}`
      : "Practice is off";
  const labels = {
    A: question.choiceA,
    B: question.choiceB,
    C: question.choiceC,
    D: question.choiceD
  };
  return (
    <div className="panel quiz-panel">
      <div className="panel-title">
        <div>
           <span className="menu-eyebrow">{isAthleticsRecovery ? t("Fall recovery") : t("Live question")}</span>
           <h2>{isAthleticsRecovery ? t("Recovery question") : isHunter ? t("Refill foam ammo") : isAthletics ? t("Refuel movement") : t("Answer to earn")}</h2>
        </div>
        <span className="question-reward">{strike ? `${reward} · +1 team point` : reward}</span>
      </div>
      {isAthleticsRecovery && (
        <div className="athletics-recovery-progress">
          <p>{t("Answer 3 questions to get back on the course.")}</p>
          <div className="respawn-meter" role="progressbar" aria-label={t("Recovery question progress")} aria-valuemin={0} aria-valuemax={player.athletics?.recoveryRequiredAnswers ?? 3} aria-valuenow={player.athletics?.recoveryCorrectAnswers ?? 0}>
            <span style={{ width: `${Math.min(100, ((player.athletics?.recoveryCorrectAnswers ?? 0) / Math.max(1, player.athletics?.recoveryRequiredAnswers ?? 3)) * 100)}%` }} />
          </div>
        </div>
      )}
      <div className="question-prompt-card">
        <p className="question-text">{question.prompt}</p>
      </div>
      {question.audioUrl && <QuestionAudio question={question} playerToken={playerToken} />}
      <div className="answer-grid">
        {choices.map((choice, index) => (
          <button
            key={choice}
            type="button"
            className={answerFeedback?.selectedChoice === choice ? "selected" : ""}
            onClick={() => onAnswer(choice)}
            disabled={Boolean(answeringChoice || answerFeedback)}
            aria-label={t("Answer {value0}: {value1}", { value0: choice, value1: labels[choice] })}
            aria-pressed={answerFeedback?.selectedChoice === choice}
          >
            <strong>{index + 1}</strong>
            <span>{answeringChoice === choice ? t("Checking...") : labels[choice]}</span>
          </button>
        ))}
      </div>
      <section className={`question-feedback-area${answerFeedback ? " has-result" : ""}`} aria-live="polite" aria-atomic="true">
        {!answerFeedback ? (
          <span className="question-feedback-prompt">{t("Choose an answer")}</span>
        ) : (
          <div className={`question-feedback-result ${answerFeedback.isCorrect ? "is-correct" : "is-incorrect"}`}>
            <div className="question-feedback-heading">
              {answerFeedback.isCorrect ? <CheckCircle2 size={27} aria-hidden="true" /> : <XCircle size={27} aria-hidden="true" />}
              <strong>{answerFeedback.isCorrect ? t("✓ CORRECT!") : t("✕ INCORRECT")}</strong>
            </div>
            <div className="question-feedback-answers">
              <div>
                <span>{t("Your answer")}</span>
                <strong>{labels[answerFeedback.selectedChoice]}</strong>
              </div>
              {!answerFeedback.isCorrect && (
                <div>
                  <span>{t("Correct answer")}</span>
                  <strong>{labels[answerFeedback.correctChoice]}</strong>
                </div>
              )}
            </div>
            {answerFeedback.rewardLabel && <p className="question-feedback-reward">{answerFeedback.rewardLabel}</p>}
            {answerFeedback.explanation && <p className="question-feedback-explanation">{answerFeedback.explanation}</p>}
            {answerFeedback.supportingText && <p className="question-feedback-note">{answerFeedback.supportingText}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

export function QuestionAudio({question, playerToken}: {question: PublicQuestion; playerToken: string}) {
  const { t } = useSiteTranslation();
  const [audioError, setAudioError] = useState(false);
  const [audioSource, setAudioSource] = useState<string | undefined>();
  useEffect(() => setAudioError(false), [question?.id, question?.audioUrl]);

  useEffect(() => {
    const source = question?.audioUrl;
    if (!source) {
      setAudioSource(undefined);
      return;
    }
    if (!source.startsWith("/api/")) {
      setAudioSource(source);
      return;
    }
    const controller = new AbortController();
    let active = true;
    let objectUrl: string | undefined;
    setAudioSource(undefined);
    void fetch(`${getApiUrl()}${source}`, {
      headers: { "X-Player-Token": playerToken },
      signal: controller.signal
    }).then(async (response) => {
      if (!response.ok) throw new Error("Question audio could not be loaded.");
      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setAudioSource(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch((error: unknown) => {
      if (active && !(error instanceof DOMException && error.name === "AbortError")) setAudioError(true);
    });
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [playerToken, question?.audioUrl, question?.id]);

  return (
        <div className="question-audio">
          <Volume2 size={18} aria-hidden="true" />
          <span>{t("Listen to the question")}</span>
          {audioSource && <audio controls preload="metadata" src={audioSource} aria-label={t("Question audio")} onError={() => setAudioError(true)} />}
          {audioError && <small role="status">{t("The audio couldn’t load. You can still answer below.")}</small>}
        </div>
  );
}
