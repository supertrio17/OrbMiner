(() => {
  "use strict";
  const language = document.documentElement.lang === "ru" ? "ru" : "en";
  const metadataPath = language === "ru" ? "../release.json" : "release.json";
  const setAll = (selector,value,attribute) => {
    if (!value) return;
    document.querySelectorAll(selector).forEach((element) => {
      if (attribute) element.setAttribute(attribute,value);
      else element.textContent = value;
    });
  };
  const formatDate = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(language === "ru" ? "ru-RU" : "en-US",{year:"numeric",month:"short",day:"numeric"}).format(date);
  };
  fetch(metadataPath,{cache:"no-store"})
    .then((response) => { if (!response.ok) throw new Error("Release metadata unavailable"); return response.json(); })
    .then((release) => {
      if (!release || !release.tag_name || !release.html_url) throw new Error("Invalid release metadata");
      setAll("[data-latest-version]",release.tag_name);
      setAll("[data-release-link]",release.html_url,"href");
      setAll("[data-installer-link]",release.installer_url || release.html_url,"href");
      setAll("[data-download-label]",language === "ru" ? "Скачать " + release.tag_name : "Download " + release.tag_name);
      const published = formatDate(release.published_at);
      if (published) setAll("[data-release-date]",language === "ru" ? "Опубликовано " + published : "Published " + published);
    })
    .catch(() => {
      // Static fallback labels and official /releases/latest links remain usable.
    });
})();
