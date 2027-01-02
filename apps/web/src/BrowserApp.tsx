import { useSiteTranslation } from "./ui/siteTranslation";
import { lazy, Suspense, useEffect, useState } from "react";
import { modeForRoute, normalizeRoutePath } from "./navigation";
import { renderPageHead } from "./seo/pageHead";
import { appRoute, defaultTitle, getPublicPage, publicPageMetadata } from "./seo/publicPages";

const TeacherApp = lazy(() => import("./QuizStrikeAppEntry"));
const NetworkDiagnosticsPage = lazy(() => import("./features/quizstrike/NetworkDiagnosticsPage"));
const SpeakingPracticeApp = lazy(() => import("./features/speaking/SpeakingPracticeApp"));
const ProductHubPage = lazy(() => import("./ui/ProductHubPage"));
const AboutPage = lazy(() => import("./ui/AboutPage"));
const PrivateLessonsPage = lazy(() => import("./ui/PrivateLessonsPage"));
const ModernizationLab = import.meta.env.DEV ? lazy(() => import("./game/ModernizationLab")) : null;
const AthleticsCourseLab = import.meta.env.DEV ? lazy(() => import("./game/AthleticsCourseLab")) : null;

export default function BrowserApp({ initialPath }: { initialPath?: string }) {
  const { t } = useSiteTranslation();
  const loadingFallback = (
    <section className="app-loading-screen" aria-live="polite">
      <div className="panel form-panel"><p>{t("Loading GyakutenEigo…")}</p></div>
    </section>
  );
  const [pathname, setPathname] = useState(() => normalizeRoutePath(initialPath ?? window.location.pathname));
  const route = appRoute(pathname).replace(/^\/teacher(?=\/|$)/, "/quiz-strike/teacher");
  const teacher = modeForRoute(route) === "teacher";

  useEffect(() => {
    const page = getPublicPage(pathname);
    if (page) document.title = publicPageMetadata(page).title;
    else if (teacher) document.title = t("Teacher Dashboard · GyakutenEigo");
    else if (pathname.startsWith("/speak/")) document.title = t("Speaking Tasks · GyakutenEigo");
    else document.title = t(defaultTitle);

    document.head.querySelectorAll("[data-page-seo]").forEach((tag) => tag.remove());
    document.head.insertAdjacentHTML("beforeend", renderPageHead(page));
  }, [pathname, teacher, t]);

  useEffect(() => {
    const handlePopState = () => setPathname(normalizeRoutePath(window.location.pathname));
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  if (route === "/") return <Suspense fallback={<section className="app-loading-screen" role="status"><p>{t("Loading GyakutenEigo…")}</p></section>}><ProductHubPage /></Suspense>;
  if (route === "/about") return <Suspense fallback={<section className="app-loading-screen" role="status"><p>{t("Loading / 読み込み中…")}</p></section>}><AboutPage /></Suspense>;
  if (route === "/private-lessons") return <Suspense fallback={<section className="app-loading-screen" role="status"><p>{t("Loading / 読み込み中…")}</p></section>}><PrivateLessonsPage /></Suspense>;
  if (route === "/modernization-lab" && ModernizationLab) return <Suspense fallback={loadingFallback}><ModernizationLab /></Suspense>;
  if (route === "/athletics-lab" && AthleticsCourseLab) return <Suspense fallback={loadingFallback}><AthleticsCourseLab /></Suspense>;
  if (teacher) {
    return <Suspense fallback={<section className="app-loading-screen" aria-live="polite"><div className="panel form-panel"><p>{t("Loading teacher workspace…")}</p></div></section>}><TeacherApp initialPath={route} /></Suspense>;
  }
  if (route === "/speak" || route.startsWith("/speak/")) {
    return <Suspense fallback={<section className="app-loading-screen" aria-live="polite"><div className="panel form-panel"><p>{t("Loading Speaking Practice…")}</p></div></section>}><SpeakingPracticeApp initialPath={route} /></Suspense>;
  }
  if (route === "/check" || route === "/diagnostics") {
    return <Suspense fallback={loadingFallback}><NetworkDiagnosticsPage /></Suspense>;
  }

  const retired = /^\/(?:ja\/)?(?:quiz-strike|join|game|tournament-study)(?:\/|$)/.test(route);
  return <Redirect destination={retired ? "/arcade/" : "/"} />;
}

function Redirect({destination}:{destination:string}) {
  useEffect(()=>window.location.replace(destination),[destination]);
  return <a href={destination}>GyakutenEigo</a>;
}
