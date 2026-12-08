declare module "@noble/ciphers/aes.js" {
  // Typecheck-only shim: office encryption is not wired in this sync tree yet.
  export function cbc(...args: any[]): any;
  export function ecb(...args: any[]): any;
}

declare module "parse5" {
  export const defaultTreeAdapter: any;
  export function parse(html: string, options?: any): any;
  export type DefaultTreeAdapterMap = { node: any };
}

declare module "speech-rule-engine/mjs/common/system.js" {
  export function setupEngine(options: Record<string, unknown>): Promise<void>;
  export function engineReady(): Promise<void>;
  export function toSpeech(mathml: string): string;
}

declare module "speech-rule-engine/mjs/common/engine.js" {
  export class Engine {
    static getInstance(): Engine;
    setCustomLoader(loader: (name: string) => Promise<string>): void;
  }
}

declare module "speech-rule-engine/lib/mathmaps/base.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/de.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/en.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/es.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/fr.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/ko.json?url" {
  const url: string;
  export default url;
}
declare module "speech-rule-engine/lib/mathmaps/sv.json?url" {
  const url: string;
  export default url;
}
