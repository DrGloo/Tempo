type SharedI18nConfig = {
  formatMessageTree?: (
    tree: unknown,
    options?: {
      locale?: string;
      locales?: string;
      values?: Record<string, unknown>;
      formats?: unknown;
    },
  ) => unknown;
  formatCutoff?: (
    output: string,
    options?: { locale?: string; locales?: string; maxChars?: number },
  ) => string;
};

type GeneralTranslationGlobals = {
  __generaltranslation?: {
    i18n?: {
      i18nConfig?: SharedI18nConfig;
    };
  };
};

/**
 * gt-react writes an I18nConfig into `globalThis.__generaltranslation.i18n`
 * that client-runtime's gt-i18n@2 `mFallback` also reads. That shared config
 * omits `formatMessageTree`, so every English resolve throws. Fill the gap
 * with a source-text formatter until the majors share one package.
 */
export function polyfillSharedI18nFormatters(): void {
  const config = (globalThis as GeneralTranslationGlobals).__generaltranslation?.i18n?.i18nConfig;
  if (!config || typeof config.formatMessageTree === "function") return;

  config.formatMessageTree = (tree, options = {}) => {
    if (typeof tree === "string") return tree;
    if (!Array.isArray(tree)) return String(tree);
    const values = options.values ?? {};
    return tree
      .map((part) => {
        if (typeof part === "string") return part;
        if (Array.isArray(part) && typeof part[0] === "string") {
          const value = values[part[0]];
          return value == null ? "" : String(value);
        }
        return "";
      })
      .join("");
  };

  config.formatCutoff = (output, options = {}) => {
    if (options.maxChars == null || output.length <= options.maxChars) return output;
    return `${output.slice(0, options.maxChars)}…`;
  };
}
