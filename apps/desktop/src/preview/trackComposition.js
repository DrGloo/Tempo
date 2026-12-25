(() => {
  const finish = () => {
    globalThis.__tempoPreviewComposition?.resolve();
    delete globalThis.__tempoPreviewComposition;
  };
  document.addEventListener(
    "compositionstart",
    () => {
      finish();
      globalThis.__tempoPreviewComposition = Promise.withResolvers();
    },
    true,
  );
  document.addEventListener("compositionend", finish, true);
  document.addEventListener("blur", finish, true);
})();
