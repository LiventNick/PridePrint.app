import { lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import { ErrorProvider } from './contexts/ErrorContext';
import './App.css';

// Each tool is loaded only when it's opened, so the PDF libraries
// (pdf.js in particular) don't slow down the first page load.
const PosterOptimizer = lazy(() => import('./pages/PosterOptimizer'));
const ButtonPrinter = lazy(() => import('./pages/ButtonPrinter'));

function App() {
  return (
    <ErrorProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="poster-optimizer" element={<PosterOptimizer />} />
            <Route path="button-printer" element={<ButtonPrinter />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ErrorProvider>
  );
}

export default App;
