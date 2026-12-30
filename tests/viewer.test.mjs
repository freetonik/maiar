import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

async function withModules(run) {
  const server = await createServer({ logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' })
  try {
    return await run(server)
  } finally {
    await server.close()
  }
}

test('language detection, balanced highlighting, LRU cache, match marks and HAST conversion', async () => {
  await withModules(async server => {
    const code = await server.ssrLoadModule('/src/code.tsx')
    const cases = [
      ['src/app.tsx', 'typescript'],
      ['src/view.jsx', 'javascript'],
      ['server/live.mjs', 'javascript'],
      ['scripts/build.cjs', 'javascript'],
      ['web/Page.vue', 'xml'],
      ['.github/ci.yml', 'yaml'],
      ['bin/run.sh', 'bash'],
      ['env.zsh', 'bash'],
      ['include/api.h', 'c'],
      ['include/api.hpp', 'cpp'],
      ['src/main.rs', 'rust'],
      ['tools/gen.py', 'python'],
      ['Rakefile.rb', 'ruby'],
      ['Cargo.toml', 'ini'],
      ['README.md', 'markdown'],
      ['index.html', 'xml'],
      ['Dockerfile', 'dockerfile'],
      ['docker/Dockerfile.prod', 'dockerfile'],
      ['Makefile', 'makefile'],
      ['dir/GNUmakefile', 'makefile'],
    ]
    for (const [path, expected] of cases) {
      assert.equal(code.languageForPath(path), expected, `expected ${expected} for ${path}`)
    }
    assert.equal(code.languageForPath('LICENSE'), undefined)
    assert.equal(code.languageFor('plaintext'), undefined)

    const sample = '/* multi\nline comment */\nconst n = 42'
    const first = code.highlightLines(sample, 'src/demo.tsx')
    assert.equal(first.length, 3)
    assert.match(first[0], /<span class="hljs-comment">\/\* multi<\/span>/)
    assert.match(first[1], /<span class="hljs-comment">line comment \*\/<\/span>/)
    assert.match(first[2], /hljs-keyword/)
    // LRU returns exact cached result on repeat calls
    assert.equal(code.highlightLines(sample, 'src/demo.tsx'), first)

    const block = code.highlightCode('const x = 1', 'tsx')
    assert.match(block, /hljs-keyword/)
    assert.equal(code.highlightCode('const x = 1', 'tsx'), block)

    // Cross-tag and entity-aware find highlighting keeps balanced HTML
    const rawHtml = '<span class="hljs-keyword">if</span> (a &lt; b)'
    const marked = code.markMatchesInHtml(rawHtml, [
      { col: 1, len: 3, active: true },
      { col: 6, len: 3, active: false },
    ])
    assert.match(marked, /<mark class="svMatch active">f<\/mark><\/span><mark class="svMatch active"> \(<\/mark>/)
    assert.match(marked, /<mark class="svMatch">&lt; b<\/mark>/)

    const nodes = code.htmlToTokenNodes('<span class="hljs-keyword">return</span> a &amp; b')
    assert.equal(nodes[0].type, 'element')
    assert.deepEqual(nodes[0].properties.className, ['hljs-keyword'])
    assert.equal(nodes[1].value, ' a & b')
  })
})

test('CodeBlock, Snippet, Formatted and Worktree render expected structure', async () => {
  await withModules(async server => {
    const { CodeBlock, Snippet } = await server.ssrLoadModule('/src/code.tsx')
    const { Formatted } = await server.ssrLoadModule('/src/markdown.tsx')
    const { default: Worktree } = await server.ssrLoadModule('/src/worktree-view.tsx')

    const cbHtml = renderToStaticMarkup(React.createElement(CodeBlock, { code: 'const x = 1', lang: 'tsx' }))
    assert.match(cbHtml, /codeLang">tsx</)
    assert.match(cbHtml, /hljs-keyword/)
    assert.match(cbHtml, />Copy</)
    assert.match(cbHtml, />Copied</)

    const snipHtml = renderToStaticMarkup(React.createElement(Snippet, { path: 'a.ts', start: 42, code: 'const a = 1\nconst b = 2' }))
    assert.match(snipHtml, /snippetNum"[^>]*>42</)
    assert.match(snipHtml, /snippetNum"[^>]*>43</)
    assert.match(snipHtml, /hljs-keyword/)

    const diffSnipHtml = renderToStaticMarkup(React.createElement(Snippet, { path: 'a.ts', diff: true, code: '-const a = 1\n+const a = 2' }))
    assert.match(diffSnipHtml, /snippetDel/)
    assert.match(diffSnipHtml, /snippetAdd/)
    assert.doesNotMatch(diffSnipHtml, /snippetNum/)

    const mdFull = renderToStaticMarkup(React.createElement(Formatted, { text: '```ts\nconst ok = true\n```' }))
    assert.match(mdFull, /class="codeBlock hasLang"/)
    const mdPreview = renderToStaticMarkup(React.createElement(Formatted, { text: '```ts\nconst ok = true\n```', preview: true }))
    assert.doesNotMatch(mdPreview, /codeBlock/)

    const cleanWt = renderToStaticMarkup(React.createElement(Worktree, { text: '', choose: () => {} }))
    assert.match(cleanWt, /Working tree clean/)

    const patch = `diff --git a/src/demo.ts b/src/demo.ts
index 1111111..2222222 100644
--- a/src/demo.ts
+++ b/src/demo.ts
@@ -1,2 +1,2 @@
-const oldVal = 1
+const newVal = 2
 export {}
`
    const dirtyWt = renderToStaticMarkup(React.createElement(Worktree, { text: patch, choose: () => {} }))
    assert.match(dirtyWt, /wtFileName">demo\.ts</)
    assert.match(dirtyWt, /wtFileDir">src</)
    assert.match(dirtyWt, /wtBarAdd/)
    assert.match(dirtyWt, /wtBarDel/)
    assert.match(dirtyWt, /hljs-keyword/)
  })
})
