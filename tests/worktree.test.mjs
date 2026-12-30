import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseWorkingTree, worktreeSelection } from '../src/worktree.ts'

const patch = `diff --git a/lib.ts b/lib.ts
index abc1234..1234abc 100644
--- a/lib.ts
+++ b/lib.ts
@@ -5,2 +5,2 @@
-old
+new
 context
@@ -40 +40 @@
-return false
+return true
diff --git a/obsolete b/obsolete
deleted file mode 100644
index abc1234..0000000
--- a/obsolete
+++ /dev/null
@@ -1,2 +0,0 @@
-removed
-more
`

test('worktree selections retain signs, line numbers and boundaries between hunks', () => {
  const [file,removed] = parseWorkingTree(patch)
  assert.equal(file.added,2)
  assert.equal(file.removed,2)
  const part = worktreeSelection(file,'I5','D5')
  assert.equal(part.text,'-old\n+new')
  assert.deepEqual(part.keys,['D5','I5'])
  assert.equal(part.range.diffLabel,'−5 +5')
  assert.match(worktreeSelection(file,'N6','I40').text,/ context\n@@ -40 \+40 @@\n-return false\n\+return true/)
  assert.equal(removed.path,'obsolete')
  assert.deepEqual(worktreeSelection(removed,'D1','D2').range,{path:'obsolete',start:1,end:2,diffLabel:'−1–2'})
  assert.equal(worktreeSelection(removed,'D1','I5'),undefined)
  assert.deepEqual(parseWorkingTree(''),[])
})
