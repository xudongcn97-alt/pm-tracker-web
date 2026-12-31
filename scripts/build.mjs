#!/usr/bin/env node
/**
 * PM Tracker v137+ 模块化构建与加密封包脚本
 *
 * 用法：
 *   node scripts/build.mjs --key /path/to/PM-121.key                  # 输出到 dist/index.html（默认）
 *   node scripts/build.mjs --key /path/to/PM-121.key --out go/index.html  # 输出到线上入口
 *   PM_KEY_PATH=/path/to/PM-121.key node scripts/build.mjs --out go/index.html
 *   node scripts/build.mjs --preview-empty dist/preview.html          # 无密钥脱敏预览（仅空底数，供本地 UI/语法测试）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const args = { out: 'dist/index.html', key: '', previewEmpty: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--key' && argv[i + 1]) args.key = argv[++i];
    else if (a === '--preview-empty' && argv[i + 1]) args.previewEmpty = argv[++i];
  }
  return args;
}

function loadKeyBuffer(keyArg) {
  let raw = process.env.PM_KEY || '';
  if (!raw) {
    const candidates = [keyArg, process.env.PM_KEY_PATH, path.join(ROOT, 'PM-121.key')].filter(Boolean);
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        raw = fs.readFileSync(p, 'utf8').trim();
        break;
      }
    }
  }
  if (!raw) {
    throw new Error('未找到 PM-121.key。请通过 --key <路径> 或环境变量 PM_KEY_PATH 指定（严禁将密钥提交到仓库）。');
  }
  if (!/^[a-zA-Z0-9_-]{43}$/.test(raw)) {
    throw new Error('PM-121.key 格式无效（需为 43 位 base64url 字符）。');
  }
  return Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/') + '=', 'base64');
}

function aesDecrypt(keyBuf, buf) {
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const enc = buf.subarray(12, buf.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]);
}

function aesEncrypt(keyBuf, plainBuf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([c.update(plainBuf), c.final()]);
  const tag = c.getAuthTag();
  return Buffer.concat([iv, enc, tag]);
}

function readSortedDir(dir, ext) {
  return fs
    .readdirSync(dir)
    .filter(f => f.endsWith(ext))
    .sort()
    .map(f => ({ name: f, content: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

// Embed the exact existing OFL font at build time. No runtime network dependency.
export function embedWenKai(html) {
  const font = fs.readFileSync(path.join(ROOT, 'test/fonts/zhixu-kai-text-v1530.woff2'));
  const digest = crypto.createHash('sha256').update(font).digest('hex');
  if (digest !== '6b4313436793a853709216a5a2382fdff09923794f10b4495094d82d8950620b') throw new Error('文楷字库完整性校验失败');
  if (html.split('__WENKAI_FONT_B64__').length !== 2) throw new Error('文楷占位符缺失或重复');
  return html.replace('__WENKAI_FONT_B64__', font.toString('base64'));
}

export function assembleAppHtml({ staticAssets, seedData, rawData, rawExtra }) {
  const appDir = path.join(ROOT, 'src/app');
  const template = embedWenKai(fs.readFileSync(path.join(appDir, 'index.html'), 'utf8'));

  const styles = readSortedDir(path.join(appDir, 'styles'), '.css')
    .map(f => `/* ===== ${f.name} ===== */\n${f.content.trim()}`)
    .join('\n\n');

  const allScripts = readSortedDir(path.join(appDir, 'scripts'), '.js');
  const mainScripts = allScripts
    .filter(f => !f.name.startsWith('07-'))
    .map(f => f.content)
    .join('\n')
    .replace('__RAW_DATA_JSON__', () => rawData)
    .replace('__RAW_EXTRA_JSON__', () => rawExtra);

  const enhScripts = allScripts
    .filter(f => f.name.startsWith('07-'))
    .map(f => f.content)
    .join('\n');

  return template
    .replace('__APP_STYLES__', () => styles)
    .replace('__STATIC_ASSETS_JS__', () => staticAssets)
    .replace('__SEED_DATA_JSON__', () => seedData)
    .replace('__APP_MAIN_SCRIPT__', () => mainScripts)
    .replace('__APP_ENHANCEMENTS_SCRIPT__', () => enhScripts);
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.previewEmpty) {
    const emptyHtml = assembleAppHtml({
      staticAssets: 'window.__ASSETS={};',
      seedData: '{}',
      rawData: '[]',
      rawExtra: '{"logistics":[],"devices":[],"inventory":[],"deviceNotes":[]}'
    });
    const outPath = path.resolve(ROOT, args.previewEmpty);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, emptyHtml, 'utf8');
    console.log(`脱敏空底数预览构建完成: ${path.relative(ROOT, outPath)} (${Buffer.byteLength(emptyHtml)} 字节)`);
    return;
  }

  const keyBuf = loadKeyBuffer(args.key);
  const vaultB64 = fs.readFileSync(path.join(ROOT, 'src/vault/private-vault.enc.b64'), 'utf8').trim();
  const vault = JSON.parse(zlib.gunzipSync(aesDecrypt(keyBuf, Buffer.from(vaultB64, 'base64'))).toString('utf8'));

  const appHtml = assembleAppHtml({
    staticAssets: vault.staticAssets,
    seedData: vault.seedData,
    rawData: vault.rawData,
    rawExtra: vault.rawExtra
  });

  const sealedBundle = {
    thumbs: vault.thumbs,
    ids: vault.ids,
    catalog: vault.catalog,
    html: appHtml,
    token: vault.token
  };

  const sealedBuf = aesEncrypt(keyBuf, zlib.gzipSync(Buffer.from(JSON.stringify(sealedBundle), 'utf8'), { level: 9 }));
  const sealedEntryB64 = sealedBuf.toString('base64');

  const visitorHtml = embedWenKai(fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8'));
  const visitorB64 = zlib.gzipSync(Buffer.from(visitorHtml, 'utf8'), { level: 9 }).toString('base64');

  const shellTpl = fs.readFileSync(path.join(ROOT, 'src/shell/index.template.html'), 'utf8');
  if (!shellTpl.includes('__SEALED_ENTRY_B64__') || !shellTpl.includes('__VISITOR_HTML_B64__')) {
    throw new Error('外层壳模板缺少必需占位符。');
  }

  const finalHtml = shellTpl
    .replace('__SEALED_ENTRY_B64__', () => sealedEntryB64)
    .replace('__VISITOR_HTML_B64__', () => visitorB64);

  const outPath = path.resolve(ROOT, args.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, finalHtml, 'utf8');
  console.log(`构建完成: ${path.relative(ROOT, outPath)} (${Buffer.byteLength(finalHtml)} 字节)`);
  console.log(`  - 编辑端源码: ${Buffer.byteLength(appHtml)} 字节 -> sealedEntry ${sealedEntryB64.length} B64 字符`);
  console.log(`  - 免密访客端: ${Buffer.byteLength(visitorHtml)} 字节 -> gzip ${visitorB64.length} B64 字符`);
  console.log(`  - 外层登录壳: ${Buffer.byteLength(shellTpl)} 字节（零运行时补丁）`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
