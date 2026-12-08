<div align="center">

<img src="docs/logo.svg" alt="OrbMiner" width="820">

**English** · [Русский](README.ru.md) · [Project website](https://supertrio17.github.io/OrbMiner/)

# OrbMiner
### Discord Quest and Orbs companion for Windows

OrbMiner is an independent Windows companion inspired by the original OrbSniper project. It works with your installed Discord desktop client and provides a queue manager, automatic quest handling, account balance refresh, and update notifications.

[![License](https://img.shields.io/badge/license-MIT-ffab1a?style=flat-square)](LICENSE) [![Platform](https://img.shields.io/badge/platform-Windows-4493f8?style=flat-square)](#requirements) [![Electron](https://img.shields.io/badge/Electron-44-47848F?style=flat-square&logo=electron&logoColor=white)](#)

[**Download OrbMiner**](https://github.com/supertrio17/OrbMiner/releases/latest) · [Features](#features) · [Settings](#settings) · [FAQ](#faq)

</div>

---

[🌐 **OrbMiner project website**](https://supertrio17.github.io/OrbMiner/) · [Download latest release](https://github.com/supertrio17/OrbMiner/releases/latest)

## Screenshots

<table>
<tr>
<td width="50%">
<img src="docs/screenshot-working.png" alt="OrbMiner running">
<p align="center"><b>Running</b><br>Quest progress, account details and activity log</p>
</td>
<td width="50%">
<img src="docs/screenshot-finish.png" alt="OrbMiner finished">
<p align="center"><b>Finished</b><br>Summary of completed quests and any manual reward claims</p>
</td>
</tr>
</table>

## Features

- **Quest scanning:** checks Discord for new quests every 20 seconds while the worker is running.
- **Automatic quest handling:** supports the quest task types implemented in the engine, accepts eligible quests and attempts to claim completed rewards.
- **Orb-aware queue:** displays Orb rewards, can prioritize higher-paying quests, and can exclude quests without Orb rewards.
- **Manual queue controls:** include/exclude quests and move them earlier or later in the preferred order.
- **Active queue cleanup:** completed and claimed quests are removed from the active queue. A reward Discord does not grant automatically is reported for manual collection.
- **Account refresh:** refreshes the Discord account information and Orb balance on the same 20-second cycle when the Discord client/API provides the data.
- **Progress display:** current quest, percentage, elapsed time and estimated time remaining.
- **Diagnostics:** readable logs with filters, copy and clear controls.
- **Windows startup:** optionally launch OrbMiner when you sign in and start farming automatically.
- **System tray:** optionally minimize the window to the tray while the worker keeps running.
- **Themes:** dark and light appearance.
- **GitHub updates:** checks for a newer published installer shortly after startup and every six hours. Click **Download & install** to download it, verify its SHA-256 checksum, and replace the currently installed version.

## Requirements

- Windows 10/11
- Discord desktop app installed and signed in
- Node.js 20+ to run from source

## Install

Download the latest **OrbMiner-Setup** installer from [GitHub Releases](https://github.com/supertrio17/OrbMiner/releases/latest) and run it. OrbMiner installs for the current Windows user under `%LOCALAPPDATA%\\Programs\\OrbMiner`. Administrator rights are not required. Settings, logs and Chromium session data stay together in `%APPDATA%\\OrbMiner`.

### Moving from an older installation

The installer removes an older per-user OrbMiner installation, clears legacy OrbSniper/OrbMiner startup entries and Startup-folder shortcuts, and migrates settings from previous Roaming/LocalAppData profiles. The 1.8.8 machine-wide installation under Program Files cannot be removed silently by a standard user, so the first 1.8.9 update leaves those protected files in place. OrbMiner replaces its Windows login startup entry with the new per-user executable, and the installer creates new current-user shortcuts. The old all-users Program Files shortcut still points to the protected 1.8.8 copy until that legacy installation is removed; removing it through Windows Installed apps may require administrator approval. Use the new current-user shortcut after the update. Future updates install quietly in the per-user folder without a UAC prompt or visible command window.

## Run from source

```bash
git clone https://github.com/supertrio17/OrbMiner.git
cd OrbMiner
npm install
npm start
```

Run the automated checks:

```bash
npm test
```

Build the Windows packages:

```bash
npm run dist
```

The installer is `dist\\OrbMiner-Setup-1.8.1.exe`. A development-only unpacked build can be produced with `npm run dist:dir`.

## Controls

| Control | Action |
|---|---|
| **Start** | Runs pre-flight checks, connects to Discord and starts the quest worker |
| **Stop** | Stops the worker without closing Discord |
| **Skip** | Moves past the current quest |
| **Fix and restart** | Attempts to repair the Discord connection and restart the worker |
| **Quest queue** | Configure which quests are eligible and their order |
| **Settings** | Configure startup, auto-farming, tray mode and appearance |
| **Download & install update** | Downloads the installer, verifies its SHA-256 and upgrades the installed copy |

## Settings

### Quest queue

Open **Quest queue** to see active quests, their game/task type, duration, status and Orb reward.

- **Only accept quests that pay Orbs:** excludes quests without an Orb reward.
- **Prioritize higher Orb rewards:** sorts quests by reward unless a manual queue position overrides it.
- **Include/exclude:** use the checkbox beside a quest to keep it out of the worker queue.
- **Move earlier/later:** use the arrows to adjust the manual queue order.
- Completed and claimed quests are removed from this active list automatically. Completed rewards that still need attention are shown in the run summary/log.

### General settings

- **Run when Windows starts:** starts OrbMiner when you sign in.
- **Start farming automatically:** starts the worker after Windows sign-in. This setting also enables Windows startup.
- **Minimize to the system tray:** hides the window instead of exiting; use **Quit** in the tray menu to stop and close the app.
- **Appearance:** choose dark or light theme.

To let OrbMiner start Discord with the debugging port before Discord starts itself, disable Discord's own entry under **Task Manager → Startup apps**. If Discord is already running without a debugging port, OrbMiner leaves it untouched rather than force-closing it.

### Account balance and update checks

While the worker is running, account information and the Orb balance are refreshed every 20 seconds where supported by the installed Discord client. The updater checks GitHub Releases shortly after launch and every six hours. When a complete release is available, click **Download & install**. OrbMiner downloads the NSIS installer and its SHA-256 sidecar, verifies the checksum, closes the running app, waits for its process to exit, and quietly upgrades the per-user installation without a UAC prompt or visible console. Settings and Windows startup preferences are preserved; a second portable app copy is not created.

## FAQ

**Why does the Orb balance sometimes show a dash?**

Some Discord client builds do not expose the balance store/API response consistently. OrbMiner retries on the next refresh cycle.

**Why does a completed quest disappear from the queue?**

The queue is an active-work list. Completed and claimed quests are removed to keep it focused on tasks that remain to be processed. A failed reward claim is still reported in the activity log/summary.

**Why can a quest remain stuck?**

Discord may validate certain quest types on its own servers or require activity that the client cannot simulate. Review the log and any manual-claim notices.

**Does OrbMiner silently update itself?**

It only checks automatically; you choose when to start the update. After you click **Download & install**, OrbMiner verifies the installer, closes, updates in the background without a command window or UAC prompt, and reopens automatically.

**Does OrbMiner need my Discord token?**

OrbMiner does not ask you to copy or paste a token. It connects to your installed Discord client through a local debugging port. See [SECURITY.md](SECURITY.md) for important information about the risk of leaving that port open.

## Credits

**OrbMiner - [supertrio17](https://github.com/supertrio17)**.

This is an independent continuation inspired by the original **OrbSniper** project created by **[synaps_ss](https://github.com/syntaxixr)**. The original project provided the foundation and inspiration for this independent continuation; its author is credited here and in the website's **How it works** section. OrbMiner is not an official release by the original author.

## Licence and disclaimer

Free and open source under the [MIT licence](LICENSE). Preserve the original licence and copyright notices when redistributing.

OrbMiner is not affiliated with or endorsed by Discord Inc. Automated quest activity may violate Discord's terms or policies and may put your account at risk. Use the software at your own discretion.

---

**MIT** · OrbMiner - supertrio17 · Inspired by synaps_ss · [Русская версия](README.ru.md)
