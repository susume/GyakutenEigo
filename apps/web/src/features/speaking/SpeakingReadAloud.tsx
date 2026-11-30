import { useEffect, useId, useRef, useState } from "react";
import { alignSpeakingReading, SpeakingReadingTranscriptSchema, type SpeakingPassage, type SpeakingSession } from "@quizstrike/shared";
import sampleCatalog from "../../../../../docs/examples/speakcheck-read-aloud.original.json";
import { speakingApi } from "../../api/client";
import { useSiteTranslation } from "../../ui/siteTranslation";
import ReadingPassagePicker, { emptyReadingSelection } from "./ReadingPassagePicker";
import { ReadingModelAudio } from "./SpeakingReadingResults";
import { LocalSpeechError, MAX_READING_FILE_BYTES } from "./localSpeech/audio";
import { BrowserSpeechRecognizer } from "./localSpeech/browserSpeech";
import type { LocalTranscript } from "./localSpeech/protocol";

export const originalReadingPassages: SpeakingPassage[] = sampleCatalog.passages.map((item, index) => ({ ...item, id: `original-${index + 1}`, version: 1 }));
type Classroom = { session: SpeakingSession; token: string; submitted: boolean; onFinish: () => void };

export default function SpeakingReadAloud({ classroom, onJoin }: { classroom?: Classroom; onJoin: () => void }) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [selection, setSelection] = useState(emptyReadingSelection);
  const [confirmed, setConfirmed] = useState(false);
  const assignment = classroom?.session.readingAssignment;
  const passage = classroom ? assignment?.passage : originalReadingPassages.find((item) => item.id === selection.passageId);
  const recordingId = useId();
  const recordingAvailable = Boolean(passage && (classroom || confirmed));
  return <main className="speaking-reading-page speaking-reading-flow">
    <header className="speaking-reading-header">
      <div>
        <h1>{ja ? "音読チェック" : "Read Aloud"}</h1>
        <p>{classroom
          ? (ja ? "先生が確認する課題です。英文を読んだ録音を1回提出できます。" : "Teacher-assigned assessment. Read the passage and submit one attempt for teacher review.")
          : (ja ? "練習する英文を選びましょう。何度でも練習できます。成績には反映されません。" : "Choose a passage and practise as often as you like. Practice does not count toward a grade.")}</p>
      </div>
      {!classroom && <button type="button" className="speaking-text-button" onClick={onJoin}>{ja ? "コードで課題に参加" : "Join an assignment"}</button>}
      {classroom && recordingAvailable && <a href={`#${recordingId}`} className="speaking-text-button speaking-reading-panel-jump">{ja ? "録音ファイルへ" : "Go to recording"}</a>}
    </header>
    {!classroom && <section className="speaking-reading-panel">
      <ReadingPassagePicker passages={originalReadingPassages} selection={selection} setSelection={(next) => { setSelection(next); setConfirmed(false); }} />
    </section>}
    {passage && <div className={`speaking-reading-columns${recordingAvailable ? " has-recording" : ""}`}>
      <section className="speaking-reading-panel">
        <header>
          <h2>{passage.title ?? (ja ? "英文" : "Passage")}</h2>
          <p className="speaking-reading-meta">{passage.textbook} · {ja ? `${passage.grade}年` : `Grade ${passage.grade}`} · Unit {passage.unit} · Part {passage.part}</p>
        </header>
        <p lang="en" className="speaking-reading-passage">{passage.text}</p>
        <ReadingModelAudio key={passage.id} text={passage.text} label={ja ? "英文を聞く" : "Listen to passage"} />
        {!recordingAvailable && <div className="speaking-reading-actions"><button type="button" className="speaking-primary-button" onClick={() => setConfirmed(true)}>{ja ? "この英文で練習する" : "Practice this passage"}</button></div>}
      </section>
      {recordingAvailable && <ReadingSubmission key={passage.id} id={recordingId} passage={passage} classroom={classroom} />}
    </div>}
    {classroom && !assignment && <p role="alert">{ja ? "課題の英文を開けません。先生に確認してください。" : "The assigned passage could not be opened. Ask your teacher."}</p>}
  </main>;
}

function ReadingSubmission({ id, passage, classroom }: { id: string; passage: SpeakingPassage; classroom?: Classroom }) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [engine] = useState(() => new BrowserSpeechRecognizer());
  const request = useRef<AbortController | undefined>(undefined);
  const requestId = useRef("");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [transcript, setTranscript] = useState<LocalTranscript>();
  const [submitted, setSubmitted] = useState(classroom?.submitted ?? false);
  const [sessionStatus, setSessionStatus] = useState(classroom?.session.status);
  const [stage, setStage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pendingRequest = requestId.current.length > 0 && !submitted;
  const sessionId = classroom?.session.id;
  const token = classroom?.token;
  useEffect(() => () => { request.current?.abort(); engine.dispose(); }, [engine]);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!sessionId || !token) return;
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      try {
        const result = await speakingApi.status(sessionId, token, controller.signal) as { session: SpeakingSession };
        if (!controller.signal.aborted) setSessionStatus(result.session.status);
      } catch { /* A temporary connection error is checked on the next poll. */ }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll(), 4_000);
    };
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [sessionId, token]);

  const report = async (status: "preparing" | "issue" | "ready", signal: AbortSignal) => {
    if (sessionId && token) await speakingApi.localReadiness(sessionId, token, status, signal);
  };
  const finish = async () => {
    if (!classroom || !token || !sessionId) return;
    await speakingApi.finish(sessionId, token);
    classroom.onFinish();
  };

  const process = async () => {
    if (busy || !file && !submitted) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      if (submitted) {
        await finish();
        return;
      }
      let recognized = transcript;
      if (!recognized) {
        if (!file || file.size > MAX_READING_FILE_BYTES) throw new LocalSpeechError("too-large");
        setStage(ja ? "音声モデルを準備中…" : "Preparing speech recognition…");
        await report("preparing", controller.signal);
        try {
          await engine.prepare({ backend: "wasm", cachedOnly: true, signal: controller.signal });
        } catch (failure) {
          if (!(failure instanceof LocalSpeechError) || failure.code !== "prepare") throw failure;
          await engine.prepare({ backend: "wasm", signal: controller.signal });
        }
        setStage(ja ? "文字起こし中…" : "Transcribing on this device…");
        recognized = await engine.transcribeReading(file, {
          signal: controller.signal,
          onChunk: (done, count) => setStage(ja ? `文字起こし中… ${done}/${count}` : `Transcribing… ${done}/${count}`)
        });
        if (recognized.status === "no-speech") {
          await report("issue", controller.signal);
          setError(ja ? "声を確認できません。録音を聞いて、声が入っているファイルを選んでください。" : "We could not detect speech. Play your recording and choose a file with audible speech.");
          return;
        }
        setTranscript(recognized);
      }
      if (sessionId && token) {
        const payload = SpeakingReadingTranscriptSchema.safeParse({ text: recognized.text, uncertain: recognized.status === "uncertain", durationMs: recognized.durationMs });
        if (!payload.success) {
          setError(ja ? "文字起こしを提出できません。別の録音を選んでください。" : "This transcript could not be submitted. Try another recording.");
          return;
        }
        await report("ready", controller.signal);
        if (sessionStatus === "active") {
          requestId.current ||= crypto.randomUUID();
          setStage(ja ? "提出中…" : "Submitting the transcript…");
          await speakingApi.localTurn(sessionId, token, requestId.current, payload.data, controller.signal);
          setSubmitted(true);
          await finish();
        }
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (!transcript && !submitted && failure instanceof LocalSpeechError) void report("issue", controller.signal).catch(() => {});
      const code = failure instanceof LocalSpeechError ? failure.code : "";
      if (code === "too-long" || code === "too-large") setError(ja ? "90秒以内・20 MB以下の音声を選んでください。" : "Choose an audio file up to 90 seconds and 20 MB.");
      else if (code === "decode") setError(ja ? "この音声を開けません。別のファイルを選ぶか、WAV 形式で保存し直してください。" : "This browser could not open the audio. Choose a different file or try exporting it as WAV.");
      else if (code) setError(ja ? "音声処理を完了できません。ネット接続を確認して再試行してください。" : "Speech processing did not finish. Check your connection and try again.");
      else setError(ja ? "まだ提出を完了できません。先生が課題を開始したか確認して、再試行してください。" : "The submission could not finish. Check that your teacher has opened the assignment and retry.");
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setStage(""); }
    }
  };

  const alignment = !classroom && transcript ? alignSpeakingReading(passage.text, transcript.text) : undefined;
  const closed = sessionStatus === "ended" || sessionStatus === "expired";
  const waiting = sessionStatus === "ready" || sessionStatus === "paused";
  const action = submitted ? (ja ? "結果を開く" : "Open result")
    : classroom && sessionStatus === "active" ? transcript ? (ja ? "提出する" : "Submit reading") : (ja ? "文字起こしを提出" : "Transcribe and submit")
      : (ja ? "端末で文字起こし" : "Transcribe on this device");
  return <section id={id} tabIndex={-1} aria-labelledby={id + "-title"} className="speaking-reading-panel speaking-reading-submission">
    <h2 id={id + "-title"}>{ja ? "録音ファイル" : "Your recording"}</h2>
    {waiting && <p className="speaking-reading-notice" role="status">{sessionStatus === "paused"
      ? (ja ? "先生が一時停止しました。" : "Your teacher paused the assignment.")
      : transcript
        ? (ja ? "準備ができました。先生の開始を待っています。" : "Your reading is ready. Wait for your teacher to start.")
        : (ja ? "先生が課題を開始すると提出できます。" : "You can prepare your recording now and submit when your teacher starts.")}</p>}
    {closed && !submitted && <p className="speaking-reading-notice" role="status">{ja ? "課題の受付が終了しました。" : "This assignment is closed."}</p>}
    {!submitted && !closed && <label>{ja ? "録音ファイルを選ぶ" : "Choose a recording"}
      <input type="file" aria-describedby={id + "-limits"} accept="audio/*,.m4a,.mp4,.webm,.ogg" disabled={busy || pendingRequest}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          const tooLarge = chosen && chosen.size > MAX_READING_FILE_BYTES;
          if (tooLarge) event.target.value = "";
          setFile(tooLarge ? undefined : chosen);
          setPreview("");
          setTranscript(undefined);
          setError(tooLarge ? (ja ? "20 MB以下の音声を選んでください。" : "Choose a recording up to 20 MB.") : "");
        }} />
    </label>}
    {!submitted && !closed && <p id={id + "-limits"} className="speaking-reading-meta">{ja ? "90秒以内・20 MBまで" : "Up to 90 seconds and 20 MB"}</p>}
    {file && preview && <audio aria-label={ja ? "録音を確認" : "Preview recording"} src={preview} controls />}
    {stage && <p className="speaking-reading-notice" role="status">{stage}</p>}
    {error && <p role="alert" className="speaking-error">{error}</p>}
    {!alignment && (!closed || submitted) && <button type="button" className="speaking-primary-button"
      disabled={busy || !submitted && (!file || Boolean(transcript && classroom && sessionStatus !== "active"))}
      onClick={() => void process()}>
      {action}
    </button>}
    <p className="speaking-reading-meta">{classroom
      ? (ja ? "録音は端末に残ります。先生には文字起こしと仮評価が共有されます。" : "The recording stays on this device. Your teacher receives the transcript and provisional assessment.")
      : (ja ? "録音と練習結果はこの画面内だけで使われます。" : "The recording and practice feedback stay in this page.")}</p>
    {alignment && <div>
      <h3>{ja ? "練習結果" : "Practice feedback"}</h3>
      <p>{ja ? "文字起こしの一致" : "Words matched by the transcript"} {alignment.matches}/{alignment.referenceWords}</p>
      <p lang="en">{transcript?.text}</p>
      <p>{ja ? "録音を聞いて、英文と違う箇所を確認しましょう。" : "Play back your recording and check where it differs from the passage."}</p>
    </div>}
  </section>;
}

