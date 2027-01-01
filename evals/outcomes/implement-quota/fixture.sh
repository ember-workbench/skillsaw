#!/bin/bash
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/../lib/workspace.sh"
start_repo
mkdir -p src test
cat >src/quota.js <<'FILE'
// The storage of a team, in megabytes.
export function usedOf(files) {
  return files.reduce((sum, file) => sum + file.size, 0)
}
FILE
cat >test/quota.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { usedOf } from '../src/quota.js'

test('the storage of a team is the sum of its files', () => {
  assert.equal(usedOf([{ size: 2 }, { size: 3 }]), 5)
})
FILE
commit 'Add the storage of a team'
git tag start
add_probe "$here"
