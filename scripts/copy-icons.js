import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync, mkdirSync, copyFileSync } from 'fs';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 需要生成的图标尺寸（只包含实际使用的）
const sizes = [16, 48, 128];

async function generateIcons() {
  const sourceFile = join(__dirname, '../public/logos/1.png');
  const targetDir = join(__dirname, '../dist/icons');

  // 确保源文件存在
  if (!existsSync(sourceFile)) {
    console.error(`Error: Source file ${sourceFile} not found`);
    process.exit(1);
  }

  // 确保目标目录存在
  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  // 读取源图片
  const sourceBuffer = await sharp(sourceFile).png().toBuffer();

  // 生成各种尺寸的图标
  for (const size of sizes) {
    const targetFile = join(targetDir, `icon${size}.png`);

    try {
      await sharp(sourceBuffer)
        .resize(size, size, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toFile(targetFile);
      console.log(`Generated icon${size}.png`);
    } catch (error) {
      console.error(`Error generating icon${size}.png:`, error);
    }
  }

  // 同时复制到 dist/logos 目录供页面使用
  const logosTargetDir = join(__dirname, '../dist/logos');
  if (!existsSync(logosTargetDir)) {
    mkdirSync(logosTargetDir, { recursive: true });
  }

  // 复制所有 logo 文件
  const logosSourceDir = join(__dirname, '../public/logos');
  const logoFiles = await import('fs').then(fs =>
    fs.readdirSync(logosSourceDir).filter(f => f.endsWith('.png'))
  );

  for (const file of logoFiles) {
    const srcPath = join(logosSourceDir, file);
    const destPath = join(logosTargetDir, file);
    copyFileSync(srcPath, destPath);
    console.log(`Copied ${file} to dist/logos/`);
  }

  // 复制音频文件到 dist/audios 目录
  const audiosSourceDir = join(__dirname, '../public/audios');
  const audiosTargetDir = join(__dirname, '../dist/audios');

  if (existsSync(audiosSourceDir)) {
    if (!existsSync(audiosTargetDir)) {
      mkdirSync(audiosTargetDir, { recursive: true });
    }

    const audioFiles = await import('fs').then(fs =>
      fs.readdirSync(audiosSourceDir).filter(f => f.endsWith('.wav') || f.endsWith('.mp3'))
    );

    for (const file of audioFiles) {
      const srcPath = join(audiosSourceDir, file);
      const destPath = join(audiosTargetDir, file);
      copyFileSync(srcPath, destPath);
      console.log(`Copied ${file} to dist/audios/`);
    }
  }

  console.log('Icons generated successfully!');
}

generateIcons().catch(err => {
  console.error('Failed to generate icons:', err);
  process.exit(1);
});
