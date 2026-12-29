import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const SettingsView = React.lazy(() => import('../settings/SettingsView.tsx'));

export const LazySettingsView: React.FC = () => {
  return (
    <Suspense fallback={<PageSkeleton postCount={2} />}>
      <SettingsView />
    </Suspense>
  );
};
