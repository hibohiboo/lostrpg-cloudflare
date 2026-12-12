import { Layout as UILayout } from '@lostrpg/ui/index';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';

// ライフパスはゲームの画面なので、サイトのヘッダーを出さない
const PATHS_WITHOUT_HEADER = ['/lifepath'];

export function Layout() {
  const { pathname } = useLocation();
  return (
    <UILayout hideHeader={PATHS_WITHOUT_HEADER.includes(pathname)}>
      <Outlet />
      <ScrollRestoration />
    </UILayout>
  );
}
