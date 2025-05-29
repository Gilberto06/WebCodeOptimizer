import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { RotateCw, Link } from 'lucide-react';

interface OptimizationFormProps {
  onSubmit: (url: string, optimizeImages: boolean, compressionLevel: number, downloadFonts: boolean, embedFonts: boolean, usePictureSources: boolean, optimizeJavaScript: boolean, optimizeLocalCssOnly: boolean, optimizeSingleCss: boolean, singleCssFileName: string, optimizeSingleJs: boolean, singleJsFileName: string) => void;
  isOptimizing: boolean;
}

export default function OptimizationForm({ onSubmit, isOptimizing }: OptimizationFormProps) {
  const [url, setUrl] = useState('');
  const [optimizeImages, setOptimizeImages] = useState(true);
  const [compressionLevel, setCompressionLevel] = useState(80);
  const [downloadFonts, setDownloadFonts] = useState(false);
  const [embedFonts, setEmbedFonts] = useState(false);
  const [usePictureSources, setUsePictureSources] = useState(false);
  const [optimizeJavaScript, setOptimizeJavaScript] = useState(false);
  const [optimizeAllCss, setOptimizeAllCss] = useState(false);
  const [optimizeLocalCssOnly, setOptimizeLocalCssOnly] = useState(false);
  const [optimizeSingleCss, setOptimizeSingleCss] = useState(false);
  const [singleCssFileName, setSingleCssFileName] = useState('');
  const [optimizeSingleJs, setOptimizeSingleJs] = useState(false);
  const [singleJsFileName, setSingleJsFileName] = useState('');

  const handleSubmit = () => {
    if (url) {
      // For single JS optimization, we need to enable JavaScript optimization in the backend
      const shouldOptimizeJS = optimizeJavaScript || optimizeSingleJs;
      // For CSS, pass the existing flags that the backend expects
      const shouldOptimizeLocalCssOnly = optimizeLocalCssOnly;
      const shouldOptimizeSingleCss = optimizeSingleCss;
      
      onSubmit(url, optimizeImages, compressionLevel, downloadFonts, embedFonts, usePictureSources, shouldOptimizeJS, shouldOptimizeLocalCssOnly, shouldOptimizeSingleCss, singleCssFileName, optimizeSingleJs, singleJsFileName);
    }
  };

  return (
    <Card className="bg-white mb-6">
      <CardContent className="p-4 sm:p-6">
        <h3 className="text-lg font-medium text-gray-900 mb-4">Webpage to Optimize</h3>
        
        <div className="mb-4">
          <Label htmlFor="url" className="block text-sm font-medium text-gray-700 mb-1">URL</Label>
          <div className="relative rounded-md shadow-sm">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Link className="h-4 w-4 text-gray-400" />
            </div>
            <Input
              type="url"
              id="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="pl-10 pr-12"
            />
            {url && (
              <div className="absolute inset-y-0 right-0 flex items-center">
                <Button 
                  onClick={() => setUrl('')}
                  type="button" 
                  variant="ghost"
                  size="sm"
                  className="h-full px-2 rounded-none"
                >
                  <span className="sr-only">Clear</span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4 text-gray-400 hover:text-gray-600"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </Button>
              </div>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500">Enter the complete URL of the webpage you want to optimize</p>
        </div>

        <div className="mb-5 space-y-4">
          <div className="grid grid-cols-1 gap-y-4 sm:grid-cols-2 sm:gap-x-6">
            <div>
              <div className="flex items-center space-x-2">
                <Checkbox 
                  id="optimizeImages" 
                  checked={optimizeImages}
                  onCheckedChange={(checked) => setOptimizeImages(checked === true)}
                />
                <Label htmlFor="optimizeImages" className="text-sm text-gray-700">
                  Optimize Images
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Compress and convert images to WebP format</p>
            </div>

            {optimizeImages && (
              <div className="transition-all duration-200 ease-in-out">
                <Label htmlFor="compressionLevel" className="block text-sm font-medium text-gray-700 mb-1">
                  Compression Level
                </Label>
                <div className="flex items-center space-x-2">
                  <Slider
                    id="compressionLevel"
                    value={[compressionLevel]}
                    min={1}
                    max={100}
                    step={1}
                    onValueChange={(value) => setCompressionLevel(value[0])}
                    className="w-full"
                  />
                  <span className="text-sm font-medium w-8 text-gray-700">{compressionLevel}</span>
                </div>
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>Lower Quality</span>
                  <span>Higher Quality</span>
                </div>
              </div>
            )}
          </div>

          {optimizeImages && (
            <div className="transition-all duration-200 ease-in-out">
              <div className="flex items-center space-x-2">
                <Checkbox 
                  id="usePictureSources" 
                  checked={usePictureSources}
                  onCheckedChange={(checked) => setUsePictureSources(checked === true)}
                />
                <Label htmlFor="usePictureSources" className="text-sm text-gray-700">
                  Use picture sources
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Replace img tags with picture elements for WebP support</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-y-4 sm:grid-cols-2 sm:gap-x-6">
          </div>

          <div className="grid grid-cols-1 gap-y-4 sm:grid-cols-2 sm:gap-x-6">
            <div>
              <div className="flex items-center space-x-2">
                <Checkbox 
                  id="downloadFonts" 
                  checked={downloadFonts}
                  onCheckedChange={(checked) => setDownloadFonts(checked === true)}
                />
                <Label htmlFor="downloadFonts" className="text-sm text-gray-700">
                  Download Fonts
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Download web fonts and update CSS paths</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <Checkbox 
                  id="embedFonts" 
                  checked={embedFonts}
                  onCheckedChange={(checked) => setEmbedFonts(checked === true)}
                />
                <Label htmlFor="embedFonts" className="text-sm text-gray-700">
                  Embed Fonts in CSS
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Embed fonts as base64 in CSS files</p>
            </div>
          </div>
        </div>

        <Separator className="mb-4" />

        <div className="mb-4">
          <h4 className="text-sm font-medium text-gray-700 mb-3">Style Optimization</h4>
          <div className="space-y-3">
            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="noCssOptimization"
                  name="cssOptimization"
                  checked={!optimizeAllCss && !optimizeLocalCssOnly && !optimizeSingleCss}
                  onChange={() => {
                    setOptimizeAllCss(false);
                    setOptimizeLocalCssOnly(false);
                    setOptimizeSingleCss(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="noCssOptimization" className="text-sm text-gray-700">
                  No CSS optimization
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Keep all CSS files unchanged</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="optimizeAllCss"
                  name="cssOptimization"
                  checked={optimizeAllCss}
                  onChange={() => {
                    setOptimizeAllCss(true);
                    setOptimizeLocalCssOnly(false);
                    setOptimizeSingleCss(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="optimizeAllCss" className="text-sm text-gray-700">
                  Optimize all CSS files
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Concatenate and optimize all CSS files</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="optimizeLocalCssOnly"
                  name="cssOptimization"
                  checked={optimizeLocalCssOnly}
                  onChange={() => {
                    setOptimizeAllCss(false);
                    setOptimizeLocalCssOnly(true);
                    setOptimizeSingleCss(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="optimizeLocalCssOnly" className="text-sm text-gray-700">
                  Optimize only local CSS
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Only optimize CSS from your domain, keep external CDN stylesheets unchanged</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="optimizeSingleCss"
                  name="cssOptimization"
                  checked={optimizeSingleCss}
                  onChange={() => {
                    setOptimizeAllCss(false);
                    setOptimizeLocalCssOnly(false);
                    setOptimizeSingleCss(true);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="optimizeSingleCss" className="text-sm text-gray-700">
                  Optimize single CSS file
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Optimize only one specific CSS file without concatenation</p>
            </div>
          </div>
        </div>

        {optimizeSingleCss && (
          <div className="mb-4 ml-6">
            <Label htmlFor="singleCssFileName" className="block text-sm font-medium text-gray-700 mb-1">
              CSS filename
            </Label>
            <Input
              type="text"
              id="singleCssFileName"
              placeholder="Enter CSS filename (e.g., app.css, styles.css)"
              value={singleCssFileName}
              onChange={(e) => setSingleCssFileName(e.target.value)}
              className="w-full max-w-md"
            />
            <p className="mt-1 text-xs text-gray-400">Enter the name or partial path of the CSS file you want to optimize</p>
          </div>
        )}

        <Separator className="mb-4" />

        <div className="mb-4">
          <h4 className="text-sm font-medium text-gray-700 mb-3">JavaScript Optimization</h4>
          <div className="space-y-3">
            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="noJsOptimization"
                  name="jsOptimization"
                  checked={!optimizeJavaScript && !optimizeSingleJs}
                  onChange={() => {
                    setOptimizeJavaScript(false);
                    setOptimizeSingleJs(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="noJsOptimization" className="text-sm text-gray-700">
                  No JavaScript optimization
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Keep all JavaScript files unchanged</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="optimizeJavaScript"
                  name="jsOptimization"
                  checked={optimizeJavaScript && !optimizeSingleJs}
                  onChange={() => {
                    setOptimizeJavaScript(true);
                    setOptimizeSingleJs(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="optimizeJavaScript" className="text-sm text-gray-700">
                  Optimize all JavaScript files
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Concatenate and minify JavaScript files (may affect functionality)</p>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="optimizeSingleJs"
                  name="jsOptimization"
                  checked={optimizeSingleJs}
                  onChange={() => {
                    setOptimizeSingleJs(true);
                    setOptimizeJavaScript(false);
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <Label htmlFor="optimizeSingleJs" className="text-sm text-gray-700">
                  Optimize single JavaScript file
                </Label>
              </div>
              <p className="mt-1 text-xs text-gray-500 ml-6">Optimize only one specific JavaScript file without concatenation</p>
            </div>
          </div>
        </div>

        {optimizeSingleJs && (
          <div className="mb-4 ml-6">
            <Label htmlFor="singleJsFileName" className="block text-sm font-medium text-gray-700 mb-1">
              JavaScript filename
            </Label>
            <Input
              type="text"
              id="singleJsFileName"
              placeholder="Enter JS filename (e.g., app.js, custom.js)"
              value={singleJsFileName}
              onChange={(e) => setSingleJsFileName(e.target.value)}
              className="w-full max-w-md"
            />
            <p className="mt-1 text-xs text-gray-400">Enter the name or partial path of the JavaScript file you want to optimize</p>
          </div>
        )}



        <Separator className="mb-4" />

        <div className="flex justify-end">
          <Button
            onClick={handleSubmit}
            disabled={!url || isOptimizing}
            className="inline-flex items-center"
          >
            {isOptimizing ? (
              <>
                <RotateCw className="mr-2 h-4 w-4 animate-spin" />
                <span>Optimizing...</span>
              </>
            ) : (
              <>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="mr-2 h-4 w-4"
                >
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                  <path d="M12 9v4" />
                  <path d="M12 17h.01" />
                </svg>
                <span>Optimize</span>
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
