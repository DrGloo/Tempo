import type { Messages } from "./en";

export const ptBR: Messages = {
  layout: {
    defaultTitle: "Tempo",
    defaultDescription: "Tempo. O painel de controle open source para agentes de programação.",
    socialImageAlt:
      "O logotipo e o nome do Tempo em fundo preto.",
    homeLabel: "Página inicial do Tempo",
    download: "Baixar",
    language: "Idioma",
    mitLicensed: "Licença MIT",
    privacy: "Privacidade",
    security: "Segurança",
  },
  home: {
    title: "Tempo | O painel de controle open source para agentes de programação",
    description: "Tempo. O painel de controle open source para agentes de programação.",
    heroTitle: ["O painel de controle", "open source para", "agentes de código."],
    heroSub:
      "Orquestre Claude Code, Codex, Antigravity, OpenCode, Cursor e Grok em um só lugar. Use a sua própria assinatura. Faça um fork do projeto inteiro.",
    downloadForMac: "Baixar para macOS",
    downloadForWindows: "Baixar para Windows",
    downloadForLinux: "Baixar para Linux",
    sourceLink: "Roube nosso código (legalmente)",
    harnessTitle: "Traga sua própria assinatura",
    harnessBody:
      "O Tempo não revende tokens. Conecte Claude Code, Codex, Antigravity, OpenCode, Cursor ou Grok com as credenciais que você já tem. Nós orquestramos, você mantém seu plano.",
    googleSignIn: "Login com Google",
    harnessPoints: [
      "Sem revenda de chaves. Sem limite de cota.",
      "Troque de modelo no meio da thread.",
      "Novos agentes toda semana.",
    ],
    gitVisualLabel:
      "Ilustração do fluxo de Git no Tempo: revisar um diff, fazer commit e push das alterações e abrir um pull request.",
    prReady: "Pronto",
    prCommits: "3 commits",
    viewDiff: "Ver diff",
    openPullRequest: "Abrir pull request",
    commitPush: "Commit e push",
    gitTitle: "Um botão para fazer commit, push e abrir um PR.",
    gitBody:
      "Cada thread de agente escreve no seu próprio branch. Quando estiver bom, um botão abre o PR no GitHub com título, descrição e changelog gerados. Sem malabarismo no terminal.",
    gitPoints: [
      "Títulos e descrições de PR gerados automaticamente",
      "Revisão do diff inline antes do push",
      "PRs em rascunho, stacks de PRs e atualização de PRs",
      "Funciona com a sua autenticação atual do GitHub",
    ],
    openTitle: "Se não gostar de algo, faça um fork.",
    openPoints: [
      { lead: "Mude a interface.", rest: "Redesenhe cada tela do seu jeito." },
      { lead: "Adicione um agente.", rest: "Integre suas próprias ferramentas, modelos e fluxos." },
      {
        lead: "Lance sua própria versão.",
        rest: "Hospede por conta própria ou distribua como sua.",
      },
    ],
    forkOnGithub: "Fazer fork no GitHub",
    browseSource: "Ver o código",
    ctaTitle: "Seus agentes merecem mais do que um terminal.",
    ctaSub:
      "O Tempo é gratuito, open source e rápido. Instale, conecte o provedor que você já paga para usar e coloque seus agentes para trabalhar.",
    otherPlatforms: "Outras plataformas",
  },
  download: {
    title: "Baixe o Tempo para macOS, Windows e Linux | Tempo",
    description:
      "Baixe o app de desktop do Tempo para macOS, Windows ou Linux.",
    breadcrumb: "Baixar",
    heading: "Baixar o Tempo",
    channelLabel: "Canal de versões",
    stable: "Estável",
    nightly: "Nightly",
    intelNote: "Tem um Mac com Intel? {link}.",
    intelLink: "Baixe a versão x64",
    armNote: "Usa ARM? Baixe o {deb} ou o {appimage} para arm64.",
    terminal: "Terminal",
    fromSource: "Compile o servidor de linha de comando a partir do código-fonte:",
    allBuilds: "Todas as versões estão na {link}",
    releasesPage: "página de releases do GitHub",
    builtAgo: "Compilado {age}",
    releasesFallback: "Versões",
  },
};
