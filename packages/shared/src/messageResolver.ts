/** gt-i18n 1.x and 2.x resolvers (web/mobile still on gt-react* → 1.x). */
export type MessageResolver = {
  bivarianceHack(message: any, values?: any): any;
}["bivarianceHack"];
