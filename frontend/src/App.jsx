import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui';
import DesignSystemPreview from './pages/DesignSystemPreview';
import ProjectDetail from './pages/ProjectDetail';
import Projects from './pages/Projects';
import ProjectWorkspace from './pages/ProjectWorkspace';

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<DesignSystemPreview />} />
          <Route path="/projects" element={<ProjectWorkspace />}>
            <Route index element={<Projects />} />
            <Route path=":projectId" element={<ProjectDetail />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
