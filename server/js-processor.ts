import { writeFile, mkdir } from 'fs/promises';
import * as path from 'path';
import * as UglifyJS from 'uglify-js';
import * as cheerio from 'cheerio';
import fetch from 'node-fetch';
import { IStorage } from './storage';

export class JavaScriptProcessor {
  private jobId: number;
  private storage: IStorage;
  private jobDir: string;
  private $: cheerio.CheerioAPI;
  private baseUrl: string;

  constructor(jobId: number, storage: IStorage, jobDir: string, $: cheerio.CheerioAPI, baseUrl: string) {
    this.jobId = jobId;
    this.storage = storage;
    this.jobDir = jobDir;
    this.$ = $;
    this.baseUrl = baseUrl;
  }

  public async processJavaScript(): Promise<void> {
    try {
      await this.storage.updateOptimizationJobStep(this.jobId, 'js', 'processing');
      
      const scriptTags = this.$('script').toArray();
      let totalOriginalSize = 0;
      let totalOptimizedSize = 0;
      let processedCount = 0;
      
      if (scriptTags.length === 0) {
        await this.storage.updateOptimizationJobStep(
          this.jobId,
          'js',
          'completed',
          {
            count: 0,
            original: 0,
            minified: 0
          }
        );
        return;
      }
      
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.5',
        'Connection': 'keep-alive',
        'Referer': this.baseUrl
      };
      
      // Create optimized scripts directory
      const scriptsDir = path.join(this.jobDir, 'opt-scripts');
      await mkdir(scriptsDir, { recursive: true });
      
      // Process each script individually to preserve execution order and dependencies
      for (let i = 0; i < scriptTags.length; i++) {
        const script = scriptTags[i];
        const src = this.$(script).attr('src');
        let scriptContent = '';
        let scriptName = '';
        
        if (src) {
          // External script
          try {
            const scriptUrl = this.resolveUrl(src);
            const response = await fetch(scriptUrl, { headers });
            if (!response.ok) {
              console.warn(`Warning: Could not fetch script ${scriptUrl}: ${response.status}`);
              continue;
            }
            
            scriptContent = await response.text();
            // Generate meaningful filename
            const urlPath = new URL(scriptUrl).pathname;
            const originalName = path.basename(urlPath) || `script-${i}`;
            scriptName = originalName.endsWith('.js') ? originalName : `${originalName}.js`;
          } catch (error) {
            console.warn(`Warning: Error fetching script ${src}:`, error);
            continue;
          }
        } else {
          // Inline script
          const inlineContent = this.$(script).html() || '';
          if (!inlineContent.trim()) continue;
          
          scriptContent = inlineContent;
          scriptName = `inline-${i}.js`;
        }
        
        if (!scriptContent.trim()) continue;
        
        const originalSize = Buffer.byteLength(scriptContent, 'utf8') / 1024;
        totalOriginalSize += originalSize;
        
        // Optimize script content (very conservative approach)
        const optimizedContent = this.optimizeScript(scriptContent);
        const optimizedSize = Buffer.byteLength(optimizedContent, 'utf8') / 1024;
        totalOptimizedSize += optimizedSize;
        
        // Write optimized script to file
        await writeFile(path.join(scriptsDir, scriptName), optimizedContent);
        
        // Update HTML to reference optimized script
        if (src) {
          // Update external script src
          this.$(script).attr('src', `opt-scripts/${scriptName}`);
        } else {
          // Replace inline script with external reference
          this.$(script).replaceWith(`<script src="opt-scripts/${scriptName}"></script>`);
        }
        
        processedCount++;
      }
      
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'js',
        'completed',
        {
          count: processedCount,
          original: Math.round(totalOriginalSize * 10) / 10,
          minified: Math.round(totalOptimizedSize * 10) / 10,
          minificationSkipped: false
        }
      );
      
    } catch (error) {
      console.error('Error processing JavaScript:', error);
      
      let errorMsg = 'Unknown error processing JavaScript';
      if (error instanceof Error) {
        errorMsg = error.message;
      }
      
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'js',
        'error',
        undefined,
        errorMsg
      );
    }
  }

  private optimizeScript(scriptContent: string): string {
    // Very conservative optimization to preserve functionality
    
    // Skip optimization for scripts with potentially problematic patterns
    const dangerousPatterns = [
      /eval\s*\(/,
      /Function\s*\(/,
      /document\.write/,
      /with\s*\(/,
      /export\s+default|export\s+\{|import\s+/,
      /module\.exports|require\s*\(/,
      /__webpack_require__|webpackJsonp/,
      /System\.register|define\s*\(/  // AMD/UMD modules
    ];
    
    const hasDangerousPattern = dangerousPatterns.some(pattern => pattern.test(scriptContent));
    
    if (hasDangerousPattern) {
      // Return original content for complex scripts
      return scriptContent;
    }
    
    // Only apply very basic optimizations
    try {
      // Only minify larger scripts (> 1KB) to avoid breaking small utility scripts
      if (scriptContent.length < 1024) {
        return scriptContent;
      }
      
      const result = UglifyJS.minify(scriptContent, {
        compress: {
          drop_console: false,      // Keep console statements
          drop_debugger: false,     // Keep debugger statements
          pure_funcs: [],           // Don't remove any function calls
          passes: 1,                // Single pass only
          unsafe: false,            // No unsafe optimizations
          sequences: false,         // Don't combine statements
          conditionals: false,      // Don't optimize conditionals
          comparisons: false,       // Don't optimize comparisons
          evaluate: false,          // Don't evaluate constant expressions
          booleans: false,          // Don't optimize boolean expressions
          loops: false,             // Don't optimize loops
          unused: false,            // Don't remove unused variables
          hoist_funs: false,        // Don't hoist function declarations
          hoist_vars: false,        // Don't hoist variable declarations
          if_return: false,         // Don't optimize if-return
          join_vars: false,         // Don't join variable declarations
          cascade: false,           // Don't optimize property access
          side_effects: false       // Don't remove side effects
        },
        mangle: false,              // Never rename variables/functions
        output: {
          beautify: false,
          comments: false           // Only remove comments
        }
      });
      
      if (result.code && !result.error) {
        return result.code;
      }
    } catch (error) {
      // On any error, return original
      console.log('Conservative minification failed, using original script');
    }
    
    return scriptContent;
  }

  private resolveUrl(url: string): string {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    
    if (url.startsWith('//')) {
      const protocol = new URL(this.baseUrl).protocol;
      return `${protocol}${url}`;
    }
    
    if (url.startsWith('/')) {
      const baseUrlObj = new URL(this.baseUrl);
      return `${baseUrlObj.protocol}//${baseUrlObj.host}${url}`;
    }
    
    // Relative URL
    const baseUrlObj = new URL(this.baseUrl);
    const basePath = baseUrlObj.pathname.endsWith('/') ? baseUrlObj.pathname : path.dirname(baseUrlObj.pathname) + '/';
    return `${baseUrlObj.protocol}//${baseUrlObj.host}${path.join(basePath, url).replace(/\\/g, '/')}`;
  }
}