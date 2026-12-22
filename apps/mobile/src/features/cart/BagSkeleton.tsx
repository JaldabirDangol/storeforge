import { View } from 'react-native';
import { Skeleton, SkeletonGroup, useTheme } from '@/ui';

/** The bag's shape while the first answer loads. */
export function BagSkeleton({ rows = 3 }: { rows?: number }) {
  const { spacing } = useTheme();
  return (
    <SkeletonGroup label="Loading your bag" style={{ paddingHorizontal: spacing[4] }}>
      {Array.from({ length: rows }, (_, i) => (
        <View
          key={i}
          style={{ flexDirection: 'row', gap: spacing[3], paddingVertical: spacing[4] }}
        >
          <Skeleton width={88} height={110} radius="md" />
          <View style={{ flex: 1, gap: spacing[2] }}>
            <Skeleton width="75%" height={18} />
            <Skeleton width="40%" height={14} />
            <Skeleton width={132} height={44} style={{ marginTop: spacing[2] }} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}
