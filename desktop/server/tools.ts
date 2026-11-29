import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const IS_WINDOWS = process.platform === 'win32';

export interface ExternalTool {
    command: string;
    prefixArgs: string[];
    version: string;
    path: string;
}

let searchDirs: string[] = [];
let ytDlpInfo: Promise<ExternalTool | null> | null = null;
let ffmpegDirectory: string | null | undefined;

/**
 * Каталоги, где Lumen ищет внешние утилиты раньше PATH.
 * Заполняется из main-процесса: рядом с приложением, в resources/bin
 * упакованной сборки и в пользовательском %LOCALAPPDATA%\Lumen\bin.
 */
export function configureTools(options: { dirs?: Array<string | undefined | null> }): void {
    searchDirs = Array.from(
        new Set(
            (options.dirs ?? [])
                .filter((dir): dir is string => typeof dir === 'string' && dir.length > 0)
                .map((dir) => path.resolve(dir)),
        ),
    );
    ytDlpInfo = null;
    ffmpegDirectory = undefined;
}

function environment(): NodeJS.ProcessEnv {
    return {
        ...process.env,
        // yt-dlp — это Python-приложение. Без этих переменных на Windows
        // кириллица в названиях треков приходит в cp1251 и ломает JSON.
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
        NO_COLOR: '1',
    };
}

function isFile(file: string): boolean {
    try {
        if (!statSync(file).isFile()) {
            return false;
        }
        if (!IS_WINDOWS) {
            accessSync(file, constants.X_OK);
        }
        return true;
    } catch {
        return false;
    }
}

function executableNames(name: string): string[] {
    if (!IS_WINDOWS) {
        return [name];
    }
    const extensions = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD')
        .split(';')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
    const names = new Set<string>([name]);
    if (!extensions.includes(path.extname(name).toLowerCase())) {
        for (const extension of extensions) {
            names.add(`${name}${extension}`);
        }
    }
    return [...names];
}

function searchPath(): string[] {
    const entries = [...searchDirs];
    for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
        if (dir) {
            entries.push(dir);
        }
    }
    return Array.from(new Set(entries.map((dir) => path.resolve(dir))));
}

function findExecutable(name: string): string | null {
    const names = executableNames(name);
    const hasPath = path.isAbsolute(name) || name.includes('/') || name.includes('\\');
    if (hasPath) {
        for (const candidate of names) {
            const resolved = path.resolve(candidate);
            if (isFile(resolved)) {
                return resolved;
            }
        }
        return null;
    }
    for (const dir of searchPath()) {
        for (const candidate of names) {
            const full = path.join(dir, candidate);
            if (isFile(full)) {
                return full;
            }
        }
    }
    return null;
}

async function probe(command: string, prefixArgs: string[], versionArgs: string[], timeoutMs: number): Promise<string | null> {
    try {
        const { stdout } = await execFileAsync(command, [...prefixArgs, ...versionArgs], {
            timeout: timeoutMs,
            windowsHide: true,
            env: environment(),
            maxBuffer: 4 * 1024 * 1024,
        });
        const version = stdout
            .split(/\r?\n/)
            .map((line) => line.trim())
            .find((line) => line.length > 0);
        return version ?? 'unknown';
    } catch {
        return null;
    }
}

function ytDlpCandidates(): Array<{ command: string; prefixArgs: string[] }> {
    const candidates: Array<{ command: string; prefixArgs: string[] }> = [];
    const override = process.env.LUMEN_YTDLP?.trim();
    if (override) {
        candidates.push({ command: override, prefixArgs: [] });
    }
    const direct = findExecutable('yt-dlp');
    if (direct) {
        candidates.push({ command: direct, prefixArgs: [] });
    }
    // Запасной вариант: установленный через pip модуль yt_dlp.
    const pythonNames = IS_WINDOWS ? ['python', 'python3', 'py'] : ['python3', 'python'];
    for (const name of pythonNames) {
        const python = findExecutable(name);
        if (python) {
            candidates.push({ command: python, prefixArgs: ['-m', 'yt_dlp'] });
        }
    }
    return candidates;
}

async function resolveYtDlpInfo(): Promise<ExternalTool | null> {
    if (!ytDlpInfo) {
        ytDlpInfo = (async () => {
            const deadline = Date.now() + 20_000;
            for (const candidate of ytDlpCandidates()) {
                const remaining = deadline - Date.now();
                if (remaining <= 0) break;
                const version = await probe(candidate.command, candidate.prefixArgs, ['--version'], remaining);
                if (version) {
                    return {
                        ...candidate,
                        version,
                        path: candidate.command,
                    };
                }
            }
            return null;
        })();
    }
    return ytDlpInfo;
}

/** Версия yt-dlp или null, если утилита недоступна. */
export async function detectYtDlp(): Promise<string | null> {
    const info = await resolveYtDlpInfo();
    return info?.version ?? null;
}

/** Готовая команда запуска yt-dlp (с python-фолбэком, если нужно). */
export async function resolveYtDlp(): Promise<ExternalTool | null> {
    return resolveYtDlpInfo();
}

/** Каталог с ffmpeg.exe/ffmpeg для yt-dlp или null. */
export function ffmpegLocation(): string | null {
    if (ffmpegDirectory === undefined) {
        const found = findExecutable(IS_WINDOWS ? 'ffmpeg.exe' : 'ffmpeg');
        ffmpegDirectory = found ? path.dirname(found) : null;
    }
    return ffmpegDirectory;
}

/** Общие аргументы yt-dlp: подсказываем ему, где лежит ffmpeg. */
export function ytDlpCommonArgs(): string[] {
    const directory = ffmpegLocation();
    return directory ? ['--ffmpeg-location', directory] : [];
}

export function ytDlpSpawnOptions(): {
    env: NodeJS.ProcessEnv;
    windowsHide: boolean;
} {
    return { env: environment(), windowsHide: true };
}
