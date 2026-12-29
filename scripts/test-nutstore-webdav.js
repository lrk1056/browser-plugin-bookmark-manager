/**
 * WebDAV 连接测试脚本
 * 支持本地 Docker WebDAV (Digest 认证)、坚果云 (Basic 认证) 和 Nextcloud
 * 独立运行，不影响主业务功能
 *
 * 使用方法:
 * node scripts/test-nutstore-webdav.js              # 交互式选择环境
 * node scripts/test-nutstore-webdav.js --local      # 使用本地 WebDAV
 * node scripts/test-nutstore-webdav.js --nutstore   # 使用坚果云
 * node scripts/test-nutstore-webdav.js --nextcloud  # 使用本地 Nextcloud
 * node scripts/test-nutstore-webdav.js --all        # 运行所有测试不询问
 *
 * 账号密码从环境变量读取，请勿写进代码：
 *   WEBDAV_LOCAL_URL / WEBDAV_LOCAL_USERNAME / WEBDAV_LOCAL_PASSWORD
 *   WEBDAV_NUTSTORE_USERNAME / WEBDAV_NUTSTORE_PASSWORD
 *   WEBDAV_NEXTCLOUD_URL / WEBDAV_NEXTCLOUD_USERNAME / WEBDAV_NEXTCLOUD_PASSWORD
 */

import readline from 'readline';
import { stdin, stdout } from 'process';
import process from 'process';
import crypto from 'crypto';

// 测试配置 - 支持多环境
// 凭据一律从环境变量读取，切勿把账号密码提交到仓库
const TEST_CONFIGS = {
  local: {
    name: '本地 Docker WebDAV',
    serverUrl: process.env.WEBDAV_LOCAL_URL || 'http://localhost:8089/',
    username: process.env.WEBDAV_LOCAL_USERNAME || '',
    password: process.env.WEBDAV_LOCAL_PASSWORD || '',
    testPath: '/bookmarks/test_connection.json',
    authType: 'Digest',
  },
  nutstore: {
    name: '坚果云',
    serverUrl: 'https://dav.jianguoyun.com/dav/',
    username: process.env.WEBDAV_NUTSTORE_USERNAME || '',
    password: process.env.WEBDAV_NUTSTORE_PASSWORD || '',
    testPath: '/bookmarks/test_connection.json',
    authType: 'Basic',
  },
  nextcloud: {
    name: '本地 Nextcloud',
    serverUrl: process.env.WEBDAV_NEXTCLOUD_URL || 'http://127.0.0.1:9001/remote.php/dav/files/username/',
    username: process.env.WEBDAV_NEXTCLOUD_USERNAME || '',
    password: process.env.WEBDAV_NEXTCLOUD_PASSWORD || '',
    testPath: '/bookmarks/test_connection.json',
    authType: 'Basic',
  },
};

let TEST_CONFIG = null;
let DIGEST_CACHE = { nonce: null, realm: null };

const args = process.argv.slice(2);
const RUN_ALL = args.includes('--all');
const USE_LOCAL = args.includes('--local');
const USE_NUTSTORE = args.includes('--nutstore');
const USE_NEXTCLOUD = args.includes('--nextcloud');

// 颜色输出
const colors = {
  reset: '\x1b[0m', green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m',
  blue: '\x1b[34m', cyan: '\x1b[36m', magenta: '\x1b[35m',
};
function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

// 创建 readline 接口
function createRL() {
  return readline.createInterface({ input: stdin, output: stdout });
}

// 询问用户
async function ask(question, defaultValue = 'y') {
  if (RUN_ALL) return 'y';
  const rl = createRL();
  return new Promise((resolve) => {
    rl.question(`${question} [${defaultValue}]: `, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase() || defaultValue);
    });
  });
}

// 选择环境
async function selectEnvironment() {
  if (USE_LOCAL) {
    TEST_CONFIG = TEST_CONFIGS.local;
    log(`\n🖥️  使用环境: ${TEST_CONFIG.name} (--local)`, 'cyan');
    return;
  }
  if (USE_NUTSTORE) {
    TEST_CONFIG = TEST_CONFIGS.nutstore;
    log(`\n☁️  使用环境: ${TEST_CONFIG.name} (--nutstore)`, 'cyan');
    return;
  }
  if (USE_NEXTCLOUD) {
    TEST_CONFIG = TEST_CONFIGS.nextcloud;
    log(`\n🗂️  使用环境: ${TEST_CONFIG.name} (--nextcloud)`, 'cyan');
    return;
  }

  log('\n📍 请选择测试环境:', 'cyan');
  log('   1. 本地 Docker WebDAV (http://localhost:8089/)', 'reset');
  log('   2. 坚果云 (https://dav.jianguoyun.com/)', 'reset');
  log('   3. 本地 Nextcloud (http://localhost:9001/)', 'reset');

  const rl = createRL();
  const choice = await new Promise((resolve) => {
    rl.question('\n请输入选项 [1]: ', (answer) => {
      rl.close();
      resolve(answer.trim() || '1');
    });
  });

  if (choice === '2') {
    TEST_CONFIG = TEST_CONFIGS.nutstore;
  } else if (choice === '3') {
    TEST_CONFIG = TEST_CONFIGS.nextcloud;
  } else {
    TEST_CONFIG = TEST_CONFIGS.local;
  }

  const icon = TEST_CONFIG === TEST_CONFIGS.nutstore ? '☁️' : (TEST_CONFIG === TEST_CONFIGS.nextcloud ? '🗂️' : '🖥️');
  log(`\n${icon}  使用环境: ${TEST_CONFIG.name}`, 'cyan');
}

// 生成 Basic Auth 头
function getBasicAuth() {
  const creds = Buffer.from(`${TEST_CONFIG.username}:${TEST_CONFIG.password}`).toString('base64');
  return `Basic ${creds}`;
}

// 解析 Digest 挑战
function parseDigest(wwwAuth) {
  if (!wwwAuth?.startsWith('Digest ')) return null;
  const challenge = {};
  wwwAuth.substring(7).split(',').forEach(part => {
    const match = part.trim().match(/^(.+?)=(?:"(.+)"|(.+))$/);
    if (match) challenge[match[1]] = match[2] || match[3];
  });
  return challenge;
}

// 计算 Digest 响应
function calcDigest(username, password, realm, nonce, method, uri) {
  const ha1 = crypto.createHash('md5').update(`${username}:${realm}:${password}`).digest('hex');
  const ha2 = crypto.createHash('md5').update(`${method}:${uri}`).digest('hex');
  return crypto.createHash('md5').update(`${ha1}:${nonce}:${ha2}`).digest('hex');
}

// 获取 Digest Auth 头
async function getDigestAuth(method, uri) {
  if (!DIGEST_CACHE.nonce) {
    // 先获取 nonce
    const tempUrl = `${TEST_CONFIG.serverUrl}${uri.replace(/^\//, '')}`;
    const resp = await fetch(tempUrl, { method });
    const wwwAuth = resp.headers.get('www-authenticate');
    const ch = parseDigest(wwwAuth);
    if (!ch?.nonce) return null;
    DIGEST_CACHE = { nonce: ch.nonce, realm: ch.realm };
  }

  const { nonce, realm } = DIGEST_CACHE;
  const response = calcDigest(TEST_CONFIG.username, TEST_CONFIG.password, realm, nonce, method, uri);
  return `Digest username="${TEST_CONFIG.username}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
}

// 执行请求（自动处理认证）
async function doRequest(url, method, body = null) {
  const uri = url.replace(/^https?:\/\/[^\/]+/, '') || '/';

  let authHeader = TEST_CONFIG.authType === 'Basic'
    ? getBasicAuth()
    : await getDigestAuth(method, uri);

  if (!authHeader) {
    return { status: 401, statusText: 'Unauthorized', body: null };
  }

  const headers = { 'Authorization': authHeader };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body, null, 2) : undefined,
  });

  // Digest 认证可能需要重试
  if (response.status === 401 && TEST_CONFIG.authType === 'Digest') {
    DIGEST_CACHE.nonce = null; // 清除缓存
    authHeader = await getDigestAuth(method, uri);
    if (authHeader) {
      const retryResponse = await fetch(url, {
        method,
        headers: { 'Authorization': authHeader },
        body: body ? JSON.stringify(body, null, 2) : undefined,
      });
      return {
        status: retryResponse.status,
        statusText: retryResponse.statusText,
        body: retryResponse.status === 200 || retryResponse.status === 207 ? await retryResponse.text() : null,
      };
    }
  }

  return {
    status: response.status,
    statusText: response.statusText,
    body: (response.status === 200 || response.status === 207) ? await response.text() : null,
  };
}

// 显示认证信息
function debugAuth() {
  log('\n🔐 认证信息:', 'yellow');
  log(`   环境: ${TEST_CONFIG.name}`, 'cyan');
  log(`   服务器: ${TEST_CONFIG.serverUrl}`, 'reset');
  log(`   用户名: ${TEST_CONFIG.username}`, 'reset');
  log(`   认证方式: ${TEST_CONFIG.authType}`, 'reset');
}

// 测试函数
async function testMkcol(url) {
  log('\n📁 测试 MKCOL（创建目录）...', 'cyan');
  const dirPath = url.substring(0, url.lastIndexOf('/'));
  log(`   目录: ${dirPath}`, 'reset');
  const resp = await doRequest(dirPath, 'MKCOL');
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status === 201 || resp.status === 405 ? 'green' : 'yellow');
  return { success: resp.status === 201 || resp.status === 405, status: resp.status };
}

async function testPropfind(url) {
  log('\n📋 测试 PROPFIND（目录列表）...', 'cyan');
  const dirPath = url.substring(0, url.lastIndexOf('/'));
  log(`   目录: ${dirPath}`, 'reset');
  const resp = await doRequest(dirPath, 'PROPFIND');
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status === 207 ? 'green' : 'yellow');
  if (resp.status === 207 && resp.body) {
    log('   文件列表:', 'blue');
    const matches = resp.body.match(/<d:href>([^<]+)<\/d:href>/g);
    matches?.forEach((m, i) => {
      const path = m.replace(/<\/?d:href>/g, '');
      const name = path.split('/').pop();
      log(i === 0 ? `     [目录] ${path}` : `     📄 ${name || path}`, 'reset');
    });
  }
  return { success: resp.status === 207, status: resp.status };
}

async function testHead(url) {
  log('\n📡 测试 HEAD（检查文件）...', 'cyan');
  const fileName = url.split('/').pop();
  log(`   文件: ${fileName}`, 'reset');
  const resp = await doRequest(url, 'HEAD');
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status === 200 ? 'green' : 'yellow');
  return { success: resp.status === 200 || resp.status === 404, status: resp.status };
}

async function testPut(url) {
  log('\n📤 测试 PUT（上传文件）...', 'cyan');
  const fileName = url.split('/').pop();
  log(`   文件: ${fileName}`, 'reset');
  const data = { version: '1.0', time: new Date().toISOString(), env: TEST_CONFIG.name };
  const resp = await doRequest(url, 'PUT', data);
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status >= 200 && resp.status < 300 ? 'green' : 'red');
  return { success: resp.status >= 200 && resp.status < 300, status: resp.status };
}

async function testGet(url) {
  log('\n📥 测试 GET（下载文件）...', 'cyan');
  const fileName = url.split('/').pop();
  log(`   文件: ${fileName}`, 'reset');
  const resp = await doRequest(url, 'GET');
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status === 200 ? 'green' : 'red');
  if (resp.status === 200 && resp.body) {
    log('   内容:', 'blue');
    try {
      const json = JSON.parse(resp.body);
      log(`     ${JSON.stringify(json, null, 2).split('\n').join('\n     ')}`, 'reset');
    } catch {
      log(`     ${resp.body.substring(0, 200)}...`, 'reset');
    }
  }
  return { success: resp.status === 200, status: resp.status };
}

async function testEdit(url) {
  log('\n✏️  测试 PUT（编辑文件）...', 'cyan');
  const fileName = url.split('/').pop();
  log(`   文件: ${fileName}`, 'reset');
  const data = { version: '1.1', time: new Date().toISOString(), env: TEST_CONFIG.name, edited: true };
  const resp = await doRequest(url, 'PUT', data);
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status >= 200 && resp.status < 300 ? 'green' : 'red');
  return { success: resp.status >= 200 && resp.status < 300, status: resp.status };
}

async function testMove(url) {
  log('\n📦 测试 MOVE（重命名）...', 'cyan');
  const newUrl = url.replace('test_connection.json', 'test_connection_renamed.json');
  const fileName = url.split('/').pop();
  const newFileName = newUrl.split('/').pop();
  log(`   源文件: ${fileName}`, 'reset');
  log(`   目标: ${newFileName}`, 'reset');

  const uri = url.replace(/^https?:\/\/[^\/]+/, '');
  const authHeader = TEST_CONFIG.authType === 'Basic'
    ? getBasicAuth()
    : await getDigestAuth('MOVE', uri);

  const resp = await fetch(url, {
    method: 'MOVE',
    headers: { 'Authorization': authHeader, 'Destination': newUrl },
  });

  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status === 201 || resp.status === 204 ? 'green' : 'yellow');
  return { success: resp.status === 201 || resp.status === 204, status: resp.status, newUrl };
}

async function testDelete(url) {
  log('\n🗑️  测试 DELETE（删除文件）...', 'cyan');
  const fileName = url.split('/').pop();
  log(`   文件: ${fileName}`, 'reset');
  const resp = await doRequest(url, 'DELETE');
  log(`   状态: ${resp.status} ${resp.statusText}`, resp.status >= 200 && resp.status < 300 ? 'green' : 'yellow');
  return { success: resp.status >= 200 && resp.status < 300, status: resp.status };
}

// 主流程
async function runTests() {
  log('\n╔════════════════════════════════════════════════════════╗', 'blue');
  log('║     WebDAV 连接测试脚本                                ║', 'blue');
  log('║     支持本地 Docker、坚果云和 Nextcloud               ║', 'blue');
  log('╚════════════════════════════════════════════════════════╝', 'blue');

  await selectEnvironment();

  log('\n⚠️  提示:', 'yellow');
  if (TEST_CONFIG.name.includes('坚果云')) {
    log('   坚果云需要使用"第三方应用密码"', 'yellow');
  } else if (TEST_CONFIG.name.includes('Nextcloud')) {
    log('   Nextcloud: docker-compose up -d', 'reset');
    log(`   URL: ${TEST_CONFIG.serverUrl}`, 'reset');
  } else {
    log('   本地 WebDAV: docker-compose up -d', 'reset');
    log('   请通过 WEBDAV_LOCAL_URL 指定服务地址', 'reset');
  }

  debugAuth();

  const baseUrl = TEST_CONFIG.serverUrl.endsWith('/') ? TEST_CONFIG.serverUrl : `${TEST_CONFIG.serverUrl}/`;
  const url = `${baseUrl}${TEST_CONFIG.testPath.replace(/^\//, '')}`;
  log(`\n🔗 测试 URL: ${url}`, 'blue');

  const results = [];

  // 测试 1: MKCOL
  if (await ask('\n1️⃣  测试 MKCOL?') === 'y') {
    results.push({ name: 'MKCOL', result: await testMkcol(url) });
  }

  // 测试 2: PROPFIND
  if (await ask('\n2️⃣  测试 PROPFIND?') === 'y') {
    results.push({ name: 'PROPFIND', result: await testPropfind(url) });
  }

  // 测试 3: HEAD
  if (await ask('\n3️⃣  测试 HEAD?') === 'y') {
    results.push({ name: 'HEAD', result: await testHead(url) });
  }

  // 测试 4: PUT
  if (await ask('\n4️⃣  测试 PUT?') === 'y') {
    results.push({ name: 'PUT', result: await testPut(url) });
  }

  // 测试 5: PROPFIND (after PUT)
  if (await ask('\n5️⃣  测试 PROPFIND (上传后)?') === 'y') {
    results.push({ name: 'PROPFIND (上传后)', result: await testPropfind(url) });
  }

  // 测试 6: GET
  if (await ask('\n6️⃣  测试 GET?') === 'y') {
    results.push({ name: 'GET', result: await testGet(url) });
  }

  // 测试 7: PUT (edit)
  if (await ask('\n7️⃣  测试 PUT (编辑)?') === 'y') {
    results.push({ name: 'PUT (编辑)', result: await testEdit(url) });
  }

  // 测试 8: GET (after edit)
  if (await ask('\n8️⃣  测试 GET (编辑后)?') === 'y') {
    results.push({ name: 'GET (编辑后)', result: await testGet(url) });
  }

  // 测试 9: MOVE
  let moveResult = null;
  if (await ask('\n9️⃣  测试 MOVE?') === 'y') {
    moveResult = await testMove(url);
    results.push({ name: 'MOVE', result: moveResult });
  }

  // 测试 10: GET (renamed)
  if (moveResult?.success && await ask('\n🔟 测试 GET (重命名后)?') === 'y') {
    results.push({ name: 'GET (重命名后)', result: await testGet(moveResult.newUrl) });
  }

  // 测试 11: DELETE (original)
  if (await ask('\n1️⃣1️⃣ 测试 DELETE (原文件)?') === 'y') {
    results.push({ name: 'DELETE (原文件)', result: await testDelete(url) });
  }

  // 测试 12: DELETE (renamed)
  if (moveResult?.success && await ask('\n1️⃣2️⃣ 测试 DELETE (重命名文件)?') === 'y') {
    results.push({ name: 'DELETE (重命名文件)', result: await testDelete(moveResult.newUrl) });
  }

  // 汇总
  log('\n╔════════════════════════════════════════════════════════╗', 'blue');
  log('║                  测试结果汇总                          ║', 'blue');
  log('╚════════════════════════════════════════════════════════╝', 'blue');

  if (results.length === 0) {
    log('   未运行任何测试', 'yellow');
    return;
  }

  let allPassed = true;
  results.forEach(({ name, result }) => {
    const ok = result.success ? '✅' : '❌';
    const color = result.success ? 'green' : 'red';
    log(`   ${ok} ${name}: HTTP ${result.status}`, color);
    if (!result.success) allPassed = false;
  });

  log('\n' + '═'.repeat(59), 'blue');
  if (allPassed) {
    log(`🎉 所有测试通过! ${TEST_CONFIG.name} 正常`, 'green');
  } else {
    log('⚠️  部分测试失败', 'red');
  }
  log('═'.repeat(59) + '\n', 'blue');
}

runTests().catch(e => {
  console.error('错误:', e);
  process.exit(1);
});
