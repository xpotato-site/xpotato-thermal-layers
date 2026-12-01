import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'src');
const dist = join(root, 'dist');
const files = ['index.html', 'style.css', 'model.mjs', 'app.mjs'];

async function verifyNames(complete) {
  if (!(await lstat(dist)).isDirectory()) throw new Error('dist は通常のディレクトリにしてください。');
  const entries = await readdir(dist, { withFileTypes: true });
  for (const entry of entries) {
    if (!files.includes(entry.name) || !entry.isFile()) throw new Error(`dist に想定外の項目があります: ${entry.name}`);
  }
  if (complete && entries.length !== files.length) throw new Error('dist に必要なファイルが不足しています。');
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20 以降が必要です。');
  const args = process.argv.slice(2);
  const check = args.length === 1 && args[0] === '--check';
  if (args.length && !check) throw new Error('使い方: node scripts/build.mjs [--check]');
  if (!check) {
    await mkdir(dist, { recursive: true });
    await verifyNames(false);
    for (const name of files) await copyFile(join(source, name), join(dist, name));
  }
  await verifyNames(true);
  for (const name of files) {
    const [original, output] = await Promise.all([readFile(join(source, name)), readFile(join(dist, name))]);
    if (!output.equals(original)) throw new Error(`内容が一致しません: ${name}`);
  }
  console.log(check ? '4 ファイルの名前とバイト一致を確認しました。' : 'dist に 4 ファイルを生成して照合しました。');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
