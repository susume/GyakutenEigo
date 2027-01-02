import { useSiteTranslation } from "./siteTranslation";
import { ArrowRight, Gamepad2, GraduationCap, Mic, Play } from "lucide-react";
import { useEffect } from "react";
import { publicPagePath } from "../seo/publicPages";
import ClassroomCodeEntry from "./ClassroomCodeEntry";
import "./arcade-home.css";

const games = [
  ["grove", "Glow Grove", "Survival", "サバイバル"],
  ["fort", "Orchard Guard", "Tower defence", "タワーディフェンス"],
  ["bistro", "Pudding Street", "Café management", "カフェ経営"],
  ["prism", "Prism Drop", "Puzzle battle", "パズルバトル"],
  ["jet", "Skywatch 88", "Arcade shooter", "シューティング"],
  ["pond", "Pond Hop", "River crossing", "川わたり"],
];
export default function ProductHubHomepage({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  useEffect(() => {
    document.body.dataset.site = "product-hub";
    return () => {
      if (document.body.dataset.site === "product-hub")
        delete document.body.dataset.site;
    };
  }, []);
  return (
    <>
      <section className="arc-wrap arc-hero" lang={language}>
        <div>
          <h1 id="product-hub-title">
            {ja ? "ゲームで" : "Play games."}
            <br />
            <em>{ja ? "英語を学ぼう！" : "Learn English."}</em>
          </h1>
          <p>
            {ja
              ? "好きなゲームを選んで、自分のペースで英語のクイズに挑戦しよう。"
              : "Pick a game and practise English with quick questions as you play."}
          </p>
          <ClassroomCodeEntry
            onJoin={(product, code) =>
              product === "speaking"
                ? onNavigate("/speak/join/" + code)
                : window.location.assign("/arcade/?unit=" + code)
            }
          />
          <a className="arc-try" href="#games">
            <Play size={17} fill="currentColor" aria-hidden="true" />
            {ja ? "3分間の体験版を試す" : "Try the 3-minute demo"}
          </a>
        </div>
        <img
          src="/arcade/island.webp"
          alt=""
          fetchPriority="high"
          width="1440"
          height="960"
        />
      </section>
      <section className="arc-games" id="games" aria-labelledby="arc-title">
        <div className="arc-wrap">
          <h2 id="arc-title">
            <Gamepad2 aria-hidden="true" />
            {ja ? "ゲームを選ぼう" : "Choose your game"}
          </h2>
          <p>
            {ja
              ? "このブラウザで一度だけ、全ゲーム合わせて3分間体験できます。授業では先生のコードで参加してください。"
              : "One 3-minute demo per browser, shared across all six games. Use a class code for full play."}
          </p>
          <div className="arc-grid">
            {games.map(([id, title, genre, japanese]) => (
              <a key={id} href={"/arcade/?demo=1&game=" + id}>
                <img
                  width="720"
                  height="480"
                  src={"/arcade/" + id + ".webp"}
                  alt=""
                />
                <strong>{title}</strong>
                <span>{ja ? japanese : genre}</span>
                <Play aria-hidden="true" fill="currentColor" />
              </a>
            ))}
          </div>
        </div>
      </section>
      <div className="arc-wrap arc-tools">
        <section>
          <Mic aria-hidden="true" />
          <h2>SpeakCheck</h2>
          <p>
            {ja
              ? "先生から届いた課題を開いて、音読や英会話に挑戦しよう。"
              : "Open your teacher’s speaking task to read aloud or practise a conversation."}
          </p>
          <a href={publicPagePath("/speak", language)}>
            {ja ? "SpeakCheckを開く" : "Open SpeakCheck"} <ArrowRight />
          </a>
        </section>
        <section>
          <GraduationCap aria-hidden="true" />
          <h2>{ja ? "先生の方へ" : "For teachers"}</h2>
          <p>
            {ja
              ? "学習セットを選んで、クラスにコードを共有。生徒は好きなゲームで同じ問題に取り組めます。"
              : "Assign one study set and share a code. Everyone practises the same questions in the game they choose."}
          </p>
          <a href="/teacher/home">
            {ja ? "先生ログイン" : "Teacher login"} <ArrowRight />
          </a>
          <a href="/teacher/home?auth=signup">
            {ja ? "新規登録" : "Create account"}
          </a>
        </section>
      </div>
      <footer className="arc-wrap arc-footer">
        <strong>GyakutenEigo</strong>
        <a href={publicPagePath("/about", language)}>
          {ja ? "講師紹介" : "About"}
        </a>
        <a href={publicPagePath("/private-lessons", language)}>
          {ja ? "個人レッスン" : "Private English lessons"}
        </a>
      </footer>
    </>
  );
}
