// Guest documents (preview webviews, html_render and MCP app iframes) fill the window
// rather than taking the screen; only the app's own elements, such as chat videos, do.
const GUEST_FULLSCREEN_TAGS = new Set(["WEBVIEW", "IFRAME"]);

export const fullscreenTakesScreen = (element: Pick<Element, "tagName"> | null) =>
  element !== null && !GUEST_FULLSCREEN_TAGS.has(element.tagName);
