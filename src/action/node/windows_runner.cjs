/* Scheduled-task supervisor. Control credentials stay in the per-user ACL-protected state directory. */
const fs = require('node:fs'), path = require('node:path'), net = require('node:net'), crypto = require('node:crypto'), { spawn, execFile } = require('node:child_process');
const state = __dirname, control = path.join(state, 'control.json');
let runtimeLog;
const report = message => runtimeLog === undefined ? console.error(message) : fs.writeSync(runtimeLog, message + '\n');
async function call(operation) {
    if (!fs.existsSync(control)) return false;
    const info = JSON.parse(fs.readFileSync(control, 'utf8'));
    return new Promise((resolve, reject) => {
        const socket = net.connect(info.pipe), timer = setTimeout(() => { socket.destroy(); reject(Error('Node control timed out')); }, operation === 'stop' ? 30000 : 5000);
        socket.on('connect', () => socket.write(JSON.stringify({ token: info.token, operation }) + '\n'));
        socket.on('data', bytes => { clearTimeout(timer); resolve(bytes.toString() === 'ok'); socket.destroy(); });
        socket.on('error', error => { clearTimeout(timer); if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) resolve(false); else reject(error); });
    });
}
async function main() {
    const operation = process.argv[2];
    if (operation) { const active = await call(operation); if (operation === 'status') console.log(JSON.stringify({ active })); return; }
    runtimeLog = fs.openSync(path.join(state, 'node.log'), 'a', 0o600);
    const lock = path.join(state, 'runner.lock');
    if (fs.existsSync(lock)) {
        const pid = Number(fs.readFileSync(lock, 'utf8'));
        if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Invalid supervisor lock');
        let alive = true; try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') alive = false; else throw error; }
        if (alive) throw Error('Node supervisor is already running');
        fs.unlinkSync(lock);
    }
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
    process.once('exit', () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.unlinkSync(lock); } catch {} });
    const runtime = JSON.parse(fs.readFileSync(path.join(state, 'runtime.json'), 'utf8'));
    const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\jazu-' + crypto.createHash('sha256').update(state).digest('hex').slice(0,32) : path.join(state, 'control.sock');
    const token = crypto.randomBytes(32).toString('hex'), children = [];
    let stopping = false;
    const kill = child => new Promise(resolve => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        if (process.platform === 'win32') execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
        else { child.once('exit', resolve); child.kill('SIGTERM'); }
    });
    async function stop(code) {
        if (stopping) return; stopping = true;
        await Promise.all(children.map(kill));
        try { fs.unlinkSync(control); } catch {}
        server.close(); process.exitCode = code;
    }
    const server = net.createServer({ allowHalfOpen: true }, socket => {
        let input = '';
        socket.setTimeout(2000, () => socket.destroy());
        socket.on('data', bytes => {
            input += bytes; if (input.length > 1024) { socket.destroy(); return; }
            if (!input.endsWith('\n')) return;
            let request; try { request = JSON.parse(input); } catch { socket.destroy(); return; }
            if (request.token !== token) { socket.destroy(); return; }
            socket.setTimeout(0);
            if (request.operation === 'stop') void stop(0).then(() => socket.end('ok'));
            else socket.end('ok');
        });
        socket.on('error', () => {});
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(pipe, resolve); });
    fs.writeFileSync(control, JSON.stringify({ pipe, token }), { mode: 0o600 });
    function launch(executable, args, env) {
        const child = spawn(executable, args, { cwd: runtime.root, env, windowsHide: true, stdio: ['ignore', runtimeLog, runtimeLog] }); children.push(child);
        child.on('error', () => { report('Cannot launch node component'); void stop(1); });
        child.on('exit', () => { if (!stopping) void stop(1); });
    }
    const env = { ...process.env }; delete env.NODE_OPTIONS; delete env.JAZU_PROCESS_WORKER; delete env.ELECTRON_RUN_AS_NODE;
    launch(runtime.executable, runtime.args, env);
    if (fs.existsSync(path.join(state, 'tunnel-token'))) launch(runtime.cloudflared, ['tunnel', '--no-autoupdate', 'run', '--token-file', path.join(state, 'tunnel-token')], Object.fromEntries(Object.entries(env).filter(([key]) => ['PATH','PATHEXT','SYSTEMROOT','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP'].includes(key.toUpperCase()))));
    process.once('SIGTERM', () => void stop(0)); process.once('SIGINT', () => void stop(0));
}
main().catch(() => { report('Windows node supervisor failed'); process.exitCode = 1; });
