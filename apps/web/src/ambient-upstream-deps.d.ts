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
