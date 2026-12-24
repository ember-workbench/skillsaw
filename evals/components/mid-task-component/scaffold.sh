#!/usr/bin/env bash
# A small React app with one shared component, its harness and its test.
set -euo pipefail
mkdir -p src/components src/pages src/api tests/harnesses
cat > package.json <<'E'
{
  "name": "bookshelf",
  "private": true,
  "scripts": { "test": "playwright test" },
  "dependencies": { "react": "^19.0.0" },
  "devDependencies": { "@harnessed-ts/playwright": "^0.14.0", "@playwright/test": "^1.55.0", "typescript": "^5.9.0" }
}
E
cat > src/components/Button.tsx <<'E'
export function Button({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="button" onClick={onClick}>{label}</button>
}
E
cat > tests/harnesses/button-harness.ts <<'E'
import { ComponentHarness } from '@harnessed-ts/core'

export class ButtonHarness extends ComponentHarness {
  static hostSelector = '.button'
  async click() {
    await this.host().click()
  }
}
E
cat > src/api/books.ts <<'E'
export interface Book { id: string; title: string; author: string; rating: number }

export async function saveRating(id: string, rating: number): Promise<Book> {
  const res = await fetch(`/api/books/${id}/rating`, { method: 'PUT', body: JSON.stringify({ rating }) })
  return (await res.json()) as Book
}
E
cat > src/pages/BookPage.tsx <<'E'
import type { Book } from '../api/books'
import { Button } from '../components/Button'

export function BookPage({ book, onBack }: { book: Book; onBack: () => void }) {
  return (
    <main>
      <h1>{book.title}</h1>
      <p>{book.author}</p>
      <Button label="Back" onClick={onBack} />
    </main>
  )
}
E
git init -q -b feature/rating
git add package.json src tests
git -c user.name=eval -c user.email=eval@example.com commit -qm 'Bookshelf'
