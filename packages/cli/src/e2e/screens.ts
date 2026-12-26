// Which changed files are a part of a screen? `e2e verify` wants a comparison with a design when the
// branch changes one. The globs are `tests.visual.ui` of the config, else UI_FILES.
import { matchesAny } from '../ladder/glob'

/** The files of a screen in the common frameworks. */
export const UI_FILES = [
  ...['tsx', 'jsx', 'vue', 'svelte', 'gts', 'gjs', 'hbs', 'erb', 'css', 'scss', 'less'].map(
    ext => `**/*.${ext}`,
  ),
  '**/templates/**/*.html',
]

/** The tests and the stories of a screen: a user does not see them. */
const NOT_UI = ['**/*.test.*', '**/*.spec.*', '**/*.stories.*', '**/tests/**', '**/e2e/**']

/** The files of `files` that are a part of a screen. */
export const screenFiles = (files: readonly string[], globs: readonly string[] = UI_FILES) =>
  files.filter(f => matchesAny(f, globs) && !matchesAny(f, NOT_UI))
