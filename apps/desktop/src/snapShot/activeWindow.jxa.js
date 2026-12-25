ObjC.import("CoreGraphics");
ObjC.import("AppKit");
// oxlint-disable-next-line no-unused-vars -- osascript calls run as the script entry point.
function run() {
  const app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  if (app.isNil()) return "";
  const pid = app.processIdentifier;
  const appName = String(app.localizedName.js || "");
  let ownerName = appName;
  const list = $.CGWindowListCopyWindowInfo(
    $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements,
    $.kCGNullWindowID,
  );
  $.CFMakeCollectable(list);
  const count = $.CFArrayGetCount(list);
  const windows = [];
  for (let i = 0; i < count; i++) {
    const w = ObjC.castRefToObject($.CFArrayGetValueAtIndex(list, i));
    if (w.objectForKey("kCGWindowLayer").js !== 0) continue;
    const windowPid = w.objectForKey("kCGWindowOwnerPID").js;
    const windowOwnerName = String(ObjC.unwrap(w.objectForKey("kCGWindowOwnerName")) || "");
    // Nested apps such as Device Hub can be frontmost while NSWorkspace reports PID -1.
    if (pid > 0 ? windowPid !== pid : !appName || windowOwnerName !== appName) continue;
    if (!ownerName) ownerName = windowOwnerName;
    const b = ObjC.deepUnwrap(w.objectForKey("kCGWindowBounds"));
    windows.push({
      id: w.objectForKey("kCGWindowNumber").js,
      processId: windowPid,
      title: String(ObjC.unwrap(w.objectForKey("kCGWindowName")) || ""),
      bounds: { x: b.X, y: b.Y, width: b.Width, height: b.Height },
      alpha: w.objectForKey("kCGWindowAlpha").js,
      ownerPid: windowPid,
      ownerName: windowOwnerName,
    });
  }
  return JSON.stringify({
    owner: {
      name: ownerName,
      processId: pid,
      path: String(app.bundleURL.path.js || ""),
      bundleId: String(app.bundleIdentifier.js || ""),
    },
    windows,
  });
}
