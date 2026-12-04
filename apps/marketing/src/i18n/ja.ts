import type { Messages } from "./en";

export const ja: Messages = {
  layout: {
    defaultTitle: "Tempo",
    defaultDescription: "Tempo。ローカルファーストのコーディングエージェント制御プレーン。",
    socialImageAlt:
      "黒い背景に Tempo のロゴと名前。",
    homeLabel: "Tempo ホーム",
    docs: "ドキュメント",
    download: "ダウンロード",
    language: "言語",
    mitLicensed: "MIT ライセンス",
    privacy: "プライバシー",
    security: "セキュリティ",
  },
  home: {
    title: "Tempo | ローカルファーストのコーディングエージェント制御プレーン",
    description: "Tempo。ローカルファーストのコーディングエージェント制御プレーン。",
    heroTitle: ["ローカルファーストの", "コーディングエージェント", "制御プレーン。"],
    heroSub:
      "Claude Code、Codex、Antigravity、OpenCode、Grok Build をひとつの画面からオーケストレーション。サブスクリプションは手持ちのものをそのまま。まるごとフォークも自由です。",
    downloadForMac: "macOS 版をダウンロード",
    downloadForWindows: "Windows 版をダウンロード",
    downloadForLinux: "Linux 版をダウンロード",
    sourceLink: "コードを盗もう（合法的に）",
    harnessTitle: "サブスクは持ち込みで",
    harnessBody:
      "Tempo はトークンの上乗せ販売を行いません。すでにお持ちの認証情報で、Claude Code、Codex、Antigravity、OpenCode、Grok Build をつなぐだけ。Tempo は制御プレーンのみを提供。プランは今のままで。",
    googleSignIn: "Google でサインイン",
    harnessPoints: [
      "キーの再販なし。使用量の上限なし。",
      "スレッドの途中でモデルを切り替え。",
      "対応エージェントは毎週追加。",
    ],
    gitVisualLabel:
      "Tempo の Git ワークフローの図：diff を確認し、変更をコミットしてプッシュし、プルリクエストを作成する。",
    prReady: "準備完了",
    prCommits: "3 コミット",
    viewDiff: "diff を表示",
    openPullRequest: "プルリクエストを作成",
    commitPush: "コミット＆プッシュ",
    gitTitle: "ボタンひとつでコミット、プッシュ、PR 作成。",
    gitBody:
      "エージェントのスレッドはそれぞれ専用のブランチに書き込みます。仕上がったら、ボタンひとつで GitHub に PR を作成。タイトル、本文、変更履歴も自動で生成されます。ターミナルでの面倒な操作は不要です。",
    gitPoints: [
      "PR のタイトルと本文を自動生成",
      "プッシュ前にインラインで diff をレビュー",
      "ドラフト PR、スタック PR、PR の修正",
      "既存の GitHub 認証をそのまま利用",
    ],
    openTitle: "気に入らなければ、フォークすればいい。",
    openPoints: [
      { lead: "UI を変える。", rest: "あらゆる画面を好みのスタイルに。" },
      { lead: "エージェントを追加する。", rest: "独自のツール、モデル、フローを組み込めます。" },
      {
        lead: "自分のビルドを出す。",
        rest: "セルフホストも、自分のアプリとして配布するのも自由です。",
      },
    ],
    forkOnGithub: "GitHub でフォーク",
    browseSource: "ソースを見る",
    ctaTitle: "あなたのエージェントに、ターミナルよりふさわしい場所を。",
    ctaSub:
      "Tempo は無料、ローカルファーストで、高速です。インストールしたら、お使いのハーネスをつなぐだけ。すぐに仕事に取り掛かれます。",
    otherPlatforms: "ほかのプラットフォーム",
  },
  download: {
    title: "Tempo をダウンロード（macOS、Windows、Linux）| Tempo",
    description:
      "Tempo デスクトップアプリ（macOS、Windows、Linux）をダウンロードできます。",
    breadcrumb: "ダウンロード",
    heading: "Tempo をダウンロード",
    channelLabel: "リリースチャンネル",
    stable: "安定版",
    nightly: "Nightly",
    intelNote: "Intel Mac をお使いですか？　{link}。",
    intelLink: "x64 版をダウンロード",
    armNote: "ARM をお使いですか？　arm64 版の {deb} または {appimage} をダウンロード。",
    terminal: "ターミナル",
    fromSource: "コマンドラインサーバーをソースからビルドするには：",
    allBuilds: "すべてのビルド：{link}",
    releasesPage: "GitHub のリリースページ",
    builtAgo: "{age}にビルド",
    releasesFallback: "リリース",
  },
};
