import { useEffect, useState } from "react";
import {
  defaultSpeakingReadingRubric, speakingReadingCriteria, SpeakingReadingRubricSchema, SpeakingPassageImportSchema, speakingPassageKey,
  type SpeakingPassage, type SpeakingPassageInput, type SpeakingReadingRubric
} from "@quizstrike/shared";
import { speakingApi } from "../../../api/client";
import { useSiteTranslation } from "../../../ui/siteTranslation";
import ReadingPassagePicker, { emptyReadingSelection } from "../ReadingPassagePicker";
import sampleCatalog from "../../../../../../docs/examples/speakcheck-read-aloud.original.json";

export default function SpeakingReadingSetup({ onChange, disabled }: {
  onChange: (selection: { passageId: string; rubric: SpeakingReadingRubric } | undefined) => void;
  disabled: boolean;
}) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [passages, setPassages] = useState<SpeakingPassage[]>([]);
  const [selection, setSelection] = useState(emptyReadingSelection);
  const [rubric, setRubric] = useState(defaultSpeakingReadingRubric);
  const [json, setJson] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof SpeakingPassageImportSchema.parse>>();
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void speakingApi.passages(controller.signal).then((result) => {
      setPassages(result.passages);
      if (!result.passages.length) setImportOpen(true);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setError("Passage catalog could not be opened. / 英文一覧を開けませんでした。");
        setImportOpen(true);
      }
    }).finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    onChange(selection.passageId && SpeakingReadingRubricSchema.safeParse(rubric).success ? { passageId: selection.passageId, rubric } : undefined);
  }, [onChange, rubric, selection.passageId]);

  const check = (input: string) => {
    setJson(input);
    setPreview(undefined);
    setMessage("");
    setError("");
    setAuthorized(false);
    try {
      const parsed = SpeakingPassageImportSchema.safeParse(JSON.parse(input));
      if (parsed.success) setPreview(parsed.data);
      else setError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"));
    } catch { setError(ja ? "有効な JSON ファイルを選ぶか、貼り付けてください。" : "Choose or paste a valid JSON file."); }
  };
  const save = async () => {
    if (!preview || !authorized) return;
    const validated = SpeakingPassageImportSchema.safeParse(preview);
    if (!validated.success) {
      setError(validated.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await speakingApi.importPassages(validated.data, authorized);
      setPassages(result.passages);
      setSelection(emptyReadingSelection);
      setPreview(undefined);
      setJson("");
      setAuthorized(false);
      setMessage(ja ? "英文を登録しました。" : "Passages saved.");
      setImportOpen(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Passage import failed. / 英文を登録できませんでした。");
    } finally { setBusy(false); }
  };
  const editCandidate = (index: number, changes: Partial<SpeakingPassageInput>) => {
    setPreview((current) => current && {
      ...current, passages: current.passages.map((item, position) => position === index ? { ...item, ...changes } : item)
    });
    setAuthorized(false);
    setError("");
  };
  const selected = passages.find((item) => item.id === selection.passageId);
  const total = rubric.reduce((sum, item) => sum + item.weight, 0);
  const rubricValid = SpeakingReadingRubricSchema.safeParse(rubric).success;

  return <fieldset disabled={busy || disabled} className="speaking-reading-card speaking-reading-setup">
    <legend>{ja ? "音読チェックの課題" : "Read Aloud assignment"}</legend>
    {catalogLoading ? <p role="status">{ja ? "英文一覧を読み込み中…" : "Loading passages…"}</p>
      : passages.length ? <ReadingPassagePicker passages={passages} selection={selection} setSelection={setSelection} />
        : <p>{ja ? "割り当てる英文を先に登録してください。" : "Import a passage before assigning it to your class."}</p>}
    {selected && <details className="speaking-reading-disclosure"><summary>
      {ja ? "課題の英文を確認" : "Confirm selected passage"} · {selected.title
        ? <span lang="en">{selected.title}</span>
        : <span>{ja ? `ユニット ${selected.unit}・パート ${selected.part}` : `Unit ${selected.unit}, Part ${selected.part}`}</span>} · v{selected.version}
    </summary>
      <p className="speaking-reading-passage" lang="en">{selected.text}</p>
    </details>}
    {message && <p className="speaking-reading-notice" role="status">{message}</p>}
    <details className="speaking-reading-disclosure" open={importOpen} onToggle={(event) => setImportOpen(event.currentTarget.open)}>
      <summary>{ja ? "英文を登録する" : "Import passages"}</summary>
      <div className="speaking-reading-form">
      <p>{ja ? "英文の共有許可を確認し、見出しと本文をプレビューしてください。" : "Preview the metadata and reference text. Import passages you have permission to share with your class."}</p>
      <label>{ja ? "JSON ファイル" : "JSON file"}
        <input type="file" accept=".json,application/json" onChange={async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > 500_000) { setPreview(undefined); setError(ja ? "ファイルは500 KB以下にしてください。" : "Choose a JSON file up to 500 KB."); return; }
          try { check(await file.text()); } catch { setError(ja ? "ファイルを開けませんでした。" : "Could not open the file."); }
        }} />
      </label>
      <label>{ja ? "JSON を貼り付ける" : "Paste JSON"}<textarea rows={4} maxLength={500_000} value={json}
        onChange={(event) => { setJson(event.target.value); setPreview(undefined); setAuthorized(false); setError(""); }} /></label>
      <div className="speaking-reading-actions">
        <button type="button" className="speaking-outline-button" onClick={() => check(json)}>{ja ? "インポートを確認" : "Preview import"}</button>
        <button type="button" className="speaking-outline-button" onClick={() => check(JSON.stringify(sampleCatalog, null, 2))}>{ja ? "オリジナル例文を使う" : "Load original sample catalog"}</button>
      </div>
      {preview && <>
        <p role="status">{ja ? `${preview.passages.length}件の候補を確認して承認してください。` : `Review and approve ${preview.passages.length} candidate passages.`}</p>
        <ol>{preview.passages.map((passage, index) => {
          const registered = passages.find((item) => speakingPassageKey(item) === speakingPassageKey(passage));
          const differentEdition = passages.some((item) => item.grade === passage.grade &&
            item.textbook.normalize("NFKC").toLowerCase() === passage.textbook.normalize("NFKC").toLowerCase() && item.edition !== passage.edition);
          return <li key={index}><details className="speaking-reading-disclosure"><summary>
            {passage.grade} · {passage.textbook} · {passage.edition} {passage.publicationYear ?? ""} · Unit {passage.unit} · Part {passage.part} {passage.title}
          </summary><div className="speaking-reading-form">
            {registered && <p>{ja ? `登録済みの版 v${registered.version} と比較してください。` : `Compare with library version v${registered.version}. Changes create a new version.`}</p>}
            {differentEdition && <p>{ja ? "同じ教科書に別の版があります。版の表記を確認してください。" : "The library has another edition of this textbook. Verify the edition label."}</p>}
            <div className="speaking-reading-selectors">
              <label>{ja ? "学年" : "Grade"}<input type="number" min={1} max={12} value={passage.grade || ""} onChange={(event) => editCandidate(index, { grade: Number(event.target.value) })} /></label>
              {([
                ["textbook", ja ? "教科書" : "Textbook"], ["publisher", ja ? "出版社" : "Publisher"],
                ["edition", ja ? "版" : "Edition"], ["unit", "Unit"], ["part", "Part"], ["title", ja ? "タイトル" : "Title"]
              ] as const).map(([key, label]) => <label key={key}>{label}<input maxLength={100} value={passage[key] ?? ""}
                onChange={(event) => editCandidate(index, { [key]: event.target.value || (key === "title" || key === "publisher" ? undefined : "") })} /></label>)}
              <label>{ja ? "発行年" : "Publication year"}<input type="number" min={1800} max={2100} value={passage.publicationYear ?? ""}
                onChange={(event) => editCandidate(index, { publicationYear: event.target.value ? Number(event.target.value) : undefined })} /></label>
            </div>
            <label>{ja ? "元の英文" : "Original English passage"}<textarea lang="en" rows={4} maxLength={3000} value={passage.text}
              onChange={(event) => editCandidate(index, { text: event.target.value })} /></label>
          </div></details></li>;
        })}</ol>
        <label className="speaking-reading-check">
          <input type="checkbox" checked={authorized} onChange={(event) => setAuthorized(event.target.checked)} />
          <span>{ja ? "この英文をクラスと共有する許可があります。" : "I have permission to share these passages with my class."}</span>
        </label>
        <button type="button" className="speaking-primary-button" disabled={!authorized} onClick={() => void save()}>{ja ? "英文を登録" : "Import validated passages"}</button>
      </>}
      </div>
    </details>
    {error && <p className="speaking-error" role="alert">{error}</p>}
    <details className="speaking-reading-disclosure"><summary>{ja ? "評価の配点を変更" : "Edit reading rubric weights"}</summary>
      <div className="speaking-reading-selectors">
      {rubric.map(({ id, weight }) => <label key={id}>{speakingReadingCriteria[id][language]}
        <input type="number" min={0} max={100} value={weight} onChange={(event) => setRubric(rubric.map((item) =>
          item.id === id ? { ...item, weight: Number(event.target.value) } : item))} />
      </label>)}
      </div>
      <p className={rubricValid ? "speaking-reading-meta" : "speaking-error"} role="status">{ja ? `合計 ${total}%（100%が必要です）。0は評価対象外です。` : `Total ${total}% of 100%. A weight of 0 disables the criterion.`}</p>
    </details>
  </fieldset>;
}
