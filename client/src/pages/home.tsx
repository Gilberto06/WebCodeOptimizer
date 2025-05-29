import { useState } from 'react';
import PageHeader from '@/components/page-header';
import PageFooter from '@/components/page-footer';
import OptimizationForm from '@/components/optimization-form';
import OptimizationProgress from '@/components/optimization-progress';
import OptimizationResults from '@/components/optimization-results';
import { useOptimization } from '@/hooks/use-optimization';

export default function Home() {
  const [jobId, setJobId] = useState<number | null>(null);
  const { 
    startOptimization, 
    resetOptimization, 
    isOptimizing,
    optimizationComplete, 
    steps,
    results
  } = useOptimization({ jobId, setJobId });

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 font-sans text-gray-800">
      {/* Header */}
      <header className="bg-white shadow-sm border-b border-gray-200">
        <div className="container mx-auto px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-primary-600 h-6 w-6 mr-2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="16.2" y1="7.8" x2="2" y2="22" />
                <line x1="2" y1="2" x2="7.8" y2="7.8" />
              </svg>
              <h1 className="text-xl font-semibold text-gray-900">WebOptimizer</h1>
            </div>
            <div>
              <a href="#" className="text-sm text-gray-500 hover:text-primary-600 flex items-center">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 mr-1"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>Help</span>
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow py-6 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto">
          <PageHeader />
          
          <OptimizationForm 
            onSubmit={(url, optimizeImages, compressionLevel, downloadFonts, embedFonts, usePictureSources, optimizeJavaScript, optimizeLocalCssOnly, optimizeSingleCss, singleCssFileName, optimizeSingleJs, singleJsFileName) => 
              startOptimization(url, optimizeImages, compressionLevel, downloadFonts, embedFonts, usePictureSources, optimizeJavaScript, optimizeLocalCssOnly, optimizeSingleCss, singleCssFileName, optimizeSingleJs, singleJsFileName)
            }
            isOptimizing={isOptimizing}
          />
          
          {(isOptimizing || optimizationComplete) && (
            <OptimizationProgress 
              isOptimizing={isOptimizing}
              steps={steps}
            />
          )}
          
          {optimizationComplete && (
            <OptimizationResults 
              results={results}
              onReset={resetOptimization}
              jobId={jobId}
            />
          )}
        </div>
      </main>

      <PageFooter />
    </div>
  );
}
