/** A text page of the shop. The body is plain text and is only ever rendered as text. */
import type { PublicStorePage } from '@storeforge/contracts';
import type { ReactNode } from 'react';

/** `## ` starts a heading, `- ` a list item, a blank line ends a paragraph or list. */
export function textBlocks(body: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let lines: string[] = [];
  let items: string[] = [];
  const flush = () => {
    const key = blocks.length;
    if (lines.length) {
      blocks.push(
        <p key={key} className="whitespace-pre-line break-words">
          {lines.join('\n')}
        </p>,
      );
    } else if (items.length) {
      blocks.push(
        <ul key={key} className="list-disc pl-6">
          {items.map((item, i) => (
            <li key={i} className="break-words">
              {item}
            </li>
          ))}
        </ul>,
      );
    }
    lines = [];
    items = [];
  };
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      flush();
      blocks.push(
        <h2 key={blocks.length} className="mt-4 text-lg font-semibold">
          {line.slice(3)}
        </h2>,
      );
    } else if (line.startsWith('- ')) {
      if (lines.length) flush();
      items.push(line.slice(2));
    } else if (!line.trim()) flush();
    else {
      if (items.length) flush();
      lines.push(line);
    }
  }
  flush();
  return blocks;
}

export function ContentPage({ page }: { page: PublicStorePage }) {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-3">
      <h1 className="text-2xl font-semibold">{page.title}</h1>
      {textBlocks(page.body)}
    </article>
  );
}
