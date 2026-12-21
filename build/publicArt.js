import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { extname, join, posix } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';

const MODULE = 'virtual:public-art';
const RESOLVED_MODULE = '\0' + MODULE;
const ROOTS = ['design-assets', 'pictures'];

async function* images(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = posix.join(prefix, entry.name);
    if (entry.isDirectory()) yield* images(join(directory, entry.name), name);
    else if (entry.isFile() && /\.(?:png|svg|jpe?g|webp|gif|avif|ico)$/i.test(name)) yield name;
  }
}

export function publicArt() {
  const urls = new Map();
  let directory;
  let build;
  return {
    name: 'svyaz-public-art',
    config() {
      return {
        experimental: {
          renderBuiltUrl(filename, { type }) {
            if (type === 'public') return urls.get('/' + filename);
          },
        },
      };
    },
    configResolved(config) {
      directory = config.publicDir;
      build = config.command === 'build';
    },
    async buildStart() {
      urls.clear();
      if (!build) return;
      for (const root of ROOTS) {
        for await (const name of images(join(directory, root), root)) {
          const path = join(directory, name);
          this.addWatchFile(path);
          const input = await readFile(path);
          const ext = extname(name);
          const optimized =
            ext === '.png'
              ? await sharp(input).png({ quality: 80, palette: true }).toBuffer()
              : input;
          const source = optimized.length < input.length ? optimized : input;
          const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
          const fileName = 'assets/art/' + name.slice(0, -ext.length) + '-' + hash + ext;
          this.emitFile({ type: 'asset', fileName, source });
          urls.set('/' + name, '/' + fileName);
        }
      }
    },
    resolveId(id) {
      if (id === MODULE) return RESOLVED_MODULE;
    },
    load(id) {
      if (id === RESOLVED_MODULE)
        return 'export default ' + JSON.stringify(Object.fromEntries(urls));
    },
  };
}
