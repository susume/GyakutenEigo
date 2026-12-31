import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../../../api/client";

const optionalGames = {
  tux: "SuperTux",
  xmoto: "X-Moto",
  rota: "ROTA",
  dungeon: "Shattered Pixel Dungeon (download)",
  numbers: "2048",
  trains: "OpenTTD (download)",
  room: "A Dark Room",
  bubbles: "Frozen Bubble",
  rocks: "Rocks’n’Diamonds",
  hyper: "HyperRogue (demo)",
};
type Unit = {
  minCorrect: number;
  dueAt: string | null;
  missions: string[];
  code: string;
  title: string;
  goal: number;
};
type Row = {
  alias: string;
  lastGame: string;
  missionsDone: number;
  attempts: number;
  correct: number;
  mastery: number;
  updatedAt: string;
};
const path = "/api/arcade";

export default function ArcadePanel({
  sets,
}: {
  sets: readonly { id: string; title: string }[];
}) {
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
      style={{
        padding: 18,
        background: "#eff8ff",
        color: "#142c4a",
        borderRadius: 16,
        overflow: "auto",
      }}
      onToggle={(e) => {
        if (e.currentTarget.open) void run(() => refresh());
      }}
    >
      <summary style={{ cursor: "pointer", fontWeight: 750 }}>
        Gyakuten Arcade · Assign independent practice
      </summary>
      <p>
        Choose a text study set. Students can switch games. Two consecutive
        correct answers per item count as mastery.
      </p>
      <form
        style={{ display: "flex", gap: 12, flexWrap: "wrap" }}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void run(async () => {
            const unit = await api<Unit>(path, {
              method: "POST",
              body: JSON.stringify({
                id: form.get("set"),
                missions: form.getAll("mission"),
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
        <select
          required
          name="set"
          aria-label="Study set"
          style={{ maxWidth: "100%" }}
        >
          <option value="">Select a study set</option>
          {sets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <label>
          Goal %{" "}
          <input
            name="goal"
            type="number"
            min="1"
            max="100"
            required
            defaultValue={80}
          />
        </label>
        <label>
          Minimum correct{" "}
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
          Due (optional, local time) <input type="datetime-local" name="due" />
        </label>
        <details style={{ flexBasis: "100%" }}>
          <summary>Optional solo missions · external sites</summary>
          <p>
            Six built-in games are always available. Select only sites you have
            reviewed for your class. External games open separately after three
            correct answers. They may include ads, community features, downloads
            or mature themes. Students record their own results. Arcade cannot
            control other sites.
          </p>
          {Object.entries(optionalGames).map(([id, title]) => (
            <label style={{ display: "block" }} key={id}>
              <input type="checkbox" name="mission" value={id} /> {title}
            </label>
          ))}
        </details>
        <button disabled={busy}>Assign</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {selected && (
        <>
          <hr />
          <select
            aria-label="Assignments"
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
          <strong>{selected.code}</strong> · <a href={link}>{link}</a>
          <p>
            Goal {selected.goal}% · {selected.minCorrect} correct ·{" "}
            {selected.dueAt && (
              <>Due {new Date(selected.dueAt).toLocaleString()} · </>
            )}{" "}
            {selected.missions?.length ?? 0} optional missions · {rows.length}{" "}
            synced players · Self-reported practice only
          </p>
          <button
            disabled={busy}
            onClick={() => void run(() => open(selected))}
          >
            Refresh progress
          </button>
          <label style={{ marginLeft: 12 }}>
            <input
              type="checkbox"
              checked={ranked}
              onChange={(event) => rank(event.target.checked)}
            />{" "}
            Show class leaderboard by mastery, then accuracy
          </label>
          <table style={{ width: "100%", textAlign: "left" }}>
            <thead>
              <tr>
                <th>Alias</th>
                <th>Correct / attempts</th>
                <th>Mastery</th>
                <th>Last game</th>
                <th>Missions</th>
                <th>Last sync</th>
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
                  <td>{r.missionsDone}</td>
                  <td>{new Date(r.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "Delete assignment and all cloud saves? Offline copies remain on student devices.",
                )
              )
                void run(async () => {
                  await api(path + "/" + selected.code, { method: "DELETE" });
                  await refresh();
                });
            }}
          >
            Delete assignment
          </button>
        </>
      )}
    </details>
  );
}
