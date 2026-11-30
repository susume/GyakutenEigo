import { useEffect, useId, useRef, useState } from "react";
import { alignSpeakingReading, SPEAKING_READING_MAX_TEXT, speakingReadingCriteria, type SpeakingParticipantResult, type SpeakingReadingReview, type SpeakingReadingReviewInput } from "@quizstrike/shared";
import { speakingApi } from "../../api/client";
import { useSiteTranslation } from "../../ui/siteTranslation";
import { browserTtsProvider } from "./speakingProviders";
import { readBrowserSpeechVoices } from "./speakingVoices";

function useLocalReadingVoice() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const update = () => setAvailable(readBrowserSpeechVoices().some((voice) => voice.localService && /^en(?:-|$)/iu.test(voice.lang)));
    update();
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", update);
      browserTtsProvider.cancel();
    };
  }, []);
  return available;
}

export function ReadingModelAudio({ text, label }: { text: string; label: string }) {
  const available = useLocalReadingVoice();
  const { language } = useSiteTranslation();
  const [sentenceIndex, setSentenceIndex] = useState(0);
  if (!available) return null;
  const ja = language === "ja";
  const sentences = (text.match(/[^.!?\n]+[.!?]*/gu) ?? []).map((line) => line.trim()).filter(Boolean);
  return <div className="speaking-reading-playback">
    <button className="speaking-outline-button" type="button" onClick={() => void browserTtsProvider.speak(text, { localOnly: true })}>{label}</button>
    {sentences.length > 1 && <details className="speaking-reading-disclosure">
      <summary>{ja ? "1文ずつ聞く" : "Listen one sentence at a time"}</summary>
      <div className="speaking-reading-form">
      <label>{ja ? "聞く文を選ぶ" : "Choose a sentence"}
        <select aria-label={ja ? "聞く文を選ぶ" : "Choose a sentence"} value={sentenceIndex} onChange={(event) => setSentenceIndex(Number(event.target.value))}>
          {sentences.map((sentence, index) => <option key={index} lang="en" value={index}>{sentence}</option>)}
        </select>
      </label>
      <button className="speaking-outline-button" type="button" onClick={() => void browserTtsProvider.speak(sentences[sentenceIndex] ?? sentences[0]!, { localOnly: true })}>
        {ja ? "この文を聞く" : "Listen to this sentence"}
      </button>
      </div>
    </details>}
  </div>;
}

export function SpeakingReadingResults({ result, teacher = false, onNext, onRefresh, refreshing = false, refreshError }: {
  result: SpeakingParticipantResult;
  teacher?: boolean;
  onNext?: () => Promise<void>;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshError?: string;
}) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const localVoice = useLocalReadingVoice();
  const assignment = result.session.readingAssignment;
  const evaluation = result.evaluation;
  const reading = evaluation?.assessmentEvidence?.reading;
  const [review, setReview] = useState(result.readingReview);
  const [history, setHistory] = useState<SpeakingReadingReview[]>([]);
  const [scores, setScores] = useState<SpeakingReadingReviewInput["scores"]>(() =>
    Object.fromEntries((assignment?.rubric ?? []).filter(({ weight }) => weight > 0).map(({ id }) => [
      id, result.readingReview?.scores[id] ?? null
    ])));
  const [comment, setComment] = useState(result.readingReview?.comment ?? "");
  const [verifiedTranscript, setVerifiedTranscript] = useState(result.readingReview?.verifiedTranscript ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const reviewFocus = useRef<HTMLHeadingElement>(null);
  const reviewId = useId();
  useEffect(() => {
    if (!teacher) return;
    const controller = new AbortController();
    void speakingApi.readingReviews(result.participant.id, controller.signal).then((response) => {
      if (!controller.signal.aborted) {
        setHistory((items) => [...new Map([...response.reviews, ...items].map((item) => [item.revision, item])).values()]
          .sort((left, right) => left.revision - right.revision));
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [teacher, result.participant.id]);
  const currentReview = teacher ? review : result.readingReview;
  if (!assignment || !evaluation || !reading) return null;
  const { passage, rubric } = assignment;
  const Heading = teacher ? "h2" : "h1";
  const { alignment } = reading;
  const confirmed = currentReview?.status === "confirmed";
  const needsTeacher = evaluation.assessmentStatus === "insufficient_evidence";
  const differences = alignment.words.filter((word) => word.kind !== "match");
  const criteria = rubric.filter(({ weight }) => weight > 0);
  const studentTurn = result.turns.find((turn) => turn.speaker === "student");
  const verified = (confirmed ? currentReview.verifiedTranscript : verifiedTranscript)?.trim() ?? "";
  const validVerified = !verified || /[a-z]/iu.test(verified);
  const verifiedAlignment = teacher && verified && validVerified ? alignSpeakingReading(passage.text, verified) : undefined;
  const matchesPerMinute = studentTurn && !studentTurn.transcriptionUncertain && reading.durationMs && reading.durationMs >= 15_000
    ? Math.round(alignment.matches * 60_000 / reading.durationMs) : undefined;
  const possible = { match: ja ? "一致" : "Match", substitution: ja ? "別の単語の可能性" : "Possible substitution", omission: ja ? "読み飛ばしの可能性" : "Possible omission", insertion: ja ? "追加の可能性" : "Possible extra word" };
  const save = async (status: "confirmed" | "reopened", next = false) => {
    setBusy(true);
    setError("");
    setSavedNotice("");
    try {
      const response = await speakingApi.saveReadingReview(result.participant.id, {
        expectedRevision: currentReview?.revision ?? 0, status,
        scores: status === "reopened" ? currentReview?.scores ?? scores : scores,
        comment: status === "reopened" ? currentReview?.comment ?? comment : comment,
        ...(verified ? { verifiedTranscript: verified } : {})
      });
      setReview(response.review);
      setHistory((items) => [...items, response.review]);
      reviewFocus.current?.focus();
      setSavedNotice(status === "confirmed" ? (ja ? "評価を保存しました。" : "Assessment saved.") : (ja ? "評価を再開しました。" : "Review reopened."));
      if (next) {
        try { await onNext?.(); }
        catch { setError(ja ? "評価は保存されました。結果一覧から次の生徒を開いてください。" : "Assessment saved. Open the next student from class results."); }
      }
    } catch (failure) {
      setError(failure instanceof Error && !ja ? failure.message : ja ? "評価を保存できませんでした。画面を更新して再試行してください。" : "The review could not be saved.");
    } finally { setBusy(false); }
  };
  const evidence = <section className="speaking-reading-panel speaking-reading-evidence">
    <header><h3>{passage.title ?? (ja ? "英文" : "Passage")}</h3></header>
    <p className="speaking-reading-passage" lang="en">{passage.text}</p>
    <ReadingModelAudio text={passage.text} label={ja ? "英文を聞く" : "Listen to passage"} />
    <details className="speaking-reading-disclosure">
      <summary>{ja ? "文字起こしと単語の比較" : "Transcript and word comparison"}{differences.length ? ` · ${differences.length}` : ""}</summary>
      <div className="speaking-reading-form">
      <p className="speaking-reading-meta">{ja ? "文字起こしと英文を比較した結果です。発音の間違いを示すものではありません。" : "These are differences in the device transcript. A teacher can check what was spoken."}</p>
      <p lang="en">{studentTurn?.text}</p>
      {differences.length > 0 && <p className="speaking-reading-alignment" aria-label={ja ? "比較用の単語" : "Normalized alignment"}>
        {alignment.words.map((word, index) => <span key={index} className={`speaking-reading-word speaking-reading-word-${word.kind}`}>
          {word.kind !== "match" && <span className="sr-only">{possible[word.kind]} </span>}
          <span lang="en">{word.reference ?? word.recognized}</span>{" "}
        </span>)}
      </p>}
      {differences.length > 0 && <ul className="speaking-reading-differences">
        {differences.map((word, index) => <li key={index}>
          <div><span>{possible[word.kind]} </span><strong lang="en">{word.reference ?? word.recognized}{word.reference && word.recognized ? ` → ${word.recognized}` : ""}</strong>
          {word.possibleRepetition && <span> · {ja ? "繰り返しの可能性" : "Possible repetition"}</span>}
          </div>{localVoice && <button type="button" className="speaking-text-button" aria-label={`${ja ? "単語を聞く" : "Listen to"} ${word.reference ?? word.recognized}`} onClick={() =>
            void browserTtsProvider.speak(word.reference ?? word.recognized ?? "", { localOnly: true })
          }>{ja ? "単語を聞く" : "Listen to word"}</button>}
        </li>)}
      </ul>}
      </div>
    </details>
    {teacher && <details className="speaking-reading-disclosure"><summary>{ja ? "採点の根拠" : "Provisional scoring evidence"}</summary>
      <div className="speaking-reading-form">{criteria.map(({ id }) => <p key={id}><strong>{speakingReadingCriteria[id][language]}</strong><br />{evaluation.evidence[id]}</p>)}</div>
    </details>}
  </section>;
  const studentScores = <section className="speaking-reading-panel">
    <h3>{confirmed ? (ja ? "評価の内訳" : "Scores") : (ja ? "仮評価" : "Provisional scores")}</h3>
    <dl className="speaking-reading-scores">{criteria.map(({ id, weight }) => <div key={id}>
      <dt>{speakingReadingCriteria[id][language]} ({weight}%)</dt>
      {confirmed && <dd><strong>{currentReview.scores[id] ?? "N/A"}{typeof currentReview.scores[id] === "number" ? "/4" : ""}</strong> · {ja ? "先生の評価" : "Teacher score"}</dd>}
      <dd><strong>{evaluation.scores[id] ?? "N/A"}{typeof evaluation.scores[id] === "number" ? "/4" : ""}</strong> · {ja ? "仮評価" : "Provisional"}</dd>
    </div>)}</dl>
  </section>;
  const moderation = <section className="speaking-reading-panel speaking-reading-moderation">
    <h3 id={reviewId} ref={reviewFocus} tabIndex={-1}>{ja ? "先生の評価" : "Teacher assessment"}</h3>
    <fieldset className="speaking-reading-form" disabled={busy} aria-label={ja ? "先生の評価" : "Teacher assessment"}>
      <p className="speaking-reading-meta">{ja ? "録音は回収していません。音読を聞いた場合は評価を入力し、確認できない項目は N/A を選んでください。" : "Recording not collected. Use teacher observation for acoustic criteria and select N/A when you could not assess a criterion."}</p>
      <details className="speaking-reading-disclosure">
        <summary>{ja ? "聞き取った英文を確認" : "Verify spoken words"}</summary>
        <div className="speaking-reading-form">
          <p className="speaking-reading-meta">{ja ? "実際に聞いた言葉を入力します。元の文字起こしと仮評価は履歴に残ります。" : "Enter the words you heard. The original transcript and provisional scores stay in the record."}</p>
          {confirmed ? (verified && <p lang="en">{verified}</p>) : <label>{ja ? "確認した英文（任意）" : "Verified spoken words (optional)"}
            <textarea lang="en" rows={3} maxLength={SPEAKING_READING_MAX_TEXT} value={verifiedTranscript} aria-invalid={!validVerified}
              onChange={(event) => setVerifiedTranscript(event.target.value)} />
          </label>}
          {!validVerified && <p role="status">{ja ? "英語の単語を入力するか、空欄にしてください。" : "Enter English words or leave this field blank."}</p>}
          {verifiedAlignment && <p role="status">{ja ? "確認した英文との一致" : "Verified words matching the passage"} {verifiedAlignment.matches}/{verifiedAlignment.referenceWords} · {ja ? "単語誤り率" : "Word error rate"} {Math.round((verifiedAlignment.wordErrorRate ?? 0) * 100)}%</p>}
        </div>
      </details>
      <div className="speaking-reading-scores">
      {criteria.map(({ id }) => <div key={id}>
        {confirmed ? <p className="speaking-reading-score-label">{speakingReadingCriteria[id][language]} <strong>{currentReview.scores[id] ?? "N/A"}</strong></p> : <label><span>{speakingReadingCriteria[id][language]}</span>
        <select aria-label={speakingReadingCriteria[id][language]} value={scores[id] ?? ""} onChange={(event) => setScores({ ...scores, [id]: event.target.value === "" ? null : Number(event.target.value) })}>
          <option value="">N/A</option>{[4, 3, 2, 1, 0].map((score) => <option key={score}>{score}</option>)}
        </select>
        </label>}
        <p className="speaking-reading-meta">{ja ? "仮評価" : "Provisional"} {evaluation.scores[id] ?? "N/A"}{typeof evaluation.scores[id] === "number" ? "/4" : ""}</p>
      </div>)}
      </div>
      {!confirmed && <label>{ja ? "コメント" : "Comment"}<textarea rows={2} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>}
      <div className="speaking-reading-actions">
        {confirmed
          ? <button type="button" className="speaking-outline-button" onClick={() => void save("reopened")}>{ja ? "評価を修正する" : "Reopen review"}</button>
          : <><button type="button" className="speaking-primary-button" disabled={!validVerified} onClick={() => void save("confirmed")}>{ja ? "評価を確定" : "Confirm assessment"}</button>
            {onNext && <button type="button" className="speaking-outline-button" disabled={!validVerified} onClick={() => void save("confirmed", true)}>{ja ? "確定して次の生徒へ" : "Confirm and open next student"}</button>}</>}
      </div>
      {savedNotice && <p role="status" className="speaking-reading-notice">{savedNotice}</p>}
      {history.length > 0 && <details className="speaking-reading-disclosure"><summary>{ja ? "評価履歴" : "Review history"}</summary><ol>{history.map((item) => <li key={item.revision}>{item.revision} · {item.status === "confirmed" ? (ja ? "確定" : "Confirmed") : (ja ? "再確認" : "Reopened")} · {new Date(item.createdAt).toLocaleString()} {item.comment}
        {item.verifiedTranscript && <p lang="en">{item.verifiedTranscript}</p>}
      </li>)}</ol></details>}
      {error && <p role="alert" className="speaking-error">{error}</p>}
    </fieldset>
  </section>;
  return <section className="speaking-reading-flow">
    <header className="speaking-reading-header">
      <div>
        <Heading>{ja ? "音読チェック" : "Read Aloud"}</Heading>
        <p className="speaking-reading-meta">{passage.textbook} · {ja ? `${passage.grade}年` : `Grade ${passage.grade}`} · Unit {passage.unit} · Part {passage.part} · v{passage.version}{reading.durationMs ? ` · ${(reading.durationMs / 1000).toFixed(1)} s` : ""}</p>
      </div>
      {teacher && <a href={`#${reviewId}`} className="speaking-text-button speaking-reading-panel-jump">{ja ? "評価欄へ" : "Go to assessment"}</a>}
      {!teacher && onRefresh && <button className="speaking-outline-button" type="button" onClick={onRefresh} disabled={refreshing}>{refreshing ? (ja ? "更新中…" : "Checking…") : (ja ? "確認状況を更新" : "Refresh review status")}</button>}
    </header>
    <section className="speaking-reading-panel speaking-reading-result-summary">
      <div aria-live="polite"><h3>{confirmed ? (ja ? "評価が確定しました" : "Teacher assessment confirmed") : (ja ? "先生の確認待ち" : "Waiting for teacher review")}</h3></div>
      {confirmed && currentReview.comment && <p className="speaking-reading-comment">{currentReview.comment}</p>}
      {refreshError && <p role="alert" className="speaking-error">{refreshError}</p>}
      {!teacher && <p>{needsTeacher ? evaluation.notScoredReason ?? evaluation.overallMessage : differences.length
        ? (ja ? "下の比較を開き、端末に保存した録音を聞いて違いを確認しましょう。" : "Open the comparison below and play your saved recording on this device to check the differences.")
        : evaluation.improvements[0] ?? evaluation.overallMessage}</p>}
      <dl className="speaking-reading-metrics">
        <div><dt>{ja ? "一致した単語" : "Matched words"}</dt><dd>{alignment.matches}/{alignment.referenceWords}</dd></div>
        <div><dt>{ja ? "比較できた範囲" : "Passage coverage"}</dt><dd>{Math.round((alignment.coverage ?? 0) * 100)}%</dd></div>
        {teacher && <div><dt>{ja ? "単語誤り率" : "Word error rate"}</dt><dd>{Math.round((alignment.wordErrorRate ?? 0) * 100)}%</dd></div>}
        {teacher && matchesPerMinute !== undefined && <div><dt>{ja ? "一致した語数 / 分" : "Matched words/min"}</dt><dd>{matchesPerMinute}</dd></div>}
      </dl>
      {teacher && alignment.possibleIncomplete && <p className="speaking-reading-meta">{ja ? "英文の末尾に一致しない語があります。" : "The transcript may end before the passage does."}</p>}
    </section>
    <div className="speaking-reading-columns has-recording">{teacher ? <>{evidence}{moderation}</> : <>{studentScores}{evidence}</>}</div>
  </section>;
}
