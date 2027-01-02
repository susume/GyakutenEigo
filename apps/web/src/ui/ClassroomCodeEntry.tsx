import { useSiteTranslation } from "./siteTranslation";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useHydrated } from "./useHydrated";

export default function ClassroomCodeEntry({
  onJoin,
}: {
  onJoin: (product: "speaking" | "arcade", code: string) => void;
}) {
  const ja = useSiteTranslation().language === "ja";
  const ready = useHydrated();
  const [error, setError] = useState(false);
  return (
    <form
      className="arc-code"
      onSubmit={(e) => {
        e.preventDefault();
        const field = e.currentTarget.querySelector("input")!;
        const code = field.value
          .normalize("NFKC")
          .replace(/[\s-]/g, "")
          .toUpperCase();
        if (/^[A-F0-9]{10}$/.test(code)) onJoin("arcade", code);
        else if (/^[A-Z0-9]{6}$/.test(code)) onJoin("speaking", code);
        else {
          setError(true);
          field.focus();
        }
      }}
    >
      <label htmlFor="arc-code">
        {ja ? "先生のコードで参加" : "Have a class code?"}
      </label>
      <div>
        <input
          id="arc-code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={ja ? "コードを入力" : "Enter class code"}
          aria-invalid={error}
          aria-describedby="arc-help"
          onChange={() => setError(false)}
        />
        <button type="submit" disabled={!ready}>
          {ja ? "参加" : "Join"} <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>
      <small id="arc-help" role={error ? "alert" : undefined}>
        {error
          ? ja
            ? "アーケードは10文字（0〜9、A〜F）、SpeakCheckは英数字6文字です。"
            : "Use 10 characters (0–9, A–F) for Arcade or 6 letters or numbers for SpeakCheck."
          : ja
            ? "アーケードは10文字、SpeakCheckは6文字"
            : "Arcade · 10 characters   /   SpeakCheck · 6 characters"}
      </small>
    </form>
  );
}
