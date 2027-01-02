import { Gamepad2, Menu, X } from "lucide-react";
import { useState } from "react";
import { publicPagePath } from "../seo/publicPages";
import "./product-hub.css";
import "./arcade-home.css";
import { useSiteTranslation } from "./siteTranslation";
import SiteLanguagePicker from "./SiteLanguagePicker";

type ProductHubHeaderProps = {
  onLogin: () => void;
  onGetStarted: () => void;
  active?: "speaking" | "quiz" | "teacher" | "about";
};

export default function ProductHubHeader({
  onLogin,
  onGetStarted,
  active,
}: ProductHubHeaderProps) {
  const { language } = useSiteTranslation();
  const ja = language === "ja";
  const [open, setOpen] = useState(false);
  return (
    <header className="arc-header" lang={language}>
      <div className="arc-wrap">
        <a className="arc-brand" href={publicPagePath("/", language)}>
          <Gamepad2 aria-hidden="true" />
          Gyakuten<span>Eigo</span>
        </a>
        <nav
          aria-label={ja ? "メインメニュー" : "Main navigation"}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              e.currentTarget.querySelector("button")?.focus();
            }
          }}
        >
          <button
            type="button"
            className="arc-menu"
            aria-label={ja ? "メニュー" : "Menu"}
            aria-expanded={open}
            aria-controls="arc-links"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          <div id="arc-links" data-open={open} onClick={() => setOpen(false)}>
            <a href="/arcade/">{ja ? "アーケード" : "Arcade"}</a>
            <a
              aria-current={active === "speaking" ? "page" : undefined}
              href={publicPagePath("/speak", language)}
            >
              SpeakCheck
            </a>
            <a
              aria-current={active === "about" ? "page" : undefined}
              href={publicPagePath("/about", language)}
            >
              {ja ? "講師紹介" : "About"}
            </a>
            <button type="button" className="arc-login" onClick={onLogin}>
              {ja ? "先生ログイン" : "Teacher login"}
            </button>
            <button
              type="button"
              className="arc-register"
              onClick={onGetStarted}
            >
              {ja ? "先生の新規登録" : "Create teacher account"}
            </button>
          </div>
        </nav>
        <SiteLanguagePicker />
      </div>
    </header>
  );
}
