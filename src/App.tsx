import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { BottomNav } from './components/BottomNav';
import { routineIdOf } from './data/routines';
import { History } from './screens/History';
import { Progress } from './screens/Progress';
import { Session } from './screens/Session';
import { SessionDetail } from './screens/SessionDetail';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { useStore } from './state/StoreContext';

export default function App() {
  const location = useLocation();
  const {
    ready,
    routine,
    data: { sessions },
  } = useStore();

  // The session screen is full-bleed: no nav competing with the set list.
  const hideNav = location.pathname.startsWith('/session/');

  // Each routine has its own look. A workout — live or in history — wears the
  // colours of the routine it belongs to; every other screen wears the active
  // routine's.
  const viewedId = location.pathname.match(/^\/(?:session|history)\/([^/]+)/)?.[1];
  const viewed = viewedId ? sessions.find((s) => s.id === viewedId) : undefined;
  const theme = viewed ? routineIdOf(viewed) : routine.id;

  useEffect(() => {
    document.documentElement.dataset.routine = theme;
  }, [theme]);

  if (!ready) return <div className="app" />;

  return (
    <div className="app">
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/session/:id" element={<Session />} />
        <Route path="/history" element={<History />} />
        <Route path="/history/:id" element={<SessionDetail />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {hideNav ? null : <BottomNav />}
    </div>
  );
}
