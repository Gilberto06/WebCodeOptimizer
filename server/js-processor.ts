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
  private optimizeSingleJs: boolean;
  private singleJsFileName: string;

  constructor(jobId: number, storage: IStorage, jobDir: string, $: cheerio.CheerioAPI, baseUrl: string, optimizeSingleJs: boolean = false, singleJsFileName: string = '') {
    this.jobId = jobId;
    this.storage = storage;
    this.jobDir = jobDir;
    this.$ = $;
    this.baseUrl = baseUrl;
    this.optimizeSingleJs = optimizeSingleJs;
    this.singleJsFileName = singleJsFileName;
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
      
      // Separate scripts into categories
      const localScripts: string[] = [];
      const inlineScripts: string[] = [];
      let localScriptSize = 0;
      let inlineScriptSize = 0;
      
      // Process each script and categorize
      for (let i = 0; i < scriptTags.length; i++) {
        const script = scriptTags[i];
        const src = this.$(script).attr('src');
        
        if (src) {
          // Check if it's a third-party/CDN script
          const scriptUrl = this.resolveUrl(src);
          if (this.isThirdPartyScript(scriptUrl)) {
            // Keep third-party scripts external and unchanged
            console.log(`Keeping third-party script external: ${scriptUrl}`);
            processedCount++;
            continue;
          }
          
          // If single JS optimization is enabled, only process the specified file
          if (this.optimizeSingleJs && this.singleJsFileName) {
            const scriptPath = src.toLowerCase();
            const targetFile = this.singleJsFileName.toLowerCase();
            
            // Check if this script matches the target file (partial match)
            if (!scriptPath.includes(targetFile.replace('.js', ''))) {
              console.log(`Skipping script ${src} - not matching target file ${this.singleJsFileName}`);
              continue;
            }
            console.log(`Found target script to optimize: ${src}`);
          }
          
          // Local/same-domain script - download and optimize
          try {
            const response = await fetch(scriptUrl, { headers });
            if (!response.ok) {
              console.warn(`Warning: Could not fetch script ${scriptUrl}: ${response.status}`);
              continue;
            }
            
            const scriptContent = await response.text();
            const originalSize = Buffer.byteLength(scriptContent, 'utf8') / 1024;
            localScriptSize += originalSize;
            totalOriginalSize += originalSize;
            
            localScripts.push(`// Source: ${scriptUrl}\n${scriptContent}`);
            
            // For single JS optimization, update the script tag instead of removing it
            if (this.optimizeSingleJs && this.singleJsFileName) {
              // We'll update the src attribute later when we know the final filename
              // Mark this script for updating
              this.$(script).attr('data-optimize-target', 'true');
            } else {
              // Remove the script tag - it will be included in combined file
              this.$(script).remove();
            }
            processedCount++;
          } catch (error) {
            console.warn(`Warning: Error fetching script ${src}:`, error);
            continue;
          }
        } else {
          // Inline script - skip if we're doing single JS optimization
          if (this.optimizeSingleJs && this.singleJsFileName) {
            console.log('Skipping inline script - single JS optimization mode');
            continue;
          }
          
          const inlineContent = this.$(script).html() || '';
          if (!inlineContent.trim()) continue;
          
          const originalSize = Buffer.byteLength(inlineContent, 'utf8') / 1024;
          inlineScriptSize += originalSize;
          totalOriginalSize += originalSize;
          
          // Clean up HTML entities
          const cleanContent = inlineContent.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
          inlineScripts.push(`// Inline script ${i}\n${cleanContent}`);
          
          // Remove the script tag - it will be included in combined file
          this.$(script).remove();
          processedCount++;
        }
      }
      
      // Combine and optimize local scripts if any
      if (localScripts.length > 0 || inlineScripts.length > 0) {
        const allLocalJs = [...localScripts, ...inlineScripts].join('\n\n');
        const optimizedContent = this.optimizeScript(allLocalJs);
        const optimizedSize = Buffer.byteLength(optimizedContent, 'utf8') / 1024;
        totalOptimizedSize += optimizedSize;
        
        // Determine filename based on optimization options
        let filename = 'combined-local.js';
        if (this.optimizeSingleJs && this.singleJsFileName) {
          // Use custom filename with -min suffix
          const baseName = this.singleJsFileName.replace(/\.js$/i, '');
          filename = `${baseName}-min.js`;
        }
        
        // Write combined local scripts
        await writeFile(path.join(scriptsDir, filename), optimizedContent);
        
        // For single JS optimization, update the marked script tag
        if (this.optimizeSingleJs && this.singleJsFileName) {
          const targetScript = this.$('script[data-optimize-target="true"]');
          if (targetScript.length > 0) {
            targetScript.attr('src', `opt-scripts/${filename}`);
            targetScript.removeAttr('data-optimize-target');
            console.log(`Updated script tag to reference optimized file: opt-scripts/${filename}`);
          }
        } else {
          // Add the combined script at the end of body (to ensure all third-party scripts load first)
          this.$('body').append(`\n<script src="opt-scripts/${filename}"></script>`);
        }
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

  private isThirdPartyScript(scriptUrl: string): boolean {
    try {
      const scriptDomain = new URL(scriptUrl).hostname;
      const baseDomain = new URL(this.baseUrl).hostname;
      
      // Third-party indicators
      const thirdPartyDomains = [
        'cdnjs.cloudflare.com',
        'cdn.jsdelivr.net',
        'unpkg.com',
        'ajax.googleapis.com',
        'maxcdn.bootstrapcdn.com',
        'stackpath.bootstrapcdn.com',
        'code.jquery.com',
        'ajax.aspnetcdn.com',
        'cdn.datatables.net',
        'use.fontawesome.com'
      ];
      
      // Check if it's a known CDN
      if (thirdPartyDomains.some(domain => scriptDomain.includes(domain))) {
        return true;
      }
      
      // Check if it's a different domain than the base site
      return scriptDomain !== baseDomain;
    } catch (error) {
      // If URL parsing fails, treat as local script
      return false;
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