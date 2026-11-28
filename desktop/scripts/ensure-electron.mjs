import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Electron 45 скачивает бинарник лениво при первом require('electron').
// На сетях, где GitHub Releases отдаёт файлы медленно или рвёт соединение,
// yarn install проходит успешно, а приложение падает при первом запуске.
// Поэтому после установки пробуем скачать бинарник сразу и, если GitHub
// недоступен, повторяем через зеркало npmmirror.

const electronDir = path.join('node_modules', 'electron');
const installScript = path.join(electronDir, 'install.js');
const executable = path.join(
    electronDir,
    'dist',
    process.platform === 'win32'
        ? 'electron.exe'
        : process.platform === 'darwin'
          ? 'Electron.app/Contents/MacOS/Electron'
          : 'electron',
);

if (existsSync(executable)) {
    process.exit(0);
}
if (!existsSync(installScript)) {
    process.exit(0);
}

const attempts = [
    { name: 'GitHub', env: {} },
    { name: 'npmmirror', env: { ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/' } },
];

for (const attempt of attempts) {
    console.log(`Lumen: скачиваем Electron через ${attempt.name}…`);
    const result = spawnSync(process.execPath, [installScript], {
        stdio: 'inherit',
        env: { ...process.env, ...attempt.env },
    });
    if (result.status === 0 && existsSync(executable)) {
        process.exit(0);
    }
}

console.error(
    'Lumen: не удалось скачать Electron. Проверьте сеть или задайте ELECTRON_MIRROR и выполните: node node_modules/electron/install.js',
);
process.exit(1);
