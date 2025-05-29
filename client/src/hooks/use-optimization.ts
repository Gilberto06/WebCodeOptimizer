import { useState, useEffect } from 'react';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import { OptimizationProgress, OptimizationResult, StepStatus } from '@shared/schema';

interface UseOptimizationProps {
  jobId: number | null;
  setJobId: (jobId: number | null) => void;
}

export function useOptimization({ jobId, setJobId }: UseOptimizationProps) {
  const { toast } = useToast();
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizationComplete, setOptimizationComplete] = useState(false);
  const [pollInterval, setPollInterval] = useState<NodeJS.Timeout | null>(null);
  const [results, setResults] = useState<OptimizationResult | null>(null);
  
  // Initialize steps with default values
  const [steps, setSteps] = useState<OptimizationProgress['steps']>({
    js: { status: 'pending' },
    css: { status: 'pending' },
    html: { status: 'pending' },
    package: { status: 'pending' }
  });

  // Start the optimization process
  const startOptimization = async (url: string, optimizeImages: boolean, compressionLevel: number, downloadFonts: boolean, embedFonts: boolean, usePictureSources: boolean, optimizeJavaScript: boolean, optimizeLocalCssOnly: boolean, optimizeSingleCss: boolean, singleCssFileName: string, optimizeSingleJs: boolean, singleJsFileName: string) => {
    try {
      setIsOptimizing(true);
      setOptimizationComplete(false);
      setResults(null);
      
      // Reset steps - only include JavaScript step if optimization is enabled
      setSteps({
        ...(optimizeJavaScript ? { js: { status: 'pending' } } : {}),
        css: { status: 'pending' },
        html: { status: 'pending' },
        ...(optimizeImages ? { images: { status: 'pending' } } : {}),
        package: { status: 'pending' }
      });

      // Send optimization request
      const response = await apiRequest('POST', '/api/optimize', {
        url,
        optimizeImages,
        compressionLevel,
        downloadFonts,
        embedFonts,
        usePictureSources,
        optimizeJavaScript,
        optimizeLocalCssOnly,
        optimizeSingleCss: optimizeSingleCss,
        singleCssFileName: singleCssFileName,
        optimizeSingleJs: optimizeSingleJs,
        singleJsFileName: singleJsFileName
      });
      
      const data = await response.json();
      setJobId(data.jobId);
      
      // Start polling for updates
      startPolling(data.jobId);
    } catch (error) {
      console.error('Error starting optimization:', error);
      setIsOptimizing(false);
      
      toast({
        title: 'Optimization Failed',
        description: error instanceof Error ? error.message : 'Failed to start optimization',
        variant: 'destructive'
      });
    }
  };

  // Reset the optimization state
  const resetOptimization = () => {
    setJobId(null);
    setIsOptimizing(false);
    setOptimizationComplete(false);
    setResults(null);
    
    // Reset steps
    setSteps({
      js: { status: 'pending' },
      css: { status: 'pending' },
      html: { status: 'pending' },
      package: { status: 'pending' }
    });
    
    // Stop polling
    if (pollInterval) {
      clearInterval(pollInterval);
      setPollInterval(null);
    }
  };

  // Start polling for job status updates
  const startPolling = (id: number) => {
    // Clear any existing polling
    if (pollInterval) {
      clearInterval(pollInterval);
    }
    
    // Set up new polling
    const interval = setInterval(async () => {
      try {
        const response = await fetch(`/api/optimize/${id}`);
        
        if (!response.ok) {
          throw new Error(`Failed to get optimization status: ${response.status}`);
        }
        
        const progress: OptimizationProgress = await response.json();
        
        // Update steps
        setSteps(progress.steps);
        
        // Check if optimization is complete
        if (progress.status === 'completed') {
          // Stop polling
          clearInterval(interval);
          setPollInterval(null);
          
          // Fetch results
          fetchResults(id);
        } else if (progress.status === 'failed') {
          // Stop polling on failure
          clearInterval(interval);
          setPollInterval(null);
          setIsOptimizing(false);
          
          toast({
            title: 'Optimization Failed',
            description: progress.error || 'The optimization process failed. Please try again.',
            variant: 'destructive'
          });
        }
      } catch (error) {
        console.error('Error polling for updates:', error);
        // Don't stop polling on intermittent errors
      }
    }, 2000); // Poll every 2 seconds
    
    setPollInterval(interval);
  };

  // Fetch optimization results
  const fetchResults = async (id: number) => {
    try {
      const response = await fetch(`/api/optimize/${id}/results`);
      
      if (!response.ok) {
        throw new Error(`Failed to get optimization results: ${response.status}`);
      }
      
      const resultData: OptimizationResult = await response.json();
      
      setResults(resultData);
      setIsOptimizing(false);
      setOptimizationComplete(true);
      
      toast({
        title: 'Optimization Complete',
        description: 'Your webpage has been successfully optimized.'
      });
    } catch (error) {
      console.error('Error fetching results:', error);
      setIsOptimizing(false);
      
      toast({
        title: 'Error',
        description: 'Failed to fetch optimization results.',
        variant: 'destructive'
      });
    }
  };

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, [pollInterval]);

  // Resume polling if jobId is set (e.g., after page refresh)
  useEffect(() => {
    if (jobId && !isOptimizing && !optimizationComplete && !pollInterval) {
      startPolling(jobId);
      setIsOptimizing(true);
    }
  }, [jobId, isOptimizing, optimizationComplete, pollInterval]);

  return {
    startOptimization,
    resetOptimization,
    isOptimizing,
    optimizationComplete,
    steps,
    results
  };
}
