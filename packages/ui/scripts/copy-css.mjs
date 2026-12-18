// Copies the CSS entry points next to the compiled JS so apps can import
// `@storeforge/ui/tokens.css` and `@storeforge/ui/theme.css` from dist.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'dist'), { recursive: true });
for (const file of ['tokens.css', 'theme.css']) {
  copyFileSync(join(root, 'src', file), join(root, 'dist', file));
}
