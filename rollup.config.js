import alias from '@rollup/plugin-alias'
import babel from '@rollup/plugin-babel'
import commonjs from '@rollup/plugin-commonjs'
import json from '@rollup/plugin-json'
import resolve from '@rollup/plugin-node-resolve'
import replace from '@rollup/plugin-replace'
import terser from '@rollup/plugin-terser'
import typescript from '@rollup/plugin-typescript'
import fs from 'fs-extra'
import path from 'node:path'
import copy from 'rollup-plugin-copy'
import filesize from 'rollup-plugin-filesize'
import generatePackageJson from 'rollup-plugin-generate-package-json'

const pkg = fs.readJSONSync('./package.json')

// Work out if we're targetting development
const isProduction = process.env.NODE_ENV == 'production'

function getAuthors(pkg) {
  const { contributors, author } = pkg

  const authors = new Set()
  if (contributors && contributors)
    contributors.forEach(contributor => {
      authors.add(contributor.name)
    })
  if (author) authors.add(author.name)

  return Array.from(authors).join(', ')
}

const banner = `/*!
 * ${pkg.name} v${pkg.version}
 * (c) ${new Date().getFullYear()} ${getAuthors(pkg)}
 * @license ${pkg.license}
 */`

const plugins = (es5, format) => [
  json(),
  resolve({
    browser: true,
    preferBuiltins: false,
    mainFields: ['module', 'main', 'jsnext:main', 'browser'],
    extensions: ['.js', '.jsx', '.ts', '.tsx']
  }),
  typescript({
    sourceMap: true,
    outDir: './pkg/dist',
    declarationDir: 'pkg/dist/dts'
  }),
  commonjs(),
  babel({
    extensions: ['.js', '.jsx', '.ts', '.tsx'],
    babelHelpers: 'bundled',
    plugins: [
      '@babel/plugin-transform-nullish-coalescing-operator',
      // Explicitly included so we transform 1 ** 2 to Math.pow(1, 2) for ES6 compatability
      '@babel/plugin-transform-exponentiation-operator'
    ],
    presets: [
      [
        '@babel/preset-env',
        {
          targets: es5
            ? [
                '> 0.5%, last 2 versions, Firefox ESR, not dead',
                'chrome > 62',
                'firefox > 59',
                'ios_saf >= 6.1',
                'opera > 50',
                'safari > 12',
                'IE 11'
              ]
            : [
                '> 0.5%, last 2 versions, Firefox ESR, not dead',
                'chrome > 62',
                'firefox > 59',
                'ios_saf >= 10.3',
                'opera > 50',
                'safari > 12'
              ]
        }
      ]
    ]
  }),
  alias({
    entries: [
      { find: 'react', replacement: 'preact/compat' },
      { find: 'react-dom/test-utils', replacement: 'preact/test-utils' },
      { find: 'react-dom', replacement: 'preact/compat' },
      { find: 'react/jsx-runtime', replacement: 'preact/jsx-runtime' }
    ]
  }),
  replace({
    preventAssignment: true,
    'process.env.NODE_ENV': isProduction
      ? JSON.stringify('production')
      : JSON.stringify('development'),
    'process.env.CONTEXT_ID': JSON.stringify(pkg.name),
    'process.env.VERSION': JSON.stringify(pkg.version),
    __buildDate__: () => JSON.stringify(new Date())
  }),
  generatePackageJson({
    outputFolder: 'pkg',
    baseContents: pkg => ({
      name: pkg.name,
      main: pkg.main,
      dependencies: pkg.dependencies || {},
      peerDependencies: pkg.peerDependencies,
      peerDependenciesMeta: pkg.peerDependenciesMeta,
      types: pkg.types,
      exports: pkg.exports,
      sideEffects: pkg.sideEffects,
      version: pkg.version,
      type: 'module',
      license: pkg.license,
      author: pkg.author,
      repository: pkg.repository,
      publishConfig: pkg.publishConfig,
      bugs: pkg.bugs,
      homepage: pkg.homepage
    })
  }),
  isProduction &&
    terser({
      // Not in the `<script>` build: its only export is the top-level
      // `var FaableAuth`, which terser would remove as unused.
      toplevel: format !== 'iife',
      compress: {
        // 5 is the default if unspecified
        ecma: es5 ? 5 : 6
      }
    }),
  isProduction &&
    copy({
      targets: [{ src: 'README.md', dest: 'pkg' }]
    }),
  filesize()
]

const entrypoints = fs.readdirSync('./src/entrypoints')
const entrypointTargets = entrypoints.map(file => {
  const fileParts = file.split('.')
  // pop the extension
  fileParts.pop()

  let format = fileParts[fileParts.length - 1]
  // NOTE: Sadly we can't just use the file extensions as tsc won't compile things correctly
  if (['cjs', 'es', 'iife'].includes(format)) {
    fileParts.pop()
  } else {
    format = 'iife'
  }

  const fileName = fileParts.join('.')

  const pluginsForThisFile = plugins(fileName.includes('es5'), format)

  // we're allowed to console log in this file :)
  // eslint-disable-next-line no-console
  console.log(`Building ${fileName} in ${format} format`)

  return {
    input: `src/entrypoints/${file}`,
    output: [
      {
        file: `pkg/dist/${fileName}.js`,
        sourcemap: true,
        banner,
        ...(format === 'iife'
          ? {
              name: 'FaableAuth',
              format: 'iife'
              // globals: {
              //   preact: "preact",
              // },
            }
          : {}),
        ...(format === 'cjs' ? { exports: 'auto' } : {})
        // ...(format === "esm" ? { format: "esm", exports: "auto" } : {}),
      }
    ],
    plugins: pluginsForThisFile
  }
})

// One folder per entry with its own package.json (`react/package.json` →
// `../dist/react.js`), for resolvers that ignore `exports`: TypeScript with
// `"moduleResolution": "node"` and Metro before React Native 0.79.
const legacyResolution = {
  name: 'legacy-resolution',
  writeBundle() {
    for (const [entry, target] of Object.entries(pkg.exports)) {
      if (typeof target === 'string' || entry === '.') continue
      fs.outputJSONSync(
        `pkg/${entry.slice(2)}/package.json`,
        {
          type: 'module',
          sideEffects: false,
          main: target.default.replace('./', '../'),
          types: target.types.replace('./', '../')
        },
        { spaces: 2 }
      )
    }
  }
}

// `@faable/auth-js/nextjs` — server code (Route Handlers, middleware, Server
// Components), not a browser bundle: modern output, `jose` stays a runtime
// dependency and `next/*` is the host app's. Built from its own tsconfig so
// the ES5 settings of the browser bundles never touch it.
const nextjsTarget = {
  input: 'src/nextjs/index.ts',
  external: ['jose', 'next/headers', 'next/server'],
  output: [
    {
      file: 'pkg/dist/nextjs.js',
      format: 'es',
      sourcemap: true,
      banner
    }
  ],
  plugins: [
    typescript({
      tsconfig: './tsconfig.nextjs.json',
      sourceMap: true,
      outDir: './pkg/dist',
      declarationDir: 'pkg/dist/dts'
    }),
    replace({
      preventAssignment: true,
      'process.env.VERSION': JSON.stringify(pkg.version)
    }),
    isProduction && terser({ toplevel: true, compress: { ecma: 2020 } }),
    filesize()
  ]
}

// TypeScript writes the declarations with extensionless imports (`./lib/types`),
// and the package is ESM: with `"moduleResolution": "nodenext"` none of them
// resolves and every export is missing. Adds the extension; the other
// resolutions accept it too.
const declarationExtensions = {
  name: 'declaration-extensions',
  writeBundle() {
    const fix = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) fix(file)
        else if (file.endsWith('.d.ts')) {
          const before = fs.readFileSync(file, 'utf8')
          const after = before.replace(
            /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}(?:\/[^"']*)?)\2/g,
            (match, keyword, quote, target) => {
              const to = path.join(dir, target)
              const resolved = fs.existsSync(`${to}.d.ts`)
                ? `${target}.js`
                : fs.existsSync(path.join(to, 'index.d.ts'))
                  ? `${target}/index.js`
                  : target
              return `${keyword}${quote}${resolved}${quote}`
            }
          )
          if (after !== before) fs.writeFileSync(file, after)
        }
      }
    }
    fix('pkg/dist/dts')
  }
}

// `@faable/auth-js/react`. Not in `src/entrypoints`: those bundles alias `react`
// to `preact`, and the hooks must be the ones of the host app's React.
const reactTarget = {
  input: 'src/react/index.ts',
  external: ['react'],
  output: [
    {
      file: 'pkg/dist/react.js',
      format: 'es',
      sourcemap: true,
      banner: `${banner}\n'use client';`
    }
  ],
  plugins: [
    typescript({
      tsconfig: './tsconfig.react.json',
      sourceMap: true,
      outDir: './pkg/dist',
      declarationDir: 'pkg/dist/dts'
    }),
    // `directives: false`: terser drops `'use client'` as an unknown directive.
    isProduction &&
      terser({ toplevel: true, compress: { ecma: 2020, directives: false } }),
    // Last target: by now every entry has written its declarations.
    declarationExtensions,
    legacyResolution,
    filesize()
  ]
}

export default [...entrypointTargets, nextjsTarget, reactTarget]
