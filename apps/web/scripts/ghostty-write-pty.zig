// Keep the import name stable under -O ReleaseSmall (otherwise Zig may emit
// a shortened form such as `t3_write_pty`). apps/web runtime accepts both.
extern "env" fn tempo_write_pty(terminal: u32, userdata: u32, data: u32, len: u32) callconv(.c) void;

export fn ghostty_write_pty(terminal: u32, userdata: u32, data: u32, len: u32) callconv(.c) void {
    tempo_write_pty(terminal, userdata, data, len);
}
