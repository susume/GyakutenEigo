import { useSiteTranslation } from "../../../ui/siteTranslation";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../../../api/client";

const modes = {
  intensive: {
    label: "Intensive",
    goal: 100,
    repeats: 3,
  },
  balanced: {
    label: "Balanced",
    goal: 80,
    repeats: 2,
  },
  relaxed: {
    label: "Relaxed",
    goal: 60,
    repeats: 2,
  },
};
type Unit = {
  minCorrect: number;
  dueAt: string | null;
  pace: keyof typeof modes;
  code: string;
  title: string;
  goal: number;
};
type Row = {
  alias: string;
  lastGame: string;
  bestRun: number;
  attempts: number;
  correct: number;
  mastery: number;
  updatedAt: string;
};
const path = "/api/arcade";

export default function ArcadePanel({
  sets,
  defaultSetId,
}: {
  defaultSetId?: string;
  sets: readonly { id: string; title: string }[];
}) {
  const ja = useSiteTranslation().language === "ja";
  const [pace, setPace] = useState<keyof typeof modes>("balanced");
  const [units, list] = useState<Unit[]>([]);
  const [selected, select] = useState<Unit>();
  const [rows, report] = useState<Row[]>([]);
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const [ranked, rank] = useState(false);
  const results = ranked
    ? [...rows].sort(
        (a, b) =>
          b.mastery - a.mastery ||
          b.correct / Math.max(1, b.attempts) -
            a.correct / Math.max(1, a.attempts) ||
          a.alias.localeCompare(b.alias),
      )
    : rows;

  async function run(action: () => Promise<void>) {
    lock(true);
    warn("");
    try {
      await action();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Please retry.");
    } finally {
      lock(false);
    }
  }
  async function open(unit: Unit) {
    const results = await api<Row[]>(path + "/" + unit.code);
    select(unit);
    report(results);
  }
  async function refresh(code?: string) {
    const all = await api<Unit[]>(path);
    list(all);
    const target = all.find((u) => u.code === code) ?? all[0];
    if (target) await open(target);
    else select(undefined);
  }
  const link = selected
    ? location.origin + "/arcade/?unit=" + selected.code
    : "";
  return (
    <details
      open
      className="ge-units"
      onToggle={(e) => {
        if (e.currentTarget.open) void run(() => refresh());
      }}
    >
      <summary style={{ cursor: "pointer", fontWeight: 750 }}>
        {ja ? "アーケードの課題と結果" : "Arcade assignments and results"}
      </summary>
      <p>
        {ja
          ? "文字のみの学習セットを選んでください。生徒は同じ問題を好きなゲームで練習できます。"
          : "Choose a text-only study set. Students can switch games without losing their progress."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void run(async () => {
            const unit = await api<Unit>(path, {
              method: "POST",
              body: JSON.stringify({
                id: form.get("set"),
                pace,
                minCorrect: Number(form.get("minimum")),
                dueAt: form.get("due")
                  ? new Date(String(form.get("due"))).toISOString()
                  : null,
                goal: Number(form.get("goal")),
              }),
            });
            await refresh(unit.code);
          });
        }}
      >
        <label>
          {ja ? "学習セット" : "Study set"}
          <select
            required
            name="set"
            defaultValue={defaultSetId}
            aria-label={ja ? "学習セット" : "Study set"}
            style={{ maxWidth: "100%" }}
          >
            <option value="">
              {ja ? "セットを選択" : "Select a study set"}
            </option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ja ? "練習ペース" : "Practice pace"}{" "}
          <select
            value={pace}
            onChange={(e) => setPace(e.target.value as keyof typeof modes)}
          >
            {Object.entries(modes).map(([id, m]) => (
              <option value={id} key={id}>
                {ja
                  ? {
                      balanced: "標準",
                      relaxed: "ゆっくり",
                      intensive: "集中",
                    }[id as keyof typeof modes]
                  : m.label}
              </option>
            ))}
          </select>
        </label>
        <span style={{ flexBasis: "100%" }}>
          {ja
            ? `各問題で連続${modes[pace].repeats}回正解すると習得です。`
            : `${modes[pace].repeats} consecutive correct answers per item`}
        </span>
        <label>
          {ja ? "習得目標 %" : "Goal %"}{" "}
          <input
            name="goal"
            type="number"
            min="1"
            max="100"
            required
            key={pace}
            defaultValue={modes[pace].goal}
          />
        </label>
        <label>
          {ja ? "最低正解数" : "Minimum correct"}{" "}
          <input
            type="number"
            name="minimum"
            min="0"
            max="500"
            defaultValue={0}
            required
          />
        </label>
        <label>
          {ja ? "期限（任意・現地時間）" : "Due (optional, local time)"}{" "}
          <input type="datetime-local" name="due" />
        </label>
        <button disabled={busy || !sets.length}>
          {ja ? "課題を出す" : "Assign"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {selected && (
        <>
          <hr />
          <select
            aria-label={ja ? "課題" : "Assignments"}
            disabled={busy}
            value={selected.code}
            style={{ maxWidth: "100%" }}
            onChange={(e) => {
              const unit = units.find((u) => u.code === e.target.value);
              if (unit) void run(() => open(unit));
            }}
          >
            {units.map((u) => (
              <option key={u.code} value={u.code}>
                {u.title} · {u.code}
              </option>
            ))}
          </select>
          <p>
            <QRCodeSVG value={link} size={160} marginSize={3} />
          </p>
          <strong className="ge-unit-code">{selected.code}</strong>
          <a href={link}>{link}</a>
          {ja ? (
            <p>
              目標 {selected.goal}% · 最低正解数 {selected.minCorrect} ·{" "}
              {selected.dueAt && (
                <>期限 {new Date(selected.dueAt).toLocaleString("ja-JP")} · </>
              )}
              {rows.length}人が同期済み（自己申告の練習記録）
            </p>
          ) : (
            <p>
              Goal {selected.goal}% · {selected.minCorrect} correct ·{" "}
              {selected.dueAt && (
                <>Due {new Date(selected.dueAt).toLocaleString()} · </>
              )}{" "}
              {modes[selected.pace ?? "balanced"].label} · {rows.length} synced
              players · Self-reported practice only
            </p>
          )}
          <button
            disabled={busy}
            onClick={() => void run(() => open(selected))}
          >
            {ja ? "進捗を更新" : "Refresh progress"}
          </button>
          <label style={{ marginLeft: 12 }}>
            <input
              type="checkbox"
              checked={ranked}
              onChange={(event) => rank(event.target.checked)}
            />{" "}
            {ja
              ? "習得率・正答率順に表示"
              : "Show class leaderboard by mastery, then accuracy"}
          </label>
          <table style={{ width: "100%", textAlign: "left" }}>
            <thead>
              <tr>
                <th>{ja ? "ニックネーム" : "Alias"}</th>
                <th>{ja ? "正解数 / 解答数" : "Correct / attempts"}</th>
                <th>{ja ? "習得率" : "Mastery"}</th>
                <th>{ja ? "最後のゲーム" : "Last game"}</th>
                <th>{ja ? "最高連続正解" : "Best streak"}</th>
                <th>{ja ? "最終同期" : "Last sync"}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i}>
                  <td>
                    {ranked ? i + 1 + ". " : ""}
                    {r.alias}
                  </td>
                  <td>
                    {r.correct} / {r.attempts}{" "}
                    {r.attempts > 0 && (
                      <>({Math.round((100 * r.correct) / r.attempts)}%)</>
                    )}
                  </td>
                  <td>
                    {r.mastery}%{" "}
                    {r.mastery >= selected.goal &&
                      r.correct >= selected.minCorrect &&
                      "✓"}
                  </td>
                  <td>{r.lastGame || "—"}</td>
                  <td>{r.bestRun}</td>
                  <td>{new Date(r.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            className="ge-delete"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  ja
                    ? "課題とクラウドの保存データを削除しますか？端末内のデータは残ります。"
                    : "Delete assignment and all cloud saves? Offline copies remain on student devices.",
                )
              )
                void run(async () => {
                  await api(path + "/" + selected.code, { method: "DELETE" });
                  await refresh();
                });
            }}
          >
            {ja ? "課題を削除" : "Delete assignment"}
          </button>
        </>
      )}
    </details>
  );
}
