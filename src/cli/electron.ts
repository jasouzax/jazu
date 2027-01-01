/* Compose native Electron launches, including Linux root requirements and optional graphical test displays. */
export function electron_command(executable: string, args: string[], env: NodeJS.ProcessEnv, platform = process.platform, uid = process.geteuid?.()): { executable: string, args: string[] } {
    // Chromium requires this for UID 0, including the GUI's separate local Browser service.
    const electron_args = platform === "linux" && uid === 0 && !args.includes("--no-sandbox") ? ["--no-sandbox", ...args] : args
    return platform === "linux" && env.JAZU_VIRTUAL_DISPLAY === "1" && !env.DISPLAY && !env.WAYLAND_DISPLAY
        ? { executable: "xvfb-run", args: ["-a", "-s", "-screen 0 1440x1000x24", executable, ...electron_args] }
        : { executable, args: electron_args }
}
