import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.resolve(root, '../aleumet-ai-github-upload');
if (fs.existsSync(target) && fs.readdirSync(target).length && !process.argv.includes('--resume')) throw new Error('Upload folder already exists. Preserve it or choose a new name before preparing another copy.');
const allowlist = ['api', 'backend', 'public', 'scripts', 'src', 'tests', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'playwright.config.ts', 'vercel.json', 'index.html', '.gitignore', '.vercelignore', '.env.example', '.nvmrc', 'README.md', 'DEPLOY_VERCEL.md'];
const localEnv = fs.existsSync(path.join(root, '.env')) ? dotenv.parse(fs.readFileSync(path.join(root, '.env'))) : {};
const secrets = Object.entries(localEnv).filter(([key, value]) => /KEY|TOKEN|SECRET/.test(key) && value.length >= 12).map(([, value]) => value);
function verify(directory) {
  let files = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example') || ['node_modules', 'mobile', '.expo', '.git', '.vercel'].includes(entry.name)) throw new Error('Forbidden file in upload folder');
    if (entry.isDirectory()) files += verify(full);
    else {
      const content = fs.readFileSync(full);
      if (secrets.some(secret => content.includes(Buffer.from(secret)))) throw new Error('A secret was detected in the upload folder; do not publish it.');
      files++;
    }
  }
  return files;
}
fs.mkdirSync(target, { recursive: true });
function copy(source, destination) {
  if (fs.statSync(source).isDirectory()) {
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of fs.readdirSync(source)) copy(path.join(source, entry), path.join(destination, entry));
  } else if (fs.existsSync(destination)) {
    if (!fs.readFileSync(source).equals(fs.readFileSync(destination))) throw new Error('An existing upload file differs; it was not overwritten.');
  } else fs.copyFileSync(source, destination);
}
for (const name of allowlist) copy(path.join(root, name), path.join(target, name));
console.log(JSON.stringify({ uploadFolder: target, verifiedFiles: verify(target), secretsIncluded: false, expoIncluded: false }));
