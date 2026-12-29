/** Local Git command port. Real objects/index/refs use the installed library and the process's permission-aware VFS. */
import type { program } from "../kernel/types.ts"
import { git_filesystem } from "../fs/git.ts"
import { load_git_tools } from "../fs/git_runtime.ts"
export function create_git_program(load: () => Promise<typeof import("isomorphic-git")> = async () => (await load_git_tools()).git): program {
    return async p => {
        try {
            const git = await load(), args = p.argv.slice(1)
            let dir = p.cwd
            if (args[0] === "-C") { args.shift(); const target = args.shift(); if (!target) throw new Error("-C requires a directory"); dir = target.startsWith("/") ? target : `${dir.replace(/\/$/, "")}/${target}` }
            const command = args.shift(), fs = git_filesystem(p.fs, "/", true, p.signal), base = { fs, dir }
            p.signal.throwIfAborted()
            if (!command || command === "--help" || command === "help") {
                p.stdout.write("Local Git: init, status, add, commit -m MESSAGE, log, branch [NAME], checkout NAME, config KEY [VALUE]. Remote transport and other commands are unsupported.\n"); return 0
            }
            if (["init", "log"].includes(command) && args.length) throw new Error(`Unsupported options for git ${command}`)
            if (command === "init") await git.init({ ...base, defaultBranch: "main" })
            else if (command === "status") {
                if (args.length && (args.length !== 1 || args[0] !== "--short")) throw new Error("Usage: git status [--short]")
                for (const [file, head, work, stage] of await git.statusMatrix(base)) if (head !== work || work !== stage) p.stdout.write(`${head === 0 ? "?" : work === 0 ? "D" : "M"}${head !== stage ? "+" : " "} ${file}\n`)
            } else if (command === "add") {
                if (!args.length || args.some(arg => arg.startsWith("-"))) throw new Error("Usage: git add PATH...")
                const paths = args.includes(".") ? (await git.statusMatrix(base)).map(row => row[0]) : args
                for (const filepath of paths) {
                    p.signal.throwIfAborted()
                    if (await p.fs.stat(`${dir.replace(/\/$/, "")}/${filepath}`)) await git.add({ ...base, filepath })
                    else await git.remove({ ...base, filepath })
                }
            } else if (command === "commit") {
                if (args.length !== 2 || args[0] !== "-m" || !args[1]) throw new Error("Usage: git commit -m MESSAGE")
                const name = p.env.GIT_AUTHOR_NAME || await git.getConfig({ ...base, path: "user.name" }), email = p.env.GIT_AUTHOR_EMAIL || await git.getConfig({ ...base, path: "user.email" })
                if (typeof name !== "string" || typeof email !== "string" || !name || !email) throw new Error("Set user.name and user.email with git config before committing")
                p.stdout.write(await git.commit({ ...base, message: args[1], author: { name, email } }) + "\n")
            } else if (command === "log") {
                for (const entry of await git.log({ ...base, depth: 100 })) p.stdout.write(`${entry.oid} ${entry.commit.message.trim()}\n`)
            } else if (command === "config") {
                if (!args[0] || args.length > 2) throw new Error("Usage: git config KEY [VALUE]")
                if (args.length === 2) await git.setConfig({ ...base, path: args[0], value: args[1] })
                else p.stdout.write(String(await git.getConfig({ ...base, path: args[0] }) ?? "") + "\n")
            } else if (command === "branch") {
                if (args.length > 1) throw new Error("Usage: git branch [NAME]")
                if (args[0]) await git.branch({ ...base, ref: args[0] })
                else p.stdout.write((await git.listBranches(base)).join("\n") + "\n")
            } else if (command === "checkout") {
                if (args.length !== 1) throw new Error("Usage: git checkout NAME")
                await git.checkout({ ...base, ref: args[0] })
            } else throw new Error(`Unsupported Git command: ${command}`)
            return 0
        } catch (error) { p.stderr.write(`git: ${error instanceof Error ? error.message : String(error)}\n`); return 1 }
    }
}
export const git_program = create_git_program()
