import type { Messages } from "./en";

export const ko: Messages = {
  layout: {
    defaultTitle: "Tempo",
    defaultDescription: "Tempo. 코딩 에이전트를 위한 로컬 우선 컨트롤 플레인.",
    socialImageAlt:
      "검은 배경 위의 Tempo 로고와 이름.",
    homeLabel: "Tempo 홈",
    docs: "문서",
    download: "다운로드",
    language: "언어",
    mitLicensed: "MIT 라이선스",
    privacy: "개인정보처리방침",
    security: "보안",
  },
  home: {
    title: "Tempo | 코딩 에이전트를 위한 로컬 우선 컨트롤 플레인",
    description: "Tempo. 코딩 에이전트를 위한 로컬 우선 컨트롤 플레인.",
    heroTitle: ["코딩 에이전트를 위한", "로컬 우선", "컨트롤 플레인."],
    heroSub:
      "Claude Code, Codex, Antigravity, OpenCode, Grok Build를 한 화면에서 오케스트레이션하세요. 구독은 쓰던 그대로. 통째로 포크하세요.",
    downloadForMac: "macOS용 다운로드",
    downloadForWindows: "Windows용 다운로드",
    downloadForLinux: "Linux용 다운로드",
    sourceLink: "코드 훔쳐 가기(합법적으로)",
    harnessTitle: "쓰던 구독 그대로",
    harnessBody:
      "Tempo는 토큰을 재판매하지 않습니다. 이미 쓰고 있는 계정으로 Claude Code, Codex, Antigravity, OpenCode, Grok Build를 연결하세요. 오케스트레이션은 저희가, 요금제는 그대로.",
    googleSignIn: "Google 로그인",
    harnessPoints: [
      "키 재판매 없음. 사용량 한도 없음.",
      "스레드 도중 모델 전환.",
      "매주 새 에이전트 추가.",
    ],
    gitVisualLabel:
      "Tempo Git 워크플로 그림: diff를 검토하고, 변경 사항을 커밋 및 푸시하고, 풀 리퀘스트를 엽니다.",
    prReady: "준비됨",
    prCommits: "커밋 3개",
    viewDiff: "diff 보기",
    openPullRequest: "풀 리퀘스트 열기",
    commitPush: "커밋 & 푸시",
    gitTitle: "버튼 하나로 커밋, 푸시, PR까지.",
    gitBody:
      "에이전트 스레드마다 별도 브랜치에서 작업합니다. 결과가 마음에 들면 버튼 하나로 GitHub에 PR이 열리고, 제목과 본문, 변경 로그까지 자동으로 생성됩니다. 터미널에서 씨름할 필요가 없습니다.",
    gitPoints: [
      "PR 제목과 본문 자동 생성",
      "푸시 전에 인라인 diff 리뷰",
      "드래프트 PR, 스택 PR, PR 수정",
      "기존 GitHub 인증 그대로 사용",
    ],
    openTitle: "마음에 안 들면 포크하세요.",
    openPoints: [
      { lead: "UI를 바꾸세요.", rest: "모든 화면을 취향대로 꾸밀 수 있습니다." },
      { lead: "에이전트를 추가하세요.", rest: "나만의 도구, 모델, 워크플로를 연결하세요." },
      { lead: "나만의 빌드를 만드세요.", rest: "직접 호스팅하거나 내 이름으로 배포하세요." },
    ],
    forkOnGithub: "GitHub에서 포크",
    browseSource: "소스 보기",
    ctaTitle: "에이전트에게 터미널보다 나은 작업 공간을.",
    ctaSub:
      "Tempo는 무료이고, 로컬 우선이며, 빠릅니다. 설치하고 이미 쓰고 있는 에이전트를 연결하면 바로 일을 시작합니다.",
    otherPlatforms: "다른 플랫폼",
  },
  download: {
    title: "macOS, Windows, Linux용 Tempo 다운로드 | Tempo",
    description:
      "macOS, Windows, Linux용 Tempo 데스크톱 앱을 다운로드하세요.",
    breadcrumb: "다운로드",
    heading: "Tempo 다운로드",
    channelLabel: "릴리스 채널",
    stable: "안정판",
    nightly: "Nightly",
    intelNote: "Intel Mac을 쓰시나요? {link}.",
    intelLink: "x64 빌드 다운로드",
    armNote: "ARM을 쓰시나요? arm64 {deb} 또는 {appimage}를 다운로드하세요.",
    terminal: "터미널",
    fromSource: "소스에서 명령줄 서버를 빌드하려면:",
    allBuilds: "모든 빌드: {link}",
    releasesPage: "GitHub 릴리스 페이지",
    builtAgo: "{age} 빌드됨",
    releasesFallback: "릴리스",
  },
};
