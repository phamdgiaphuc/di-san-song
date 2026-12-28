import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.resolve(__dirname, '../src/assets/images');

const HERO_WIDTHS = [640, 960, 1440];
const TOUR_WIDTHS = [480, 800];

const HERO_TARGET_PREFIX = 'hero_hoa_giay_thanh_tien';

async function loadSharp() {
  try {
    const mod = await import('sharp');
    return mod.default || mod;
  } catch {
    const require = createRequire(import.meta.url);
    try {
      return require('sharp');
    } catch {
      const pathEntries = (process.env.PATH || '').split(path.delimiter);
      for (const entry of pathEntries) {
        if (entry.endsWith(path.join('node_modules', '.bin'))) {
          const candidate = path.resolve(entry, '..', 'sharp');
          if (fs.existsSync(candidate)) {
            return require(candidate);
          }
        }
      }
      console.error(
        'Could not load "sharp". Run with:\n  npx --yes --package=sharp node scripts/optimize-images.mjs'
      );
      process.exit(1);
    }
  }
}

function getSourceFile(stem) {
  const jpg = path.join(IMAGES_DIR, `${stem}.jpg`);
  const webp = path.join(IMAGES_DIR, `${stem}.webp`);
  if (fs.existsSync(jpg)) return jpg;
  if (fs.existsSync(webp)) return webp;
  return null;
}

async function run() {
  const sharp = await loadSharp();
  if (!fs.existsSync(IMAGES_DIR)) {
    console.error(`Images directory not found: ${IMAGES_DIR}`);
    process.exit(1);
  }

  const entries = fs.readdirSync(IMAGES_DIR);
  const stems = new Set();
  for (const name of entries) {
    if (/-\d+w\.webp$/i.test(name)) continue;
    const match = name.match(/^(.+)\.(jpg|jpeg|webp)$/i);
    if (!match) continue;
    const stem = match[1];
    if (stem === HERO_TARGET_PREFIX || stem.startsWith('tour_')) {
      stems.add(stem);
    }
  }

  const sortedStems = [...stems].sort();
  if (sortedStems.length === 0) {
    console.log('No hero/tour images found.');
    return;
  }

  for (const stem of sortedStems) {
    const srcPath = getSourceFile(stem);
    if (!srcPath) continue;
    const meta = await sharp(srcPath).metadata();
    const naturalWidth = meta.width || 0;
    const isHero = stem === HERO_TARGET_PREFIX;
    const widths = isHero ? HERO_WIDTHS : TOUR_WIDTHS;
    const quality = isHero ? 78 : 80;

    for (const width of widths) {
      if (naturalWidth > 0 && width >= naturalWidth) {
        console.log(`SKIP ${stem}-${width}w.webp (natural width ${naturalWidth}px)`);
        continue;
      }
      const outPath = path.join(IMAGES_DIR, `${stem}-${width}w.webp`);
      const info = await sharp(srcPath)
        .resize({ width, withoutEnlargement: true })
        .webp({ quality, effort: 5 })
        .toFile(outPath);
      console.log(
        `OK   ${path.basename(outPath)} (${info.width}x${info.height}, ${(info.size / 1024).toFixed(1)} KB)`
      );
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
