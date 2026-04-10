import { useEffect } from "react";

const BASE_SITE_NAME = "PuntersForecast";
const BASE_URL = "https://www.puntersforecast.com";

function setMeta(name: string, content: string, attr: "name" | "property" = "name") {
  let el = document.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function setCanonical(path: string) {
  let el = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", `${BASE_URL}${path}`);
}

export function usePageMeta(title: string, description: string, path?: string) {
  useEffect(() => {
    const fullTitle = title.includes(BASE_SITE_NAME)
      ? title
      : `${title} — ${BASE_SITE_NAME}`;

    document.title = fullTitle;
    setMeta("description", description);
    setMeta("og:title", fullTitle, "property");
    setMeta("og:description", description, "property");
    setMeta("twitter:title", fullTitle);
    setMeta("twitter:description", description);

    if (path) {
      setMeta("og:url", `${BASE_URL}${path}`, "property");
      setCanonical(path);
    }

    return () => {
      document.title = BASE_SITE_NAME;
    };
  }, [title, description, path]);
}
