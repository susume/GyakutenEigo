import { useEffect, useRef, useState } from "react";
import { alignSpeakingReading, provisionalReadingAccuracy, type SpeakingLocalSpeechReadiness } from "@quizstrike/shared";
import { getApiUrl } from "../../../api/client";
import { useSiteTranslation } from "../../../ui/siteTranslation";
import { createSpeakingAudioRecorder } from "../speakingRecorder";
import { BrowserSpeechRecognizer, speakCheckRecognizer } from "./browserSpeech";
import { downloadSpeakCheckMeasurements, localSpeechMessage, readinessPhrase, readingBenchmarkMetrics, speechBenchmarkMetrics, speechWordErrorRate } from "./diagnostics";
import { LocalSpeechError } from "./audio";
import ReadingCalibration from "./ReadingCalibration";
import { defaultLocalSpeechModel, localSpeechModels, localSpeechRuntimeBytes, type LocalSpeechModel } from "./models";
import type { LocalSpeechBackend, LocalSpeechPreparation, LocalSpeechProgress, LocalTranscript } from "./protocol";

const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);
const MAX_SAMPLE_SECONDS = 15;

type Props = {
  diagnostic?: boolean;
  structured?: boolean;
  report?: (status: SpeakingLocalSpeechReadiness, signal: AbortSignal) => Promise<unknown>;
  onReady?: () => void;
};

export default function SpeakingLocalReadiness({ diagnostic = false, structured = false, report, onReady }: Props) {
  const { t, language } = useSiteTranslation();
  const ja = language === "ja";
  const [engine] = useState(() => diagnostic ? new BrowserSpeechRecognizer() : speakCheckRecognizer);
  const [model, setModel] = useState<LocalSpeechModel>(defaultLocalSpeechModel);
  const [preferredBackend, setPreferredBackend] = useState<LocalSpeechBackend>();
  const [preparation, setPreparation] = useState<LocalSpeechPreparation>();
  const [progress, setProgress] = useState<LocalSpeechProgress>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [alternativeReported, setAlternativeReported] = useState(false);
  const [sample, setSample] = useState<Blob>();
  const [sampleUrl, setSampleUrl] = useState("");
  const [played, setPlayed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState<LocalTranscript>();
  const [reference, setReference] = useState(readinessPhrase);
  const [readingBenchmark, setReadingBenchmark] = useState(false);
  const [readingPassage, setReadingPassage] = useState("");
  const [noSpeechControl, setNoSpeechControl] = useState(false);
  const [classroomNoise, setClassroomNoise] = useState(false);
  const [benchmarkRuns, setBenchmarkRuns] = useState<object[]>([]);
  const [startups, setStartups] = useState<LocalSpeechPreparation[]>([]);
  const [sampleSource, setSampleSource] = useState<"synthetic" | "developer" | "authorized_learner">("synthetic");
  const [failures, setFailures] = useState<object[]>([]);
  const [serverConnected, setServerConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [storage, setStorage] = useState<number>();
  const task = useRef<AbortController | undefined>(undefined);
  const record = useRef<{ stop: () => void; cancel: () => void } | undefined>(undefined);

  const logFailure = (stage: "startup" | "cached-startup" | "inference" | "microphone", reason: unknown) => {
    if (diagnostic) setFailures((runs) => [...runs.slice(-59), {
      stage, model, sampleSource, code: reason instanceof LocalSpeechError ? reason.code : "unknown"
    }]);
  };

  useEffect(() => {
    return () => {
      task.current?.abort();
      record.current?.cancel();
      if (diagnostic) engine.dispose();
    };
  }, [diagnostic, engine]);

  useEffect(() => {
    if (!sample) return;
    const url = URL.createObjectURL(sample);
    setSampleUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [sample]);

  useEffect(() => {
    let active = true;
    void navigator.storage?.estimate?.().then(({ quota, usage }) => {
      if (active && quota !== undefined && usage !== undefined) setStorage(Math.max(0, quota - usage));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const replaceSample = (audio: Blob) => {
    setSample(audio);
    setPlayed(false);
    setReady(false);
    setTranscript(undefined);
  };

  const prepare = async (cachedOnly = false) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setReady(false);
    setAlternativeReported(false);
    setPreparation(undefined);
    setTranscript(undefined);
    setError("");
    setProgress(undefined);
    let downloading: Promise<unknown> | undefined;
    try {
      await report?.("preparing", controller.signal);
      const initialized = await engine.prepare({
        model,
        backend: diagnostic ? preferredBackend : "wasm",
        cachedOnly,
        signal: controller.signal,
        onProgress: (value) => {
          setProgress(value);
          if (value.stage === "download" && !downloading && report) {
            downloading = report("downloading", controller.signal).catch(() => undefined);
          }
        }
      });
      setPreparation(initialized);
      if (diagnostic) setStartups((runs) => [...runs.slice(-59), initialized]);
      if (!initialized.modelCached && !diagnostic) {
        await downloading;
        await report?.("issue", controller.signal);
        setError("The browser could not keep the model. Free up storage or ask your teacher for help.");
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        logFailure(cachedOnly ? "cached-startup" : "startup", reason);
        setError(localSpeechMessage(reason));
        await downloading;
        await report?.("issue", controller.signal).catch(() => undefined);
      }
    } finally {
      await downloading;
      if (task.current === controller) task.current = undefined;
      setBusy(false);
    }
  };

  const recordSample = async () => {
    if (recording || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    setReady(false);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      controller.signal.throwIfAborted();
      const { recorder } = createSpeakingAudioRecorder(stream);
      const chunks: Blob[] = [];
      let keep = true;
      const stop = () => { if (recorder.state === "recording") recorder.stop(); };
      const dispose = () => {
        clearTimeout(timeout);
        stream?.getTracks().forEach((track) => track.stop());
        record.current = undefined;
      };
      const timeout = setTimeout(stop, MAX_SAMPLE_SECONDS * 1_000);
      record.current = { stop, cancel: () => { keep = false; stop(); dispose(); } };
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onstop = () => {
        dispose();
        if (keep) {
          setRecording(false);
          replaceSample(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
        }
      };
      recorder.onerror = () => {
        keep = false;
        dispose();
        setRecording(false);
        setError("Check microphone permission and try recording again.");
      };
      recorder.start();
      setRecording(true);
    } catch (reason) {
      stream?.getTracks().forEach((track) => track.stop());
      if (!controller.signal.aborted) {
        logFailure("microphone", reason);
        setError("Check microphone permission and try recording again.");
        await report?.("issue", controller.signal).catch(() => undefined);
      }
    } finally {
      task.current = undefined;
      setBusy(false);
    }
  };

  const check = async () => {
    if (!preparation || !sample || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    setServerConnected(false);
    setReady(false);
    setProgress({ stage: "processing" });
    try {
      const options = { signal: controller.signal };
      const started = performance.now();
      const result = diagnostic && readingBenchmark
        ? await engine.transcribeReading(sample, options)
        : await engine.transcribe(sample, diagnostic ? 32 : MAX_SAMPLE_SECONDS + 1, options);
      const totalMs = Math.round(performance.now() - started);
      setTranscript(result);
      if (diagnostic) {
        const { text, chunks: _chunks, ...timings } = result;
        setBenchmarkRuns((runs) => [...runs.slice(-59), {
          preparation, ...timings, sampleSource, totalMs, classroomNoise, noSpeechControl, ...speechBenchmarkMetrics(reference, text, noSpeechControl),
          ...(readingBenchmark && !noSpeechControl && readingPassage.trim()
            ? { reading: readingBenchmarkMetrics(readingPassage, reference, text) } : {})
        }]);
      }
      const sampleMatched = result.status === "recognized" && (speechWordErrorRate(readinessPhrase, result.text) ?? 1) <= 0.5;
      const slow = result.inferenceMs > Math.max(6_000, result.durationMs * 2);
      if (report) {
        if (!sampleMatched) setError("We could not recognize the practice sentence. Check the recording and try again.");
        else if (slow) setError("This device may take too long to recognize speech. Ask your teacher about another way to take the activity.");
        await report(sampleMatched && !slow ? "ready" : slow ? "alternative" : "issue", controller.signal);
        setReady(sampleMatched && !slow);
      } else {
        const response = await fetch(`${getApiUrl()}/api/health`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), cache: "no-store" }).catch(() => undefined);
        setServerConnected(response?.ok === true);
      }
      if (report) setServerConnected(true);
    } catch (reason) {
      if (!controller.signal.aborted) {
        logFailure("inference", reason);
        setError(localSpeechMessage(reason));
        await report?.("issue", controller.signal).catch(() => undefined);
      }
    } finally {
      if (task.current === controller) task.current = undefined;
      setProgress(undefined);
      setBusy(false);
    }
  };

  const alignment = transcript && speechBenchmarkMetrics(reference, transcript.text, noSpeechControl);
  const readingAlignment = transcript && readingBenchmark && !noSpeechControl && readingPassage.trim()
    ? readingBenchmarkMetrics(readingPassage, reference, transcript.text) : undefined;
  const passageAlignment = readingAlignment && transcript ? alignSpeakingReading(readingPassage, transcript.text) : undefined;
  const canCheck = preparation && (diagnostic || preparation.modelCached) && sample && (diagnostic ? noSpeechControl || reference.trim() : played);
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return <>
    {diagnostic ? <h1>{ja ? "SpeakCheck テストラボ" : "SpeakCheck Test Lab"}</h1> : <h2>{t("On-device speech check")}</h2>}
    {!diagnostic && <p>{t(structured
      ? "Prepare before class. Your recording stays on this device. The conversation and feedback use SpeakCheck’s structured rules."
      : "Prepare before class. Your recording stays on this device. The conversation and feedback use the activity’s configured service.")}</p>}
    {diagnostic && <>
      <p>{t("Use authorized recordings and verified transcripts. The benchmark export contains measurements without audio or transcript text.")}</p>
      <label>{ja ? "録音の種類" : "Recording source"}<select value={sampleSource} disabled={busy || recording}
        onChange={(event) => { setSampleSource(event.target.value as typeof sampleSource); setTranscript(undefined); }}>
        <option value="synthetic">{ja ? "合成音声" : "Synthetic audio"}</option>
        <option value="developer">{ja ? "開発者の音声" : "Developer audio"}</option>
        <option value="authorized_learner">{ja ? "許可を得た学習者の音声" : "Authorized learner audio"}</option>
      </select></label>
      <label>{t("Speech model")}<select value={model} disabled={busy || recording} onChange={(event) => { setModel(event.target.value as LocalSpeechModel); setPreparation(undefined); setTranscript(undefined); }}>
        {Object.entries(localSpeechModels).map(([id, value]) => <option value={id} key={id}>{value.label}</option>)}
      </select></label>
      <label>{t("Processing backend")}<select value={preferredBackend ?? ""} disabled={busy || recording} onChange={(event) => { setPreferredBackend(event.target.value as LocalSpeechBackend || undefined); setPreparation(undefined); setTranscript(undefined); }}>
        <option value="">{t("Automatic")}</option><option value="wasm">WebAssembly (CPU)</option><option value="webgpu">WebGPU</option>
      </select></label>
    </>}
    <p>{t("Model {value0} MB · Runtime {value1} MB on first use", { value0: mb(localSpeechModels[model].bytes), value1: mb(localSpeechRuntimeBytes) })}</p>
    {storage !== undefined && <p>{t("Estimated browser storage available: {value0} MB", { value0: mb(storage) })}</p>}
    {diagnostic && deviceMemory !== undefined && <p>{t("Approximate device memory: {value0} GB", { value0: deviceMemory })}</p>}
    <div className="speaking-preflight-actions">
      <button type="button" className="speaking-outline-button" disabled={busy || recording} onClick={() => { if (diagnostic) engine.dispose(); void prepare(); }}>{t(preparation ? "Check model again" : "Prepare speech model")}</button>
      <button type="button" className="speaking-outline-button" disabled={busy || recording} onClick={() => { engine.dispose(); void prepare(true); }}>{t(diagnostic ? "Test cached startup" : "Check saved model")}</button>
      {busy && <button type="button" className="speaking-text-button" onClick={() => task.current?.abort()}>{t("Cancel")}</button>}
    </div>
    <div role="status">
      {busy && !progress && t("Checking your device…")}
      {busy && progress?.stage === "loading" && t("Preparing the speech model…")}
      {busy && progress?.stage === "processing" && t("Checking on-device recognition…")}
      {busy && progress?.stage === "download" && t("Downloading the speech model · {value0} of {value1} MB", { value0: mb(progress.loaded), value1: mb(progress.total) })}
      {preparation && t("Model loaded · {value0} · {value1} ms", { value0: preparation.backend, value1: preparation.initMs })}
      {diagnostic && preparation && <p>{t(preparation.cached ? "Cached startup" : "Startup with model downloads")} · {t("Model assets fetched: {value0} MB", { value0: mb(preparation.downloadedBytes) })}</p>}
      {diagnostic && preparation && <details><summary>{ja ? "モデルのバージョン" : "Model version"}</summary><p>{localSpeechModels[preparation.model].revision}</p></details>}
    </div>
    {busy && progress?.stage === "download" && <progress aria-label={t("Downloading the speech model")} value={progress.loaded} max={progress.total} />}
    <p>{t("Record this sentence, then play your recording.")} <strong lang="en">{readinessPhrase}</strong></p>
    <button type="button" className="speaking-outline-button" disabled={busy} onClick={() => recording ? record.current?.stop() : void recordSample()}>{t(recording ? "Stop recording" : "Record a sample")}</button>
    {diagnostic && <>
      <label>{t("Or choose an audio file")}<input type="file" accept="audio/*,.mp4,.m4a,.ogg,.webm" disabled={busy || recording} onChange={(event) => { const file = event.target.files?.[0]; if (file) { replaceSample(file); setReference(""); } }} /></label>
      <label><input type="checkbox" checked={readingBenchmark} disabled={busy} onChange={(event) => { setReadingBenchmark(event.target.checked); setTranscript(undefined); }} /> {t("Long reading benchmark (up to 90 seconds)")}</label>
      {readingBenchmark && <label>{t("Original passage for comparison")}<textarea rows={3} maxLength={3000} disabled={busy || noSpeechControl} value={readingPassage} onChange={(event) => { setReadingPassage(event.target.value); setTranscript(undefined); }} /></label>}
      <label><input type="checkbox" checked={classroomNoise} disabled={busy} onChange={(event) => setClassroomNoise(event.target.checked)} /> {t("Classroom background noise")}</label>
      <label><input type="checkbox" checked={noSpeechControl} disabled={busy} onChange={(event) => { setNoSpeechControl(event.target.checked); setTranscript(undefined); }} /> {t("No-speech control recording")}</label>
      <label>{t("Reference transcript for measurement")}<textarea rows={3} value={reference} disabled={busy || noSpeechControl} maxLength={readingBenchmark ? 4000 : 1500} onChange={(event) => { setReference(event.target.value); setTranscript(undefined); }} /></label>
    </>}
    {sample && <audio aria-label={t("Sample playback")} controls src={sampleUrl} onPlay={() => setPlayed(true)} onError={() => {
      setPlayed(false);
      setError("This recording could not be opened. Record again or choose a different format.");
    }} />}
    <button type="button" className="speaking-outline-button" disabled={busy || recording || !canCheck} onClick={() => void check()}>{t(diagnostic ? "Run speech recognition" : "I heard it. Check recognition")}</button>
    {transcript && <div role="status"><p>{t("Recognition time: {value0} ms", { value0: transcript.inferenceMs })}</p>
      {diagnostic && alignment && <>
        <p>{t("Word error rate: {value0}", { value0: alignment.wordErrorRate === undefined ? "—" : `${Math.round(alignment.wordErrorRate * 100)}%` })}</p>
        <p>{t("Substitutions {value0} · Insertions {value1} · Deletions {value2}", { value0: alignment.substitutions, value1: alignment.insertions, value2: alignment.deletions })}</p>
        <p>{t("Recognized fillers {value0} · Repeated words {value1}", { value0: alignment.recognizedPatterns.fillers, value1: alignment.recognizedPatterns.adjacentRepeats })}</p>
        {alignment.missedSpeech && <p>{t("No words recognized for a recording with speech.")}</p>}
        {alignment.hallucinatedSpeech && <p>{t("Words were recognized in the no-speech control.")}</p>}
      </>}
      {readingAlignment && <dl className="speaking-reading-metrics">{([
        ["Recognition compared with verified speech", readingAlignment.recognitionAgainstSpoken],
        ["Verified speech compared with the passage", readingAlignment.spokenAgainstPassage],
        ["Recognition compared with the passage", readingAlignment.recognitionAgainstPassage]
      ] as const).map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value.wordErrorRate === null ? "—" : `${Math.round(value.wordErrorRate * 100)}%`}</dd></div>)}</dl>}
      {diagnostic && transcript.text && <p lang="en">{transcript.text}</p>}
      <p>{t(serverConnected ? "Server connected" : "Server connection unconfirmed")}</p>
    </div>}
    {diagnostic && transcript && passageAlignment && <details className="speaking-reading-disclosure">
      <summary>{ja ? "英文と文字起こしの差分" : "Passage and recognizer word differences"}</summary>
      <ol>{passageAlignment.words.filter((word) => word.kind !== "match").map((word, index) => <li key={index}>
        {word.kind === "substitution" ? (ja ? "置き換え" : "Substitution")
          : word.kind === "omission" ? (ja ? "抜けた語" : "Omission") : (ja ? "追加された語" : "Insertion")}
        {" · "}<span lang="en">{word.reference ?? "—"} → {word.recognized ?? "—"}</span>
      </li>)}</ol>
    </details>}
    {diagnostic && transcript && passageAlignment && <ReadingCalibration source={sampleSource}
      accuracy={provisionalReadingAccuracy(passageAlignment, transcript.status !== "recognized")} />}
    {diagnostic && (benchmarkRuns.length > 0 || startups.length > 0 || failures.length > 0) &&
      <button type="button" className="speaking-outline-button" onClick={() => downloadSpeakCheckMeasurements("speakcheck-benchmark.json", {
        version: 3, startups, benchmarkRuns, failures,
        modelRevisions: Object.fromEntries(Object.entries(localSpeechModels).map(([key, value]) => [key, value.revision]))
      })}>{t("Export benchmark measurements")}</button>}
    {!diagnostic && <p>{t("Try the saved model first. If it is missing, prepare the model on the school network before the lesson.")}</p>}
    {error && <p className="speaking-error" role="alert">{t(error)}</p>}
    {ready && <p role="status">{t("Ready to speak")}</p>}
    {onReady && <button type="button" className="speaking-primary-button" disabled={!ready || busy || recording} onClick={onReady}>{t("Continue to activity")}</button>}
    {report && !ready && <button type="button" className="speaking-text-button" disabled={busy || recording || alternativeReported} onClick={() => {
      const controller = new AbortController();
      task.current = controller;
      setBusy(true);
      void report("alternative", controller.signal).then(() => setAlternativeReported(true)).catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(localSpeechMessage(reason));
      }).finally(() => {
        if (task.current === controller) task.current = undefined;
        setBusy(false);
      });
    }}>{t("Tell my teacher I need another way")}</button>}
    {alternativeReported && <p role="status">{t("Your teacher has been notified in the class monitor.")}</p>}
  </>;
}
