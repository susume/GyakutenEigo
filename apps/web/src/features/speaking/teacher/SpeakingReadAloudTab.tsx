import { useEffect, useRef, useState } from "react";
import { DEFAULT_SPEAKING_RUBRIC, SPEAKING_LIMITS, type SpeakingActivity } from "@quizstrike/shared";
import { speakingApi } from "../../../api/client";
import { useSiteTranslation } from "../../../ui/siteTranslation";

export default function SpeakingReadAloudTab({ onOpen }: { onOpen: (activityId: string) => void }) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [availability, setAvailability] = useState<"loading" | "enabled" | "disabled" | "error">("loading");
  const [check, setCheck] = useState(0);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(false);
  const pendingCreate = useRef<AbortController | null>(null);

  useEffect(() => () => pendingCreate.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    void speakingApi.readingAvailability(controller.signal).then(({ enabled }) => {
      if (!controller.signal.aborted) setAvailability(enabled ? "enabled" : "disabled");
    }).catch(() => {
      if (!controller.signal.aborted) setAvailability("error");
    });
    return () => controller.abort();
  }, [check]);

  const create = async () => {
    if (availability !== "enabled" || pendingCreate.current || !title.trim()) return;
    const controller = new AbortController();
    pendingCreate.current = controller;
    setCreating(true);
    setError(false);
    try {
      const { activity } = await speakingApi.createActivity({
        title: title.trim(),
        scenario: ja ? "指定された英文を音読しましょう。" : "Read the assigned passage aloud.",
        aiRole: ja ? "音読ガイド" : "Reading guide",
        studentRole: ja ? "音読する生徒" : "Reader",
        level: "beginner",
        difficulty: "easy",
        nativeLanguage: language,
        durationSeconds: 180,
        identifierMode: "nickname",
        mode: "assessment",
        targetExpressions: [],
        rubric: DEFAULT_SPEAKING_RUBRIC
      }, controller.signal) as { activity: SpeakingActivity };
      if (!controller.signal.aborted) onOpen(activity.id);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      pendingCreate.current = null;
      if (!controller.signal.aborted) setCreating(false);
    }
  };

  return <section id="speaking-read-aloud-panel" role="tabpanel" aria-labelledby="speaking-read-aloud-tab" className="speaking-reading-flow">
    <div className="speaking-section-title speaking-library-section-heading">
      <div>
        <h2>{ja ? "音読チェック" : "Read Aloud"}</h2>
        <p>{ja ? "英文を割り当て、クラスの参加コードを発行し、生徒の音読を評価します。" : "Assign a passage, share a class join code and review student readings."}</p>
      </div>
    </div>
    <div className="speaking-reading-panel speaking-reading-onboarding">
      {availability === "loading" && <p role="status">{ja ? "音読チェックを確認しています…" : "Checking Read Aloud availability…"}</p>}
      {availability === "disabled" && <p role="status">{ja ? "現在この環境では音読チェックが無効です。有効化については管理者にお問い合わせください。"
        : "Read Aloud is disabled on this deployment. Contact your administrator to use it in a pilot."}</p>}
      {availability === "error" && <>
        <p role="alert">{ja ? "音読チェックが利用できるか確認できませんでした。" : "Could not check Read Aloud availability."}</p>
        <button type="button" className="speaking-outline-button" onClick={() => {
          setAvailability("loading");
          setCheck((value) => value + 1);
        }}>{ja ? "再試行" : "Try again"}</button>
      </>}
      {availability === "enabled" && <form className="speaking-reading-form" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <label>{ja ? "課題名" : "Task name"}
          <input type="text" value={title} placeholder={ja ? "例：1年生の音読" : "e.g. Grade 1 reading"} required maxLength={SPEAKING_LIMITS.title}
            disabled={creating} onChange={(event) => setTitle(event.target.value)} />
        </label>
        {error && <p role="alert" className="speaking-error">{ja ? "課題を作成できませんでした。もう一度お試しください。" : "Could not create the task. Try again."}</p>}
        <div className="speaking-reading-actions">
          <button type="submit" className="speaking-primary-button" disabled={creating || !title.trim()}>
            {creating ? (ja ? "作成中…" : "Creating task…") : (ja ? "音読課題を作成" : "Create Read Aloud task")}
          </button>
          <p className="speaking-reading-meta">{ja ? "次に、英文を選ぶか登録します。" : "Next, choose or import a passage."}</p>
        </div>
      </form>}
    </div>
  </section>;
}
