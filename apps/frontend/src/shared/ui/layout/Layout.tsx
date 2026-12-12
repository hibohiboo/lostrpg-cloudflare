import { Layout as UILayout } from '@lostrpg/ui/index';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';

// ライフパスはゲームの画面なので、サイトのヘッダーを出さず、本文を画面の端まで広げる
const GAME_PATHS = ['/lifepath'];

export function Layout() {
  const { pathname } = useLocation();
  return (
    <UILayout
      hideHeader={GAME_PATHS.includes(pathname)}
      fullWidth={GAME_PATHS.includes(pathname)}
    >
      <Outlet />
      <ScrollRestoration />
    </UILayout>
  );
}
