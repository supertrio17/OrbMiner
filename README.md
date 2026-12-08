<div align="center">

<img src="docs/social-preview.svg" alt="OrbMiner — Your quests. Your queue. Your control." width="100%">

<p><strong>A focused Windows companion for Discord Quests and Orb rewards.</strong><br>
Organize the queue, monitor the session, and stay in control of updates.</p>

<p>
  <a href="https://github.com/supertrio17/OrbMiner/releases/latest"><strong>⬇ Download OrbMiner</strong></a>
  &nbsp;·&nbsp;
  <a href="https://supertrio17.github.io/OrbMiner/">Project website</a>
  &nbsp;·&nbsp;
  <a href="https://supertrio17.github.io/OrbMiner/discord-quests/">Discord Quests guide</a>
  &nbsp;·&nbsp;
  <a href="https://supertrio17.github.io/OrbMiner/discord-orbs/">Discord Orbs guide</a>
  &nbsp;·&nbsp;
  <a href="SECURITY.md">Security notes</a>
  &nbsp;·&nbsp;
  <a href="README.ru.md">Русская версия</a>
</p>

<p>
  <a href="https://github.com/supertrio17/OrbMiner/releases/latest"><img src="https://img.shields.io/github/v/release/supertrio17/OrbMiner?display_name=tag&style=for-the-badge&color=F5A623" alt="Latest release"></a>
  <a href="https://github.com/supertrio17/OrbMiner/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/supertrio17/OrbMiner/ci.yml?branch=main&label=CI&style=for-the-badge" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/supertrio17/OrbMiner?style=for-the-badge" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-2878D0?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 10 and 11">
</p>

</div>

---

## At a glance

| | |
|---|---|
| **Platform** | Windows 10 / 11 · x64 |
| **Application** | Electron desktop app |
| **Installation** | Per-user NSIS installer |
| **Release channel** | GitHub Releases |
| **License** | MIT |
| **Maintainer** | [supertrio17](https://github.com/supertrio17) |

OrbMiner is an independent continuation inspired by the original **OrbSniper** project created by [synaps_ss](https://github.com/syntaxixr). It is maintained separately and is not an official release by the original author.

## See OrbMiner in action

The screenshots below are captured from the current application.

<table>
  <tr>
    <td width="33%" align="center">
      <a href="docs/OrbMiner1.png"><img src="docs/OrbMiner1.png" alt="OrbMiner quest queue with an eligible quest and Orb reward prioritization" width="100%"></a>
      <strong>01 · Reward priorities</strong><br>
      <sub>Choose eligible quests and prioritize Orb rewards.</sub>
    </td>
    <td width="33%" align="center">
      <a href="docs/OrbMiner2.png"><img src="docs/OrbMiner2.png" alt="OrbMiner completion dialog with completed quests and a manual reward claim" width="100%"></a>
      <strong>02 · Completion summary</strong><br>
      <sub>Review completed quests and rewards that need manual claiming.</sub>
    </td>
    <td width="33%" align="center">
      <a href="docs/OrbMiner3.png"><img src="docs/OrbMiner3.png" alt="OrbMiner completed session showing 100 percent progress and activity log" width="100%"></a>
      <strong>03 · Session complete</strong><br>
      <sub>See the final progress, account details and activity history.</sub>
    </td>
  </tr>
</table>

## What it does

| Capability | Details |
|---|---|
| **Quest queue** | View active quests, their task type, status, duration and Orb reward in one place. |
| **Reward-aware ordering** | Prioritize higher Orb rewards, exclude quests without Orb rewards, and keep manual queue positions when you want your own order. |
| **Automatic quest handling** | The worker checks for new quests every 20 seconds and processes supported task types. It accepts eligible quests and attempts to claim completed rewards where Discord allows it. |
| **Live session view** | Follow the current quest, progress, elapsed time, estimated time remaining and readable activity messages. |
| **Account information** | Refresh account details and Orb balance during the worker cycle when the installed Discord client exposes that information. |
| **Diagnostics** | Filter activity messages, distinguish successes and errors, and copy or clear the log. |
| **Windows integration** | Optional sign-in startup, automatic worker start, and minimize-to-tray behavior. |
| **Appearance** | Choose the available system, dark or light appearance. |
| **Verified updates** | Check GitHub Releases, review the available update, and install it only when you choose. The installer is checked against its SHA-256 sidecar before replacement. |

> **A note about quest completion:** Discord controls its own quest validation and reward delivery. Some tasks may require real activity, and some rewards may still need to be claimed manually. OrbMiner cannot guarantee that every quest or claim will succeed.

## Download and install

1. Open the [latest OrbMiner release](https://github.com/supertrio17/OrbMiner/releases/latest).
2. Download the **OrbMiner-Setup** x64 installer.
3. Run the installer. A normal per-user installation does not require administrator rights.

OrbMiner installs to:

- **Application:** `%LOCALAPPDATA%\Programs\OrbMiner`
- **Settings and logs:** `%APPDATA%\OrbMiner`

Settings and app data are stored separately from the program files, so updating the application does not require creating a second portable copy.

### Upgrading from the old v1.8.8 installation

The old v1.8.8 release used a machine-wide installation under Program Files. Starting with v1.8.12, the installer detects that legacy copy and runs its original uninstaller with Windows elevation. Windows may show a one-time UAC prompt to remove the protected old installation and its all-users shortcuts.

If approval is cancelled or removal fails, the update stops rather than leaving two runnable installations behind. Once the legacy copy is removed, future per-user updates remain quiet and do not need another elevation prompt.

## Using the app

### Main controls

| Control | What it does |
|---|---|
| **Start** | Runs the pre-flight checks, connects to the installed Discord desktop client and starts the worker. |
| **Stop** | Stops the worker without closing Discord. |
| **Skip** | Moves past the current quest. |
| **Fix and restart** | Attempts to repair the Discord connection and restart the worker. |
| **Quest queue** | Configure quest eligibility, Orb reward filters and queue order. |
| **Settings** | Configure Windows startup, automatic worker start, tray behavior and appearance. |
| **Download & install** | Downloads a selected update, verifies its SHA-256 checksum and replaces the installed version. |

### Queue preferences

Open **Quest queue** to manage the tasks the worker may process:

- **Only accept quests that pay Orbs** — exclude quests without an Orb reward.
- **Prioritize higher Orb rewards** — order eligible quests by reward value.
- **Include / exclude** — keep an individual quest in or out of the worker queue.
- **Move earlier / later** — adjust the manual order. Your manual positions take priority over automatic reward ordering.

Completed and claimed quests are removed from the active queue. If Discord does not hand over a reward automatically, the app reports that it may need manual claiming.

### Windows and appearance settings

- **Run when Windows starts** — open OrbMiner when you sign in.
- **Start farming automatically** — start the worker after sign-in; enabling this also enables Windows startup.
- **Minimize to the system tray** — hide the window while the worker continues running. Choose **Quit** from the tray menu to stop and close the app.
- **Appearance** — use the system, dark or light theme.

For OrbMiner to launch Discord with its debugging port before Discord starts by itself, disable Discord's own entry under **Task Manager → Startup apps**. If Discord is already running without the debugging port, OrbMiner leaves it running rather than force-closing it.

## Updates

OrbMiner checks for a newer published release shortly after startup and then every six hours. The check only notifies you; it does not install an update without your action.

When you select **Download & install**, OrbMiner:

1. Downloads the release installer and its `.sha256` checksum file.
2. Verifies the installer against the published SHA-256 value.
3. Closes the running app and waits for its process to exit.
4. Updates the existing per-user installation.
5. Reopens OrbMiner after the update.

The updater is designed to replace the current installation rather than leave another executable or startup entry behind.

## Build from source

### Requirements

- Windows 10 or Windows 11 (x64)
- Node.js 20 or newer
- npm
- Discord desktop installed and signed in

### Get the code

```bash
git clone https://github.com/supertrio17/OrbMiner.git
cd OrbMiner
npm ci
npm start
```

### Tests and build

Run the automated test suite:

```bash
npm test
```

Build the Windows installers:

```bash
npm run dist
```

The NSIS installer is written to `dist/OrbMiner-Setup-<version>.exe`, where the version comes from `package.json`. To create an unpacked development build instead:

```bash
npm run dist:dir
```

## Security and account safety

OrbMiner does **not** ask you to copy or paste a Discord token. It launches your installed Discord desktop client with a debugging port bound to localhost and injects the quest logic into that client.

**The local debugging port is security-sensitive.** While Discord is running with the port open, other programs running under your Windows account can connect to it and control the active Discord session — potentially including access to session data. The port is bound to `127.0.0.1`, so it is not exposed directly to other machines on your network, but localhost is not a security boundary against other software running on your PC.

For the full explanation, including how to close the port and revert the Discord setting, read **[SECURITY.md](SECURITY.md)** before use.

Automating Discord Quest activity may conflict with Discord's terms or policies and may put your account at risk. Discord controls quest validation and rewards. Use OrbMiner only after considering those risks.

## FAQ

<details>
  <summary><strong>Why does my Orb balance sometimes show a dash?</strong></summary>
  <p>Some Discord client builds do not expose the balance store or API response consistently. OrbMiner retries on the next refresh cycle when the data is unavailable.</p>
</details>

<details>
  <summary><strong>Why did a completed quest disappear from the queue?</strong></summary>
  <p>The queue is an active-work list. Completed and claimed quests are removed so it stays focused on remaining tasks. If a reward still needs to be claimed manually, OrbMiner reports it in the session summary or activity log.</p>
</details>

<details>
  <summary><strong>Does OrbMiner guarantee every quest will finish?</strong></summary>
  <p>No. Quest requirements and reward validation are controlled by Discord. Some tasks require activity the app cannot reproduce, and some rewards may require a manual claim.</p>
</details>

<details>
  <summary><strong>Does OrbMiner update without asking?</strong></summary>
  <p>No. It checks for releases automatically, but you choose when to download and install. The installer checksum is verified before the existing installation is replaced.</p>
</details>

<details>
  <summary><strong>Does OrbMiner need my Discord token?</strong></summary>
  <p>You do not need to copy or paste a token into the app. OrbMiner connects to your installed Discord client through a local debugging port. Read the <a href="SECURITY.md">security notes</a> to understand the implications of that connection.</p>
</details>

## Credits

OrbMiner is maintained by **[supertrio17](https://github.com/supertrio17)**.

This project is an independent continuation inspired by the original **[OrbSniper](https://github.com/syntaxixr)** project created by **synaps_ss**. The original project is credited as the inspiration and foundation; OrbMiner is maintained independently and is not an official release by the original author.

## License and disclaimer

OrbMiner is free and open source under the [MIT License](LICENSE).

OrbMiner is not affiliated with, endorsed by, or an official product of Discord Inc. Automated quest activity may violate Discord's terms or policies and may put your account at risk. Use the app at your own discretion.

---

<div align="center">

**OrbMiner** · Your quests. Your queue. Your control.

[Website](https://supertrio17.github.io/OrbMiner/) · [Latest release](https://github.com/supertrio17/OrbMiner/releases/latest) · [Report an issue](https://github.com/supertrio17/OrbMiner/issues)

</div>
