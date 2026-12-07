# Security

## What this app touches

OrbMiner launches your installed Discord with a remote debugging port on localhost and injects quest logic into it. It also writes one flag to Discord's own `settings.json` to allow that.

It does **not** read, store or transmit your Discord token. Every API call is made by Discord itself from your own session.

Network activity: one request to `discord.com` during the pre-flight check to confirm you're online, plus the GitHub Releases API check used to look for published OrbMiner updates. The update request contains no Discord information and is not telemetry; no Discord token or account data is sent to GitHub.

## What the debugging port means for you

This is the part that deserves plain language, because "we never read your token" is true but not the whole story.

While Discord runs with a debugging port open, **any program running under your Windows account can connect to that port** and drive your Discord client with full access — including reading your token. OrbMiner does not do this, but the door it opens is not OrbMiner-specific. The port only listens on `127.0.0.1`, so nothing outside your machine can reach it, and a normal desktop with no malware on it is not at risk. On a shared or already-compromised machine, it is a real exposure.

Two practical consequences:

- **The port stays open until Discord is restarted.** Closing OrbMiner does not close it. If you want it shut immediately, close Discord and open it again normally.
- **The `DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING` flag stays in Discord's settings** after OrbMiner is gone. The original file is backed up next to it as `settings.json.orbsniper.bak`, and a settings file that cannot be parsed is left untouched instead of being overwritten. To undo the flag, set it to `false` or delete the line.

OrbMiner is installed per-user into one stable location under `%LOCALAPPDATA%\\Programs\\OrbMiner`. Updates use the same NSIS application identity and installation location, so each new version replaces the existing files instead of leaving another portable executable that can auto-start. The installer removes legacy `OrbSniper` and `OrbMiner` startup registrations, then the app creates one startup entry for the installed executable. Settings are kept in `%APPDATA%\\OrbMiner`; preferences and the remembered Discord port are migrated from older profile folders on first launch.

The port is no longer hardcoded to `9222`: if that one is busy, the app picks a free port in the `9222–9260` range instead of failing.

## Reporting a vulnerability

Found something that could harm users? Please **don't** open a public issue.

Please report vulnerabilities through [GitHub Security Advisories](https://github.com/supertrio17/OrbSniper/security/advisories/new) rather than posting exploit details in a public issue. Include reproduction steps and impact.

## Verifying what you downloaded

Every release lists the SHA-256 of the `.exe` on its page. Check it before running:

```powershell
Get-FileHash .\OrbMiner-Setup-1.8.0.exe -Algorithm SHA256
```

If the hash doesn't match the one on the release page, don't run the file — and tell the author.

## Dependencies

`npm audit` runs in CI against the complete dependency tree. High- or critical-severity findings fail the audit job and must be resolved before publishing.

The shipped Electron runtime was moved from 33 (out of support since 2025) to 44.

## Supported versions

Only the latest release gets fixes.

| Version | Supported |
|---|---|
| 1.8.x | yes |
| older | no |
