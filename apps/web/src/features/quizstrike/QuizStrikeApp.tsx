import { useEffect, useState } from "react";
import type { TeacherUser } from "@quizstrike/shared";
import { authApi } from "../../api/client";
import {
  buildTeacherSpeakingPath,
  isTeacherSpeakingRoute,
} from "../../navigation";
import ProductHubHeader from "../../ui/ProductHubHeader";
import { useSiteTranslation } from "../../ui/siteTranslation";
import TeacherWorkspace, {
  type ApiWakeState,
} from "./teacher/TeacherWorkspace";

// The existing study set and SpeakCheck routers share an internal path format.
function teacherUrl(path: string) {
  return buildTeacherSpeakingPath(path).replace(
    /^\/quiz-strike\/teacher(?=\/|$)/,
    "/teacher",
  );
}

export default function App({
  initialPath = "/teacher/home",
}: {
  initialPath?: string;
}) {
  const { t, language } = useSiteTranslation();
  const route = buildTeacherSpeakingPath(initialPath);
  const preview =
    import.meta.env.DEV &&
    isTeacherSpeakingRoute(route) &&
    new URLSearchParams(location.search).get("teacherPreview") === "1";
  const [teacher, setTeacher] = useState<TeacherUser | null>(() =>
    preview
      ? {
          id: "teacher-preview",
          name: "Peter Hoang",
          email: "preview@gyakuteneigo.local",
          role: "teacher",
        }
      : null,
  );
  const [restoring, setRestoring] = useState(
    () => !preview && !!localStorage.getItem("quizstrike_token"),
  );
  const [wake, setWake] = useState<ApiWakeState>("waking");
  const [mode, setMode] = useState<"login" | "signup">(() =>
    new URLSearchParams(location.search).get("auth") === "signup"
      ? "signup"
      : "login",
  );
  function navigate(path: string) {
    const target = new URL(path, location.origin);
    history.pushState(
      null,
      "",
      teacherUrl(target.pathname) + target.search + target.hash,
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  useEffect(() => {
    const path = teacherUrl(route);
    if (location.pathname !== path)
      history.replaceState(null, "", path + location.search + location.hash);
  }, [route]);
  useEffect(() => {
    let cancelled = false;
    void authApi
      .warmUp()
      .then(() => {
        if (!cancelled) setWake("ready");
      })
      .catch(() => {
        if (!cancelled) setWake("slow");
      });
    if (!preview && localStorage.getItem("quizstrike_token")) {
      void authApi
        .me()
        .then((payload) => {
          if (!cancelled) setTeacher((payload as { user: TeacherUser }).user);
        })
        .catch(() => {
          if (!cancelled) localStorage.removeItem("quizstrike_token");
        })
        .finally(() => {
          if (!cancelled) setRestoring(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [preview]);
  return (
    <main id="main-content" className="app-shell" tabIndex={-1}>
      {!teacher && (
        <ProductHubHeader
          active="teacher"
          onLogin={() => setMode("login")}
          onGetStarted={() => setMode("signup")}
        />
      )}
      {restoring ? (
        <p role="status">{t("Opening your teacher workspace")}</p>
      ) : (
        <TeacherWorkspace
          key={mode}
          teacher={teacher}
          apiWakeState={wake}
          initialMode={mode}
          initialPath={route}
          onNavigate={navigate}
          onLogout={() => {
            localStorage.removeItem("quizstrike_token");
            location.assign(language === "ja" ? "/ja/" : "/");
          }}
          onAuthed={(user) => {
            setTeacher(user);
            const saved = sessionStorage.getItem(
              "quizstrike_speaking_teacher_return",
            );
            sessionStorage.removeItem("quizstrike_speaking_teacher_return");
            if (saved && isTeacherSpeakingRoute(saved.split(/[?#]/)[0]))
              navigate(saved);
          }}
        />
      )}
    </main>
  );
}
