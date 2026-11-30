import { useState } from "react";
import { defaultSpeakingReadingRubric, speakingReadingCriteria, type SpeakingReadingCriterion } from "@quizstrike/shared";
import { useSiteTranslation } from "../../../ui/siteTranslation";
import { downloadSpeakCheckMeasurements } from "./diagnostics";

export default function ReadingCalibration({ accuracy, source }: { accuracy: number | null; source: "synthetic" | "developer" | "authorized_learner" }) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [scores, setScores] = useState<Partial<Record<SpeakingReadingCriterion, number | null>>>({});
  const [comment, setComment] = useState("");
  const [revealed, setRevealed] = useState(false);
  const pairs = defaultSpeakingReadingRubric.map(({ id }) => ({
    criterion: id, provisional: id === "reading_accuracy" ? accuracy : null, teacher: scores[id] ?? null
  }));
  const allSelected = pairs.every(({ criterion }) => Object.hasOwn(scores, criterion));
  return <details className="speaking-reading-disclosure">
    <summary>{ja ? "採点の比較" : "Rubric calibration"}</summary>
    <div className="speaking-reading-form">
      <p>{ja ? "録音を聞き、仮評価を見る前に各項目を評価してください。コメントはこのタブだけに表示されます。"
        : "Listen to the sample and enter independent scores before revealing the provisional result. Comments stay in this tab."}</p>
      <fieldset className="speaking-reading-selectors speaking-calibration-scores" disabled={revealed}>
        <legend>{ja ? "先生の評価" : "Independent teacher scores"}</legend>
        {defaultSpeakingReadingRubric.map(({ id }) => <label key={id}>{speakingReadingCriteria[id][language]}
          <select value={scores[id] === null ? "na" : scores[id] ?? ""} onChange={(event) => {
            const value = event.target.value;
            setScores((current) => ({ ...current, [id]: value === "na" ? null : Number(value) }));
          }}>
            <option value="" disabled>{ja ? "選択してください" : "Choose…"}</option>
            <option value="na">N/A</option>
            {[0, 1, 2, 3, 4].map((score) => <option key={score}>{score}</option>)}
          </select>
        </label>)}
      </fieldset>
      <label>{ja ? "コメント（このタブのみ）" : "Comment (tab only)"}<textarea rows={2} maxLength={1000} disabled={revealed} value={comment}
        onChange={(event) => setComment(event.target.value)} /></label>
      {!revealed ? <button type="button" className="speaking-outline-button" disabled={!allSelected} onClick={() => setRevealed(true)}>
        {ja ? "評価を記録して比較" : "Record scores and compare"}
      </button> : <>
        <dl className="speaking-reading-scores">{pairs.map(({ criterion, teacher, provisional }) => <div key={criterion}>
          <dt>{speakingReadingCriteria[criterion][language]}</dt>
          <dd>{ja ? "先生" : "Teacher"} {teacher ?? "N/A"} · {ja ? "仮評価" : "Provisional"} {provisional ?? "N/A"}</dd>
        </div>)}</dl>
        <button type="button" className="speaking-outline-button" onClick={() => downloadSpeakCheckMeasurements(
          `speakcheck-calibration-${source}.json`, pairs
        )}>{ja ? "匿名の評価比較を出力" : "Export de-identified score pairs"}</button>
      </>}
    </div>
  </details>;
}
