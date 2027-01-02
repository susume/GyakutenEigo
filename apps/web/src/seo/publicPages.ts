import { normalizeRoutePath } from "../navigation";
import type { SiteLanguage } from "../ui/siteLanguage";

export const siteOrigin = "https://gyakuteneigo.com";
export const siteName = "GyakutenEigo";
export const defaultTitle = "GyakutenEigo · English classroom tools";
export const publicLanguages = ["en", "ja"] as const;

const pages = {
  "/": {
    en: {
      title: "GyakutenEigo | English games and speaking practice",
      description: "Play five English games with sample questions or join your teacher’s Arcade unit. Practise reading aloud and conversation with SpeakCheck."
    },
    ja: {
      title: "英語ゲームとスピーキング練習 | GyakutenEigo",
      description: "5つのゲームで英語のクイズに挑戦。先生のコードで参加したり、サンプル問題で遊んだりできます。SpeakCheckで音読や英会話も練習できます。"
    },
    image: "/arcade/island.webp"
  },
  "/speak": {
    en: {
      title: "SpeakCheck | Classroom English speaking assessment",
      description: "Set a classroom English speaking task and rubric. Students join with a code and practise with an AI conversation partner. Teachers review the evidence and results."
    },
    ja: {
      title: "SpeakCheck | 授業で使える英語スピーキングテスト・評価",
      description: "先生が英語のスピーキング課題と評価基準を設定。生徒はコードで参加し、AIの会話相手と練習できます。先生は生徒の発話や評価結果を確認できます。"
    },
    image: "/assets/speaking/performance-teacher.png"
  },
  "/about": {
    en: {
      title: "About Peter Hoang | English Teacher in Osaka | GyakutenEigo",
      description: "Meet Peter Hoang, an Australian English teacher based in Osaka, Japan. Read about his teaching experience, classroom tools and approach to English lessons."
    },
    ja: {
      title: "講師紹介・大阪の英語講師 Peter Hoang | GyakutenEigo",
      description: "大阪を拠点とするオーストラリア出身の英語講師Peter Hoang（ピーター・ホアング）の指導経験、英語授業ツール、レッスンの方針をご紹介します。"
    },
    image: "/assets/peter-hoang-headshot.png"
  },
  "/private-lessons": {
    en: {
      title: "Private English Lessons in Sakai and Online | GyakutenEigo",
      description: "One-to-one English lessons with Peter Hoang in Nakamozu, Sakai, Osaka or online. Practise conversation, prepare for Eiken, or get help with school English."
    },
    ja: {
      title: "堺市・中百舌鳥のマンツーマン英会話・英検対策 | GyakutenEigo",
      description: "大阪府堺市・中百舌鳥（なかもず）またはオンラインで、Peter Hoangによるマンツーマン英語レッスン。英会話、英検対策、学校英語、スピーチを学べます。"
    },
    image: "/assets/peter-hoang-headshot.png"
  }
};

export type PublicRoute = keyof typeof pages;
export type PublicPage = { route: PublicRoute; language: SiteLanguage };
export const publicRoutes = Object.keys(pages) as PublicRoute[];

export function getPublicPage(pathname: string): PublicPage | undefined {
  const path = normalizeRoutePath(pathname.replace(/\/index\.html$/u, "/"));
  const language = path === "/ja" || path.startsWith("/ja/") ? "ja" : "en";
  const route = language === "ja" ? path.slice(3) || "/" : path;
  if (Object.hasOwn(pages, route)) return { route: route as PublicRoute, language };
}

export function publicPagePath(route: PublicRoute, language: SiteLanguage): string {
  const path = route === "/" ? "/" : `${route}/`;
  return language === "ja" ? `/ja${path}` : path;
}

export function publicPageUrl(route: PublicRoute, language: SiteLanguage): string {
  return `${siteOrigin}${publicPagePath(route, language)}`;
}

export function appRoute(pathname: string): string {
  return getPublicPage(pathname)?.route ?? normalizeRoutePath(pathname);
}

export function publicPageMetadata({ route, language }: PublicPage) {
  return { ...pages[route][language], image: `${siteOrigin}${pages[route].image}` };
}
