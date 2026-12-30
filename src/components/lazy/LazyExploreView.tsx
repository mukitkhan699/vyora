import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const ExploreView = React.lazy(() => import('../explore/ExploreView.tsx').then((mod) => ({ default: mod.ExploreView })));

interface LazyExploreViewProps {
  initialQuery?: string;
  onPostClick: (post: any) => void;
  onReplyClick: (post: any) => void;
  onUserClick: (username: string) => void;
  onTagClick: (tag: string) => void;
}

export const LazyExploreView: React.FC<LazyExploreViewProps> = ({
  initialQuery,
  onPostClick,
  onReplyClick,
  onUserClick,
  onTagClick,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={3} />}>
      <ExploreView
        initialQuery={initialQuery}
        onPostClick={onPostClick}
        onReplyClick={onReplyClick}
        onUserClick={onUserClick}
        onTagClick={onTagClick}
      />
    </Suspense>
  );
};
