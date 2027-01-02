import { useSiteTranslation } from "./siteTranslation";
import ProductHubHeader from "./ProductHubHeader";
import ProductHubHomepage from "./ProductHubHomepage";

export default function ProductHubPage() {
  const { t } = useSiteTranslation();
  const navigate = (path: string) => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  };

  return <main id="main-content" className="arc-shell" tabIndex={-1}>
    <a className="hub-skip-link" href="#product-hub-title">{t("Skip to main content")}</a>
    <ProductHubHeader onLogin={() => navigate("/teacher/home")}
      onGetStarted={() => navigate("/teacher/home?auth=signup")} />
    <ProductHubHomepage onNavigate={navigate} />
  </main>;
}
