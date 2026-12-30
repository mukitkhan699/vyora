import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const BookmarksView = React.lazy(() => import('../bookmarks/BookmarksView.tsx').then((mod) => ({ default: mod.BookmarksView })));

interface LazyBookmarksViewProps {
  onPostClick: (post: any) => void;
  onReplyClick: (post: any) => void;
  onUserClick: (username: string) => void;
  onTagClick: (tag: string) => void;
}

export const LazyBookmarksView: React.FC<LazyBookmarksViewProps> = ({
  onPostClick,
  onReplyClick,
  onUserClick,
  onTagClick,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={3} />}>
      <BookmarksView
        onPostClick={onPostClick}
        onReplyClick={onReplyClick}
        onUserClick={onUserClick}
        onTagClick={onTagClick}
      />
    </Suspense>
  );
};
