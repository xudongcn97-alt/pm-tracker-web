#!/usr/bin/env node
/**
 * PM Tracker v137+ 全量自动化校验脚本
 *
 * 用法：
 *   node scripts/verify.mjs                           # 无密钥模式（校验公开源码、访客端、外层壳与零泄露）
 *   node scripts/verify.mjs --key /path/to/PM-121.key # 完整模式（额外解密校验 go/index.html 封包、双域同步与深层零泄露）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { assembleAppHtml, embedWenKai } from './build.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const args = { target: 'go/index.html', key: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--target' && argv[i + 1]) args.target = argv[++i];
    else if (argv[i] === '--key' && argv[i + 1]) args.key = argv[++i];
  }
  return args;
}

function tryLoadKey(keyArg) {
  let raw = process.env.PM_KEY || '';
  if (!raw) {
    for (const p of [keyArg, process.env.PM_KEY_PATH, path.join(ROOT, 'PM-121.key')].filter(Boolean)) {
      if (fs.existsSync(p)) {
        raw = fs.readFileSync(p, 'utf8').trim();
        break;
      }
    }
  }
  if (!raw) return null;
  if (!/^[a-zA-Z0-9_-]{43}$/.test(raw)) throw new Error('PM-121.key 格式无效');
  return { raw, buf: Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/') + '=', 'base64') };
}

function aesDecrypt(keyBuf, buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', keyBuf, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]);
}

function checkScriptsSyntax(html, label) {
  const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  let jsCount = 0, jsonCount = 0;
  for (const m of scripts) {
    const open = m[0].slice(0, m[0].indexOf('>') + 1);
    if (/type=["']application\/json["']/i.test(open)) {
      if (m[1].trim() !== 'SNAPSHOT_123') JSON.parse(m[1]);
      jsonCount++;
    } else {
      new vm.Script(m[1], { filename: `${label}-script-${jsCount}.js` });
      jsCount++;
    }
  }
  return { jsCount, jsonCount };
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

function assert(cond, msg) {
  if (!cond) throw new Error('校验失败: ' + msg);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const results = [];

  // 1. 校验模块化公开源码组装与语法（空底数模式）
  const mockApp = assembleAppHtml({
    staticAssets: 'window.__ASSETS={};',
    seedData: '{}',
    rawData: '[]',
    rawExtra: '{"logistics":[],"devices":[],"inventory":[],"deviceNotes":[]}'
  });
  const appCheck = checkScriptsSyntax(mockApp, 'src-app');
  const appVerM = mockApp.match(/const APP_VER = '([^']+)'/);
  assert(appVerM, 'src/app 缺少 APP_VER 定义');
  const appVer = appVerM[1];
  results.push(`1. 模块化源码语法通过 (JS ${appCheck.jsCount} 块, JSON ${appCheck.jsonCount} 块, APP_VER=${appVer})`);

  // 2. 校验双域 cloudHostOK 逻辑（GitHub Pages + WorkBuddy）
  const hostFnMatch = mockApp.match(/function cloudHostOK\(\)\{[^\n]+\}/);
  assert(hostFnMatch, '未找到 cloudHostOK 函数');
  const testOrigin = origin =>
    vm.runInNewContext(`${hostFnMatch[0]}; cloudHostOK();`, { location: { origin } });
  assert(testOrigin('https://xudongcn97-alt.github.io') === true, 'cloudHostOK 未放行 GitHub Pages');
  assert(testOrigin('https://pm-tracker-09297.app.workbuddy.host') === true, 'cloudHostOK 未放行 WorkBuddy');
  assert(testOrigin('https://evil.example.com') === false, 'cloudHostOK 误放行非法域名');
  results.push('2. 双域同步 cloudHostOK 校验通过 (GitHub Pages + WorkBuddy 均放行，非法域拦截)');

  // 3. 校验免密访客端（语法、SNAPSHOT_123、版本号同步）
  const visitor = fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8');
  assert(visitor.includes('SNAPSHOT_123'), '访客端缺少 SNAPSHOT_123 占位符');
  const visVerM = visitor.match(/const APP_VER = '([^']+)'/);
  assert(visVerM && visVerM[1] === appVer, `编辑端(${appVer})与访客端(${visVerM?.[1]})版本号不一致`);
  const visCheck = checkScriptsSyntax(visitor, 'visitor');
  results.push(`3. 免密访客端校验通过 (JS ${visCheck.jsCount} 块, SNAPSHOT_123 完整, APP_VER=${visVerM[1]})`);

  // 4. 校验外层零补丁登录壳（语法、双域、协议接口完整、无运行时补丁）
  const shellTpl = fs.readFileSync(path.join(ROOT, 'src/shell/index.template.html'), 'utf8');
  assert(shellTpl.includes('https://pm-tracker-09297.app.workbuddy.host/access123'), '外层壳缺少 /access123');
  assert(shellTpl.includes("new URL('/sync',endpoint)"), '外层壳缺少 /sync');
  assert(shellTpl.includes("xudongcn97-alt.github.io") && shellTpl.includes("pm-tracker-09297.app.workbuddy.host"), '外层壳缺少双域校验');
  assert(!shellTpl.includes('__PATCH_V130_B64__') && !shellTpl.includes('function change(a,b)'), '外层壳仍残留运行时补丁逻辑');
  const shellCheck = checkScriptsSyntax(shellTpl, 'shell');
  results.push(`4. 零补丁外层登录壳校验通过 (JS ${shellCheck.jsCount} 块, /access123 与 /sync 完整)`);

  // 5. 校验构建产物 go/index.html 结构与访客端往返一致
  const targetPath = path.resolve(ROOT, args.target);
  const built = fs.readFileSync(targetPath, 'utf8');
  const builtShellCheck = checkScriptsSyntax(built, 'built-shell');
  const builtVisM = built.match(/const html=await unpack122\(bytes122\('([A-Za-z0-9+/=]{500,})'\)\);/);
  assert(builtVisM, '构建产物缺少访客端压缩载荷');
  const builtVis = zlib.gunzipSync(Buffer.from(builtVisM[1], 'base64')).toString('utf8');
  assert(builtVis === embedWenKai(visitor), '构建产物中的访客端与 src/guest/visitor.html 不一致');
  const builtSealedM = built.match(/const sealedEntry='([A-Za-z0-9+/=]+)'/);
  assert(builtSealedM, '构建产物缺少 sealedEntry');
  results.push(`5. 产物 ${args.target} 结构与访客端往返一致 (${Buffer.byteLength(built)} 字节, 外壳 JS ${builtShellCheck.jsCount} 块)`);

  // 6. 可选深度加密回读校验（传入 PM-121.key 时执行）
  const key = tryLoadKey(args.key);
  if (key) {
    const sealedBuf = Buffer.from(builtSealedM[1], 'base64');
    const bundle = JSON.parse(zlib.gunzipSync(aesDecrypt(key.buf, sealedBuf)).toString('utf8'));
    assert(typeof bundle.token === 'string' && bundle.token.length >= 20, 'sealedEntry 缺少有效 token');
    assert(Array.isArray(bundle.ids) && bundle.ids.length === 250, 'sealedEntry 加密图目录数量异常');
    assert(bundle.thumbs && Object.keys(bundle.thumbs).length === 250, 'sealedEntry 缩略图目录数量异常');
    assert(bundle.catalog && Object.keys(bundle.catalog).length > 0, 'sealedEntry catalog 缺失');
    assert(!bundle.html.includes(bundle.token), '安全异常：token 泄露进 bundle.html');
    assert(!bundle.html.includes(key.raw), '安全异常：密钥泄露进 bundle.html');
    assert(bundle.html.includes(embedWenKai('__WENKAI_FONT_B64__')), '编辑端未内嵌原文楷字库');
    const decCheck = checkScriptsSyntax(bundle.html, 'sealed-app');
    assert(bundle.html.includes(`const APP_VER = '${appVer}'`), 'sealedEntry 内 APP_VER 不匹配');
    results.push(`6. 封包 AES-256-GCM 回读解密通过 (token/250图目录完整, 内核 JS ${decCheck.jsCount} 块 + JSON ${decCheck.jsonCount} 块)`);

    // 7. 公开文件零隐私/零密钥扫描
    const publicFiles = [
      ...walkFiles(path.join(ROOT, 'src')).filter(f => !f.endsWith('.enc.b64')),
      ...walkFiles(path.join(ROOT, 'scripts')),
      ...walkFiles(path.join(ROOT, 'docs')),
      path.join(ROOT, 'AGENTS.md'),
      path.join(ROOT, 'CHANGELOG.md')
    ].filter(f => fs.existsSync(f));

    const vault = JSON.parse(
      zlib.gunzipSync(
        aesDecrypt(key.buf, Buffer.from(fs.readFileSync(path.join(ROOT, 'src/vault/private-vault.enc.b64'), 'utf8').trim(), 'base64'))
      ).toString('utf8')
    );
    const probes = [key.raw, vault.token];
    const rawArr = JSON.parse(vault.rawData);
    for (const item of rawArr.slice(0, 15)) {
      if (item.proj && item.proj.length >= 6) probes.push(item.proj);
    }
    for (const f of publicFiles) {
      const txt = fs.readFileSync(f, 'utf8');
      for (const p of probes) {
        assert(!txt.includes(p), `安全告警：公开文件 ${path.relative(ROOT, f)} 疑似包含敏感内容！`);
      }
    }
    results.push(`7. 公开文件零泄露扫描通过 (${publicFiles.length} 个文件, ${probes.length} 项探针 0 命中)`);
  } else {
    results.push('6. [跳过] 未提供 PM-121.key，跳过封包解密回读（本地发版请附带 --key）');
  }

  console.log('全部校验通过：');
  for (const r of results) console.log('  ' + r);
}

main();
