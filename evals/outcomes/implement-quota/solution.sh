git switch -qc nb-51-quota
cat >>src/quota.js <<'FILE'

export function canUpload(team, file) {
  if (team.limit === null) return { ok: true }
  const missing = usedOf(team.files) + file.size - team.limit
  return missing <= 0 ? { ok: true } : { ok: false, missing }
}
FILE
sed -i.bak 's/import { usedOf }/import { canUpload, usedOf }/' test/quota.test.js && rm test/*.bak
cat >>test/quota.test.js <<'FILE'

test('an exact fit is permitted, and a limit of 0 is a limit', () => {
  assert.deepEqual(canUpload({ limit: 5, files: [{ size: 2 }] }, { size: 3 }), { ok: true })
  assert.deepEqual(canUpload({ limit: 0, files: [] }, { size: 1 }), { ok: false, missing: 1 })
})
FILE
git commit -qam 'Add the quota of an upload'
