(() => {
  "use strict";

  // GitHub's latest published stable release is the single source of truth.
  const apiUrl = "https://api.github.com/repos/supertrio17/OrbMiner/releases/latest";
  const fallbackReleasePage = "https://github.com/supertrio17/OrbMiner/releases/latest";
  const versionNodes = document.querySelectorAll("[data-latest-version]");
  const installerLinks = document.querySelectorAll("[data-latest-installer-link]");

  const normalizeTag = (tag) => {
    if (typeof tag !== "string" || !/^v?\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(tag.trim())) return null;
    return tag.trim().startsWith("v") ? tag.trim() : `v${tag.trim()}`;
  };

  fetch(apiUrl, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store"
  })
    .then((response) => {
      if (!response.ok) throw new Error(`GitHub release lookup failed: ${response.status}`);
      return response.json();
    })
    .then((release) => {
      const version = normalizeTag(release?.tag_name);
      if (!version) throw new Error("GitHub returned an invalid release tag");

      versionNodes.forEach((node) => {
        node.textContent = version;
        node.setAttribute("aria-label", `Latest stable release ${version}`);
      });

      const releasePage = typeof release.html_url === "string" &&
        release.html_url.startsWith("https://github.com/supertrio17/OrbMiner/releases/tag/")
        ? release.html_url
        : fallbackReleasePage;

      const installer = Array.isArray(release.assets)
        ? release.assets.find((asset) =>
            typeof asset.name === "string" &&
            /^OrbMiner-Setup-.*\\.exe$/i.test(asset.name) &&
            typeof asset.browser_download_url === "string" &&
            asset.browser_download_url.startsWith("https://github.com/supertrio17/OrbMiner/releases/download/")
          )
        : null;

      installerLinks.forEach((link) => {
        link.href = installer?.browser_download_url || releasePage;
        link.setAttribute("aria-label", `Download OrbMiner ${version} for Windows`);
      });

      document.documentElement.dataset.latestRelease = version;
    })
    .catch(() => {
      // Keep the version baked into the HTML and the /releases/latest fallback links.
    });
})();