import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const QelariView = React.lazy(() => import('../qelari/QelariView.tsx').then((mod) => ({ default: mod.QelariView })));

interface LazyQelariViewProps {
  accountId: string;
  onExit: () => void;
}

export const LazyQelariView: React.FC<LazyQelariViewProps> = ({
  accountId,
  onExit,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={2} />}>
      <QelariView accountId={accountId} onExit={onExit} />
    </Suspense>
  );
};
