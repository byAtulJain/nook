import { build } from 'esbuild';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(rootDir, 'dist/renderer');

const PAGES = [
  {
    name: 'notch',
    entry: resolve(rootDir, 'src/renderer/notch/main.tsx'),
    htmlFile: 'index-notch.html',
    title: '',
    inlineStyle: `      html,
      body,
      #root {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;
      }`,
  },
  {
    name: 'dashboard',
    entry: resolve(rootDir, 'src/renderer/dashboard/main.tsx'),
    htmlFile: 'index-dashboard.html',
    title: 'Nook Dashboard',
    inlineStyle: `      html,
      body,
      #root {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: #f6f4ef;
      }`,
  },
  {
    name: 'capture',
    entry: resolve(rootDir, 'src/renderer/capture/main.tsx'),
    htmlFile: 'index-capture.html',
    title: 'Nook Capture',
    inlineStyle: `      html,
      body,
      #root {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        overflow: hidden;
        cursor: crosshair;
        user-select: none;
        -webkit-user-select: none;
      }`,
  },
  {
    name: 'tutorial',
    entry: resolve(rootDir, 'src/renderer/tutorial/main.tsx'),
    htmlFile: 'index-tutorial.html',
    title: '',
    inlineStyle: `      html,
      body,
      #root {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;
      }`,
  },
];

function renderHtml({ title, inlineStyle, cssHref, jsSrc }) {
  const cssLink = cssHref ? `\n    <link rel="stylesheet" href="${cssHref}" />` : '';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>${cssLink}
    <style>
${inlineStyle}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="${jsSrc}"></script>
  </body>
</html>
`;
}

const sharedEsbuildOptions = {
  bundle: true,
  platform: 'browser',
  format: 'esm',
  jsx: 'automatic',
  target: ['chrome132'],
  sourcemap: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  alias: {
    '@shared': resolve(rootDir, 'src/shared'),
  },
  loader: {
    '.png': 'dataurl',
    '.svg': 'dataurl',
    '.ico': 'dataurl',
  },
};

async function main() {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  await Promise.all(
    PAGES.map(async (page) => {
      const jsOut = resolve(outDir, `${page.name}.js`);
      const cssOut = resolve(outDir, `${page.name}.css`);

      await build({
        ...sharedEsbuildOptions,
        entryPoints: [page.entry],
        outfile: jsOut,
      });

      const hasCss = existsSync(cssOut);
      const html = renderHtml({
        title: page.title,
        inlineStyle: page.inlineStyle,
        cssHref: hasCss ? `./${page.name}.css` : null,
        jsSrc: `./${page.name}.js`,
      });

      writeFileSync(resolve(outDir, page.htmlFile), html, 'utf8');
    }),
  );

  console.log(`[build-renderer] Built ${PAGES.length} renderer pages into dist/renderer/`);
}

main().catch((err) => {
  console.error('[build-renderer] Failed:', err);
  process.exit(1);
});
