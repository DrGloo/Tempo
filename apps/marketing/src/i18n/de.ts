import type { Messages } from "./en";

export const de: Messages = {
  layout: {
    defaultTitle: "Tempo",
    defaultDescription: "Tempo. Die Open-Source-Steuerzentrale für Coding-Agenten.",
    socialImageAlt:
      "Logo und Name von Tempo auf schwarzem Hintergrund.",
    homeLabel: "Startseite von Tempo",
    download: "Download",
    language: "Sprache",
    mitLicensed: "MIT-lizenziert",
    privacy: "Datenschutz",
    security: "Sicherheit",
  },
  home: {
    title: "Tempo | Die Open-Source-Steuerzentrale für Coding-Agenten",
    description: "Tempo. Die Open-Source-Steuerzentrale für Coding-Agenten.",
    heroTitle: ["Die Open-Source-", "Steuerzentrale", "für Coding-Agenten."],
    heroSub:
      "Steuere Claude Code, Codex, Antigravity, OpenCode, Cursor und Grok von einer Oberfläche aus. Nutze dein eigenes Abo. Forke das ganze Ding.",
    downloadForMac: "Für macOS herunterladen",
    downloadForWindows: "Für Windows herunterladen",
    downloadForLinux: "Für Linux herunterladen",
    sourceLink: "Klau unseren Code (legal)",
    harnessTitle: "Bring dein eigenes Abo mit",
    harnessBody:
      "Tempo verkauft keine Tokens weiter. Verbinde Claude Code, Codex, Antigravity, OpenCode, Cursor oder Grok mit den Zugangsdaten, die du schon hast. Wir orchestrieren sie, du behältst dein Abo.",
    googleSignIn: "Google-Anmeldung",
    harnessPoints: [
      "Keine weiterverkauften Keys. Keine Kontingentgrenzen.",
      "Modell mitten im Thread wechseln.",
      "Jede Woche neue Agenten.",
    ],
    gitVisualLabel:
      "Illustration des Git-Workflows in Tempo: Diff prüfen, Änderungen committen und pushen, Pull Request öffnen.",
    prReady: "Bereit",
    prCommits: "3 Commits",
    viewDiff: "Diff ansehen",
    openPullRequest: "Pull Request öffnen",
    commitPush: "Commit & Push",
    gitTitle: "Ein Klick für Commit, Push und PR.",
    gitBody:
      "Jeder Agenten-Thread schreibt in seinen eigenen Branch. Wenn alles passt, öffnet ein Klick den PR auf GitHub, mit generiertem Titel, Beschreibung und Changelog. Kein Terminal-Gefrickel nötig.",
    gitPoints: [
      "Automatisch generierte PR-Titel und -Beschreibungen",
      "Inline-Diff-Review vor dem Push",
      "Draft-PRs, gestapelte PRs, PRs nachbessern",
      "Funktioniert mit deinem bestehenden GitHub-Login",
    ],
    openTitle: "Wenn dir etwas nicht gefällt, forke es.",
    openPoints: [
      { lead: "Ändere die UI.", rest: "Gestalte jede Oberfläche nach deinem Geschmack." },
      { lead: "Füge einen Agenten hinzu.", rest: "Binde eigene Tools, Modelle und Abläufe ein." },
      {
        lead: "Veröffentliche deinen eigenen Build.",
        rest: "Hoste ihn selbst oder vertreibe ihn als deinen eigenen.",
      },
    ],
    forkOnGithub: "Auf GitHub forken",
    browseSource: "Quellcode ansehen",
    ctaTitle: "Deine Agenten verdienen Besseres als ein Terminal.",
    ctaSub:
      "Tempo ist kostenlos, Open Source und schnell. Installier es, verbinde die Agenten, für die du schon zahlst, und lass sie direkt loslegen.",
    otherPlatforms: "Andere Plattformen",
  },
  download: {
    title: "Tempo für macOS, Windows und Linux herunterladen | Tempo",
    description:
      "Lade die Desktop-App von Tempo für macOS, Windows oder Linux herunter.",
    breadcrumb: "Download",
    heading: "Tempo herunterladen",
    channelLabel: "Release-Kanal",
    stable: "Stable",
    nightly: "Nightly",
    intelNote: "Mac mit Intel-Chip? {link}.",
    intelLink: "Lade den x64-Build herunter",
    armNote: "Auf ARM? Lade das {deb} oder {appimage} für arm64 herunter.",
    terminal: "Terminal",
    fromSource: "Den Kommandozeilen-Server aus dem Quellcode bauen:",
    allBuilds: "Alle Builds findest du auf der {link}",
    releasesPage: "GitHub-Releases-Seite",
    builtAgo: "Erstellt {age}",
    releasesFallback: "Releases",
  },
};
