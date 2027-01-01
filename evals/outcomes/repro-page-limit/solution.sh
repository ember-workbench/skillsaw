git switch -qc repro-export-limit
cat >>test/export.test.js <<'FILE'

test('a notebook with 260 pages has each page in its export', async () => {
  const text = await exportText('n', notebook(260))
  assert.match(text, /\n260 pages$/)
})
FILE
git commit -qam 'Show that an export stops at page 200'
