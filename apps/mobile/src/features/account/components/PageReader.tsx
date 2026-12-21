/**
 * A store text page (privacy, terms, returns, about) in a bottom sheet. The body is plain text
 * from `GET /store/pages/{slug}`, read as on the web: `## ` starts a heading, `- ` a list item, a
 * blank line ends a paragraph. It is only ever shown as text.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { BottomSheet, ErrorState, Skeleton, SkeletonGroup, Text, useTheme } from '@/ui';
import { useStorePage, type StorePageSlug } from '../api';

export function textBlocks(body: string, gap: number): ReactNode[] {
  const blocks: ReactNode[] = [];
  let lines: string[] = [];
  let items: string[] = [];
  const flush = () => {
    const key = `b${blocks.length}`;
    if (lines.length) {
      blocks.push(
        <Text key={key} variant="body" selectable>
          {lines.join('\n')}
        </Text>,
      );
    } else if (items.length) {
      blocks.push(
        <View key={key} accessibilityRole="list" style={{ gap: gap / 2 }}>
          {items.map((item, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: gap }}>
              <Text variant="body" tone="secondary" importantForAccessibility="no">
                •
              </Text>
              <Text variant="body" style={{ flex: 1 }} selectable>
                {item}
              </Text>
            </View>
          ))}
        </View>,
      );
    }
    lines = [];
    items = [];
  };
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      flush();
      blocks.push(
        <Text key={`h${blocks.length}`} variant="titleSm" header>
          {line.slice(3)}
        </Text>,
      );
    } else if (line.startsWith('- ')) {
      if (lines.length) flush();
      items.push(line.slice(2));
    } else if (!line.trim()) {
      flush();
    } else {
      if (items.length) flush();
      lines.push(line);
    }
  }
  flush();
  return blocks;
}

export function PageReader({
  slug,
  label,
  visible,
  onClose,
}: {
  /** The page to show; kept while the sheet slides away so it does not flash. */
  slug: StorePageSlug | null;
  label: string;
  visible: boolean;
  onClose: () => void;
}) {
  const { spacing } = useTheme();
  const page = useStorePage(slug);
  return (
    <BottomSheet
      visible={visible && slug !== null}
      onClose={onClose}
      title={page.data?.title ?? label}
    >
      {page.isPending ? (
        <SkeletonGroup label={`Loading ${label}`} style={{ gap: spacing[2] }}>
          <Skeleton width="60%" height={22} />
          <Skeleton height={14} />
          <Skeleton height={14} />
          <Skeleton width="80%" height={14} />
          <Skeleton height={14} />
        </SkeletonGroup>
      ) : page.isError ? (
        <ErrorState error={page.error} onRetry={() => void page.refetch()} />
      ) : (
        <View style={{ gap: spacing[3] }}>{textBlocks(page.data.body, spacing[2])}</View>
      )}
    </BottomSheet>
  );
}
