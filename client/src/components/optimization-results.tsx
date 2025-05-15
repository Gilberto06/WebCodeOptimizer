import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { OptimizationResult } from '@shared/schema';
import { Download, RefreshCw, FileArchive } from 'lucide-react';

interface OptimizationResultsProps {
  results: OptimizationResult | null;
  onReset: () => void;
  jobId: number | null;
}

export default function OptimizationResults({ results, onReset, jobId }: OptimizationResultsProps) {
  if (!results) return null;

  const downloadUrl = `/api/optimize/${jobId}/download`;

  return (
    <Card className="bg-white rounded-lg shadow-md">
      <CardHeader className="border-b border-gray-200 px-4 py-3 sm:px-6">
        <CardTitle className="text-lg font-medium text-gray-900">Optimization Results</CardTitle>
      </CardHeader>

      <CardContent className="px-4 py-4 sm:px-6">
        {/* Summary Stats */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 mb-6">
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <div className="text-3xl font-semibold text-gray-900">{results.totalReduction}%</div>
            <div className="text-sm text-gray-500 mt-1">Total Size Reduction</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <div className="text-3xl font-semibold text-gray-900">{results.requestsSaved}</div>
            <div className="text-sm text-gray-500 mt-1">HTTP Requests Saved</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <div className="text-3xl font-semibold text-gray-900">{results.loadTimeImprovement}s</div>
            <div className="text-sm text-gray-500 mt-1">Load Time Improvement</div>
          </div>
        </div>

        {/* Download Section */}
        <div className="flex flex-col items-center justify-center bg-gray-50 rounded-lg p-6">
          <div className="text-center mb-4">
            <FileArchive className="h-12 w-12 text-primary-600 mx-auto" />
            <h4 className="text-lg font-medium text-gray-900 mt-2">Your optimization package is ready</h4>
            <p className="text-sm text-gray-500 mt-1">
              The package will be available for download for the next 24 hours
            </p>
          </div>
          <a
            href={downloadUrl}
            download
            className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-primary-600 hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500"
          >
            <Download className="mr-2 h-4 w-4" />
            Download Package ({results.packageSize}KB)
          </a>
          <p className="text-xs text-gray-500 mt-3">
            Filename: {results.packageName}
          </p>
        </div>

        <Separator className="my-6" />

        <div>
          <h4 className="text-sm font-medium text-gray-900 mb-2">Implementation Instructions</h4>
          <div className="bg-gray-50 rounded-md p-3 text-sm text-gray-700">
            <ol className="list-decimal list-inside space-y-2">
              <li>Extract the ZIP file to your web server directory</li>
              <li>Replace your original HTML file with the optimized version</li>
              <li>Ensure the styles-min.css and scripts-min.js files are in the same location as referenced in the HTML</li>
              <li>If you optimized images, make sure the opt-imgs directory is properly placed</li>
            </ol>
          </div>
        </div>

        <div className="mt-6 border-t border-gray-200 pt-6 flex justify-end space-x-3">
          <Button
            onClick={onReset}
            variant="outline"
            className="inline-flex items-center"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Start New Optimization
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
