import type { Messages } from "./en";

export const ru: Messages = {
  layout: {
    defaultTitle: "Tempo",
    defaultDescription: "Tempo. Локальный пульт управления ИИ-агентами для программирования.",
    socialImageAlt:
      "Логотип и название Tempo на чёрном фоне.",
    homeLabel: "Главная страница Tempo",
    docs: "Документация",
    download: "Скачать",
    language: "Язык",
    mitLicensed: "Лицензия MIT",
    privacy: "Конфиденциальность",
    security: "Безопасность",
  },
  home: {
    title: "Tempo | Локальный пульт управления ИИ-агентами для программирования",
    description: "Tempo. Локальный пульт управления ИИ-агентами для программирования.",
    heroTitle: ["Локальный пульт", "управления", "ИИ-агентами для кода."],
    heroSub:
      "Управляйте Claude Code, Codex, Antigravity, OpenCode и Grok Build из одного окна. Пользуйтесь своей подпиской. Форкайте всё целиком.",
    downloadForMac: "Скачать для macOS",
    downloadForWindows: "Скачать для Windows",
    downloadForLinux: "Скачать для Linux",
    sourceLink: "Украдите наш код (легально)",
    harnessTitle: "Со своей подпиской",
    harnessBody:
      "Tempo не перепродаёт токены. Подключайте Claude Code, Codex, Antigravity, OpenCode или Grok Build с учётными данными, которые у вас уже есть. Мы управляем агентами, тариф остаётся вашим.",
    googleSignIn: "Вход через Google",
    harnessPoints: [
      "Никакой перепродажи ключей. Никаких лимитов.",
      "Меняйте модель прямо посреди треда.",
      "Новые агенты каждую неделю.",
    ],
    gitVisualLabel:
      "Схема работы с Git в Tempo: просмотр диффа, коммит и пуш изменений, создание пул-реквеста.",
    prReady: "Готово",
    prCommits: "3 коммита",
    viewDiff: "Открыть дифф",
    openPullRequest: "Создать пул-реквест",
    commitPush: "Коммит и пуш",
    gitTitle: "Одна кнопка для коммита, пуша и PR.",
    gitBody:
      "Каждый тред агента работает в своей ветке. Когда всё готово, одна кнопка открывает PR на GitHub со сгенерированным заголовком, описанием и списком изменений. Никаких плясок с терминалом.",
    gitPoints: [
      "Автоматические заголовки и описания PR",
      "Просмотр диффа перед пушем",
      "Черновые PR, стеки PR, правки PR",
      "Работает с вашей текущей авторизацией GitHub",
    ],
    openTitle: "Что-то не нравится? Форкните.",
    openPoints: [
      { lead: "Измените интерфейс.", rest: "Перерисуйте каждый экран на свой вкус." },
      { lead: "Добавьте агента.", rest: "Подключите свои инструменты, модели и сценарии." },
      { lead: "Выпустите свою сборку.", rest: "Хостите сами или распространяйте как свою." },
    ],
    forkOnGithub: "Форкнуть на GitHub",
    browseSource: "Исходный код",
    ctaTitle: "Ваши агенты заслуживают лучшего, чем терминал.",
    ctaSub:
      "Tempo бесплатный, локальный и быстрый. Установите его, подключите провайдера, которому уже платите, и агенты сразу возьмутся за дело.",
    otherPlatforms: "Другие платформы",
  },
  download: {
    title: "Скачать Tempo для macOS, Windows и Linux | Tempo",
    description:
      "Скачайте десктопное приложение Tempo для macOS, Windows или Linux.",
    breadcrumb: "Скачать",
    heading: "Скачать Tempo",
    channelLabel: "Канал релизов",
    stable: "Стабильный",
    nightly: "Nightly",
    intelNote: "Mac на Intel? {link}.",
    intelLink: "Скачайте сборку x64",
    armNote: "На ARM? Скачайте {deb} или {appimage} для arm64.",
    terminal: "Терминал",
    fromSource: "Соберите сервер командной строки из исходного кода:",
    allBuilds: "Все сборки на {link}",
    releasesPage: "странице релизов GitHub",
    builtAgo: "Собрано {age}",
    releasesFallback: "Релизы",
  },
};
