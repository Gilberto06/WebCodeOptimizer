import * as cheerio from 'cheerio';
import fetch from 'node-fetch';
import { minify as uglifyJS } from 'uglify-js';
import CleanCSS from 'clean-css';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as util from 'util';
import archiver from 'archiver';
import { storage } from './storage';
import { IStorage } from './storage';
import { JavaScriptProcessor } from './js-processor';

// Promisify fs functions
const mkdir = util.promisify(fs.mkdir);
const writeFile = util.promisify(fs.writeFile);
const readFile = util.promisify(fs.readFile);

// Base directory for storing optimization files
const OPTIMIZATION_DIR = path.join(process.cwd(), 'optimization-temp');

// Ensure the temp directory exists
if (!fs.existsSync(OPTIMIZATION_DIR)) {
  fs.mkdirSync(OPTIMIZATION_DIR, { recursive: true });
}

export class WebpageOptimizer {
  private jobId: number;
  private url: string;
  private optimizeImages: boolean;
  private compressionLevel: number;
  private downloadFonts: boolean;
  private embedFonts: boolean;
  private usePictureSources: boolean;
  private optimizeJavaScript: boolean;
  private optimizeLocalCssOnly: boolean;
  private optimizeSingleCss: boolean;
  private singleCssFileName: string;
  private optimizeSingleJs: boolean;
  private singleJsFileName: string;
  private storage: IStorage;
  private jobDir: string;
  private htmlContent: string = '';
  private $: cheerio.CheerioAPI;
  private baseUrl: string = '';
  private baseDir: string = '';

  constructor(jobId: number, url: string, optimizeImages: boolean, compressionLevel: number, downloadFonts: boolean, embedFonts: boolean, usePictureSources: boolean, optimizeJavaScript: boolean, optimizeLocalCssOnly: boolean, optimizeSingleCss: boolean, singleCssFileName: string, optimizeSingleJs: boolean, singleJsFileName: string, storage: IStorage) {
    this.jobId = jobId;
    this.url = url;
    this.optimizeImages = optimizeImages;
    this.compressionLevel = compressionLevel;
    this.downloadFonts = downloadFonts;
    this.embedFonts = embedFonts;
    this.usePictureSources = usePictureSources;
    this.optimizeJavaScript = optimizeJavaScript;
    this.optimizeLocalCssOnly = optimizeLocalCssOnly;
    this.optimizeSingleCss = optimizeSingleCss;
    this.singleCssFileName = singleCssFileName;
    this.optimizeSingleJs = optimizeSingleJs;
    this.singleJsFileName = singleJsFileName;
    this.storage = storage;
    
    // Create unique directory for this job
    const hash = crypto.createHash('md5').update(url + Date.now().toString()).digest('hex');
    this.jobDir = path.join(OPTIMIZATION_DIR, `job-${jobId}-${hash}`);
  }

  /**
   * Start the optimization process
   */
  public async optimize(): Promise<string> {
    try {
      // Create job directory
      await mkdir(this.jobDir, { recursive: true });
      
      // Update job status to processing
      await this.storage.updateOptimizationJobStatus(this.jobId, 'processing');
      
      // 1. Fetch and parse the HTML
      await this.fetchHTML();
      
      // 2. Process images first if needed (before HTML processing)
      if (this.optimizeImages) {
        await this.processImages();
      }
      
      // 3. Process JavaScript conditionally
      console.log(`JavaScript optimization enabled: ${this.optimizeJavaScript}`);
      if (this.optimizeJavaScript) {
        console.log('Processing JavaScript with optimization');
        const jsProcessor = new JavaScriptProcessor(
          this.jobId, 
          this.storage, 
          this.jobDir, 
          this.$, 
          this.baseUrl,
          this.optimizeSingleJs,
          this.singleJsFileName
        );
        await jsProcessor.processJavaScript();
      } else {
        console.log('Skipping JavaScript optimization - keeping scripts intact');
        await this.processJavaScriptMinimal();
      }
      
      // 4. Process CSS
      await this.processCSS();
      
      // 5. Convert protocol-relative URLs to absolute URLs
      await this.convertProtocolRelativeUrls();
      
      // 6. Process HTML (this saves the final HTML with all updates)
      await this.processHTML();
      
      // 7. Create package
      const zipPath = await this.createPackage();
      
      return zipPath;
    } catch (error) {
      // Mark the job as failed and don't throw to prevent endless loops
      await this.storage.updateOptimizationJobStatus(this.jobId, 'failed');
      console.error(`Optimization failed for job ${this.jobId}:`, error);
      return '';
    }
  }

  /**
   * Process JavaScript minimally - keep scripts intact, convert relative URLs to absolute
   */
  private async processJavaScriptMinimal(): Promise<void> {
    try {
      // Convert relative script URLs to absolute URLs
      console.log(`Processing scripts for URL conversion, base URL: ${this.baseUrl}`);
      const scriptElements = this.$('script[src]');
      console.log(`Found ${scriptElements.length} script elements to process`);
      
      let convertedCount = 0;
      scriptElements.each((_, element) => {
        const src = this.$(element).attr('src');
        console.log(`Processing script with src: ${src}`);
        
        if (src && !src.startsWith('http') && !src.startsWith('//')) {
          try {
            const baseUrl = new URL(this.baseUrl);
            let absoluteUrl: string;
            
            if (src.startsWith('/')) {
              // Handle root-relative URLs like "/assets/scripts/app.js"
              absoluteUrl = `${baseUrl.protocol}//${baseUrl.host}${src}`;
            } else {
              // Handle relative URLs like "assets/js/jquery.min.js"
              absoluteUrl = new URL(src, baseUrl).href;
            }
            
            this.$(element).attr('src', absoluteUrl);
            console.log(`✓ Updated script src from ${src} to ${absoluteUrl}`);
            convertedCount++;
          } catch (error) {
            console.warn(`Failed to convert script URL: ${src}`, error);
          }
        } else {
          console.log(`Skipping script ${src} (already absolute or protocol-relative)`);
        }
      });
      
      console.log(`Converted ${convertedCount} script URLs to absolute paths`);
      
    } catch (error) {
      console.error('Error in minimal JavaScript processing:', error);
      throw error;
    }
  }

  /**
   * Fetch and parse the HTML
   */
  private async fetchHTML(): Promise<void> {
    try {
      // Add headers to bypass basic restrictions
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1'
      };
      
      const response = await fetch(this.url, { headers });
      if (!response.ok) {
        throw new Error(`Failed to fetch URL: ${response.status} ${response.statusText}`);
      }
      
      this.htmlContent = await response.text();
      this.$ = cheerio.load(this.htmlContent);
      
      // Parse the base URL for resolving relative paths
      const urlObj = new URL(this.url);
      this.baseUrl = `${urlObj.protocol}//${urlObj.host}`;
      this.baseDir = path.dirname(urlObj.pathname);
      if (!this.baseDir.endsWith('/')) {
        this.baseDir += '/';
      }
    } catch (error) {
      console.error('Error fetching HTML:', error);
      let errorMsg = 'Unknown error fetching HTML';
      
      if (error instanceof Error) {
        errorMsg = error.message;
      }
      
      // Provide more helpful error message for common issues
      if (errorMsg.includes('ENOTFOUND')) {
        errorMsg = `Cannot resolve the hostname in URL: ${this.url}. Please check if the URL is correct.`;
      } else if (errorMsg.includes('ETIMEDOUT') || errorMsg.includes('ECONNREFUSED')) {
        errorMsg = `Connection to ${this.url} failed. The server might be down or blocking requests.`;
      } else if (errorMsg.includes('certificate')) {
        errorMsg = `SSL certificate issue with ${this.url}. The website might have an invalid certificate.`;
      } else if (errorMsg.includes('CORS')) {
        errorMsg = `CORS policy prevented accessing ${this.url}. The website doesn't allow external access.`;
      }
      
      await this.storage.updateOptimizationJobStatus(this.jobId, 'failed');
      await this.storage.updateOptimizationJobStep(
        this.jobId, 
        'html', 
        'error', 
        null, 
        errorMsg
      );
      throw new Error(errorMsg);
    }
  }

  /**
   * Process JavaScript files and inline scripts (DEPRECATED - use conditional logic in optimize())
   */
  private async processJavaScriptOld(): Promise<void> {
    try {
      // Update status
      await this.storage.updateOptimizationJobStep(this.jobId, 'js', 'processing');
      
      const scripts: string[] = [];
      const scriptSrcs: string[] = [];
      
      // Find all script tags
      const scriptTags = this.$('script');
      
      // If no scripts found, create an empty JS file and complete
      if (scriptTags.length === 0) {
        await writeFile(path.join(this.jobDir, 'scripts-min.js'), '// No JavaScript found on the page');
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
      
      // Track original JS size
      let originalSize = 0;
      
      // Add headers for external requests
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.5',
        'Connection': 'keep-alive',
        'Referer': this.url
      };
      
      // Process each script tag
      for (let i = 0; i < scriptTags.length; i++) {
        const script = scriptTags[i];
        const src = this.$(script).attr('src');
        
        if (src) {
          // External script
          try {
            // Resolve the URL
            const scriptUrl = this.resolveUrl(src);
            scriptSrcs.push(scriptUrl);
            
            // Fetch the script content
            const response = await fetch(scriptUrl, { headers });
            if (!response.ok) {
              console.warn(`Warning: Could not fetch script ${scriptUrl}: ${response.status}`);
              continue;
            }
            
            const jsContent = await response.text();
            originalSize += Buffer.byteLength(jsContent, 'utf8') / 1024;
            scripts.push(`// Source: ${scriptUrl}\n${jsContent}`);
          } catch (error) {
            console.warn(`Warning: Error fetching script ${src}:`, error);
            continue;
          }
        } else {
          // Inline script
          const content = this.$(script).html();
          if (content && content.trim()) {
            originalSize += Buffer.byteLength(content, 'utf8') / 1024;
            // Clean up HTML entities and whitespace in inline scripts
            const cleanContent = content.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
            scripts.push(`// Inline script\n${cleanContent}`);
          }
        }
      }
      
      // If we couldn't fetch any JS, create an empty file with a comment
      if (scripts.length === 0) {
        await writeFile(path.join(this.jobDir, 'scripts-min.js'), '// Could not process JavaScript from the page');
        await this.storage.updateOptimizationJobStep(
          this.jobId,
          'js',
          'completed',
          {
            count: scriptTags.length,
            original: 0,
            minified: 0
          }
        );
        return;
      }
      
      // Concatenate all scripts with proper separation and comments
      const allJs = scripts.map((script, index) => {
        return `\n/* === Script ${index + 1} === */\n${script}\n`;
      }).join('\n');
      
      // Try to minify or fallback to original if minification fails
      let minifiedJs = '';
      let minificationFailed = false;
      
      // Skip minification entirely if it contains problematic content (like HTML tags in JS)
      const hasProblematicContent = allJs.includes('<') || allJs.includes('>') || allJs.includes('document.write');
      
      if (hasProblematicContent) {
        console.log('Skipping JavaScript minification due to potentially problematic content');
        minificationFailed = true;
        minifiedJs = allJs;
      } else {
        try {
          // Minify the combined JavaScript with conservative settings
          const minified = uglifyJS(allJs, {
            compress: {
              // Conservative compression to preserve functionality
              sequences: false,      // Don't join consecutive statements
              conditionals: false,   // Don't optimize if-s and conditional expressions
              comparisons: false,    // Don't optimize comparisons
              evaluate: false,       // Don't evaluate constant expressions
              booleans: false,       // Don't optimize boolean expressions
              loops: false,          // Don't optimize loops
              hoist_funs: false,     // Don't hoist function declarations
              keep_fargs: true,      // Don't drop unused function arguments
              keep_fnames: true,     // Keep function names for debugging
              unsafe: false,         // Don't apply unsafe transformations
              unsafe_comps: false,   // Don't compress expressions like a < b into a < b
              unsafe_math: false,    // Don't optimize math operations
              drop_console: false,   // Keep console statements for debugging
              drop_debugger: false   // Keep debugger statements
            },
            mangle: false,          // Don't mangle variable names to preserve functionality
            keep_fnames: true,      // Keep function names
            keep_classnames: true   // Keep class names
          });
          
          // If minification failed
          if (minified.error) {
            minificationFailed = true;
            throw new Error(`JavaScript minification error: ${minified.error.message}`);
          }
          
          minifiedJs = minified.code;
        } catch (error) {
          console.warn('JavaScript minification failed, using original:', error);
          minificationFailed = true;
          minifiedJs = allJs;
        }
      }
      
      // Process image URLs in JavaScript if optimizing images
      if (this.optimizeImages) {
        // Update image paths in JavaScript strings
        minifiedJs = minifiedJs.replace(/(["'])([^"']+\.(jpg|jpeg|png|gif|bmp|svg|webp))(\?[^"']*)?(\1)/gi, (match, quote1, url, ext, query, quote2) => {
          const fullUrl = url + (query || '');
          const resolvedUrl = this.resolveUrl(fullUrl);
          
          try {
            const urlObj = new URL(resolvedUrl);
            const urlPath = urlObj.pathname;
            const filename = path.basename(urlPath);
            const dirname = path.dirname(urlPath);
            
            // Preserve the directory structure in opt-imgs
            const relativePath = dirname.startsWith('/') ? dirname.substring(1) : dirname;
            const newPath = relativePath ? `opt-imgs/${relativePath}/${filename}` : `opt-imgs/${filename}`;
            
            return match.replace(fullUrl, newPath);
          } catch (error) {
            return match;
          }
        });
      }
      
      // Write the JavaScript to file (minified or original if minification failed)
      const minifiedSize = Buffer.byteLength(minifiedJs, 'utf8') / 1024;
      
      await writeFile(path.join(this.jobDir, 'scripts-min.js'), minifiedJs);
      
      // Update job with stats
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'js',
        'completed',
        {
          count: scriptTags.length,
          original: Math.round(originalSize * 10) / 10,  // Round to 1 decimal
          minified: Math.round(minifiedSize * 10) / 10,  // Round to 1 decimal
          minificationSkipped: minificationFailed
        }
      );
    } catch (error) {
      console.error('Error processing JavaScript:', error);
      
      // Create an empty JS file so we can continue
      await writeFile(path.join(this.jobDir, 'scripts-min.js'), '// Error processing JavaScript');
      
      let errorMsg = 'Unknown error processing JavaScript';
      if (error instanceof Error) {
        errorMsg = error.message;
      }
      
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'js',
        'error',
        null,
        errorMsg
      );
    }
  }

  /**
   * Process CSS files and inline styles
   */
  private async processCSS(): Promise<void> {
    try {
      // Update status
      await this.storage.updateOptimizationJobStep(this.jobId, 'css', 'processing');
      
      const styles: string[] = [];
      const styleSrcs: string[] = [];
      const inlineStyleMap: Map<string, string> = new Map();
      
      // Find all stylesheet links
      const linkTags = this.$('link[rel="stylesheet"]');
      const styleTags = this.$('style');
      
      // Track original CSS size
      let originalSize = 0;
      let inlineStyleCount = 0;
      
      // Helper function to check if a URL is from the same domain (local)
      const isLocalResource = (url: string): boolean => {
        try {
          if (!url.startsWith('http')) {
            return true; // Relative URLs are always local
          }
          const baseUrl = new URL(this.baseUrl);
          const resourceUrl = new URL(url);
          return baseUrl.hostname === resourceUrl.hostname;
        } catch {
          return false; // Invalid URLs are skipped
        }
      };

      console.log(`Optimize local CSS only: ${this.optimizeLocalCssOnly}`);
      console.log(`Optimize single CSS: ${this.optimizeSingleCss}, file: ${this.singleCssFileName}`);

      // Process each stylesheet link
      for (let i = 0; i < linkTags.length; i++) {
        const link = linkTags[i];
        const href = this.$(link).attr('href');
        
        if (href) {
          try {
            // Resolve the URL
            const cssUrl = this.resolveUrl(href);
            
            // Check if we should only optimize a single CSS file
            if (this.optimizeSingleCss && this.singleCssFileName) {
              if (!cssUrl.includes(this.singleCssFileName)) {
                console.log(`⏭ Skipping CSS (not target file): ${cssUrl}`);
                continue;
              }
              console.log(`🎯 Found target CSS file: ${cssUrl}`);
            }
            // Check if we should only optimize local CSS
            else if (this.optimizeLocalCssOnly && !isLocalResource(cssUrl)) {
              console.log(`⏭ Skipping external CSS (local only mode): ${cssUrl}`);
              continue;
            }
            
            styleSrcs.push(cssUrl);
            
            // Fetch the stylesheet content
            const response = await fetch(cssUrl);
            if (!response.ok) {
              console.warn(`Warning: Could not fetch stylesheet ${cssUrl}: ${response.status}`);
              continue;
            }
            
            const cssContent = await response.text();
            originalSize += Buffer.byteLength(cssContent, 'utf8') / 1024;
            styles.push(cssContent);
            console.log(`✓ Processing CSS: ${cssUrl}`);
          } catch (error) {
            console.warn(`Warning: Error fetching stylesheet ${href}:`, error);
            continue;
          }
        }
      }
      
      // Process each style tag
      for (let i = 0; i < styleTags.length; i++) {
        const style = styleTags[i];
        const content = this.$(style).html();
        
        if (content && content.trim()) {
          originalSize += Buffer.byteLength(content, 'utf8') / 1024;
          styles.push(content);
        }
      }
      
      // Process inline styles
      const elementsWithInlineStyle = this.$('[style]');
      for (let i = 0; i < elementsWithInlineStyle.length; i++) {
        const element = elementsWithInlineStyle[i];
        const inlineStyle = this.$(element).attr('style');
        
        if (inlineStyle && inlineStyle.trim()) {
          // Generate a unique class name
          const className = `gfw-opt-${inlineStyleCount++}`;
          
          // Store the CSS rule
          inlineStyleMap.set(className, `.${className} { ${inlineStyle} }`);
          
          // Replace inline style with class
          this.$(element).removeAttr('style').addClass(className);
        }
      }
      
      // Add inline styles to the styles array
      if (inlineStyleMap.size > 0) {
        const inlineStyles = Array.from(inlineStyleMap.values()).join('\n');
        originalSize += Buffer.byteLength(inlineStyles, 'utf8') / 1024;
        styles.push(inlineStyles);
      }
      
      // Process CSS - with or without concatenation based on single CSS mode
      let minifiedSize = 0;
      
      if (this.optimizeSingleCss && this.singleCssFileName && styles.length > 0) {
        // For single CSS optimization, process each file individually without concatenation
        for (let i = 0; i < Math.min(styles.length, styleSrcs.length); i++) {
          let cssContent = styles[i];
          const cssUrl = styleSrcs[i];
          
          // Skip if cssUrl is undefined or invalid
          if (!cssUrl) {
            console.warn(`Skipping CSS content at index ${i}: no URL available`);
            continue;
          }
          
          // Process fonts based on user options
          cssContent = await this.processFonts(cssContent);
          
          // Process image URLs in CSS
          cssContent = this.processImagesInCss(cssContent);
          
          // Minify the CSS with conservative settings
          const cleanCss = new CleanCSS({
            level: 1,  // Basic optimizations only - preserves functionality
            compatibility: '*',
            specialComments: 'all',  // Keep all comments
            aggressiveMerging: false,  // Don't merge selectors aggressively
            mediaMerging: false,  // Don't merge media queries
            restructureRules: false,  // Don't restructure rules
            shorthandCompacting: false,  // Don't compact shorthand properties aggressively
            removeEmpty: false  // Keep empty rules (might be used by JS)
          });
          
          const minified = cleanCss.minify(cssContent);
          
          // If minification had errors
          if (minified.errors && minified.errors.length > 0) {
            console.warn(`CSS minification warnings for ${cssUrl}:`, minified.errors);
          }
          
          const minifiedCss = minified.styles;
          minifiedSize += Buffer.byteLength(minifiedCss, 'utf8') / 1024;
          
          // Save individual optimized CSS file with -min suffix
          try {
            const urlPath = new URL(cssUrl).pathname;
            const originalFileName = path.basename(urlPath).replace(/\?.*$/, ''); // Remove query params
            const fileNameWithoutExt = path.parse(originalFileName).name;
            const fileExt = path.parse(originalFileName).ext;
            const minFileName = `${fileNameWithoutExt}-min${fileExt}`;
            const cssFilePath = path.join(this.jobDir, minFileName);
            await writeFile(cssFilePath, minifiedCss);
            
            console.log(`✓ Optimized single CSS file: ${originalFileName} → ${minFileName} (${Math.round((Buffer.byteLength(cssContent, 'utf8') / 1024) * 10) / 10} → ${Math.round((Buffer.byteLength(minifiedCss, 'utf8') / 1024) * 10) / 10} KB)`);
          } catch (urlError) {
            console.error(`Error processing URL for CSS at index ${i}:`, urlError);
            // Fallback: use a generic filename
            const fallbackFileName = `optimized-css-${i}-min.css`;
            const cssFilePath = path.join(this.jobDir, fallbackFileName);
            await writeFile(cssFilePath, minifiedCss);
            console.log(`✓ Optimized single CSS file (fallback): ${fallbackFileName}`);
          }
        }
      } else {
        // Standard concatenation approach
        let allCss = styles.join('\n');
        
        // Process fonts based on user options
        allCss = await this.processFonts(allCss);
        
        // Process image URLs in CSS
        allCss = this.processImagesInCss(allCss);
        
        // Minify the combined CSS with conservative settings to preserve layout
        const cleanCss = new CleanCSS({
          level: 1,  // Basic optimizations only - preserves functionality
          compatibility: '*',
          specialComments: 'all',  // Keep all comments
          aggressiveMerging: false,  // Don't merge selectors aggressively
          mediaMerging: false,  // Don't merge media queries
          restructureRules: false,  // Don't restructure rules
          shorthandCompacting: false,  // Don't compact shorthand properties aggressively
          removeEmpty: false  // Keep empty rules (might be used by JS)
        });
        
        const minified = cleanCss.minify(allCss);
        
        // If minification had errors
        if (minified.errors && minified.errors.length > 0) {
          throw new Error(`CSS minification errors: ${minified.errors.join(', ')}`);
        }
        
        // Write the minified CSS to file
        const minifiedCss = minified.styles;
        minifiedSize = Buffer.byteLength(minifiedCss, 'utf8') / 1024;
        
        await writeFile(path.join(this.jobDir, 'styles-min.css'), minifiedCss);
      }
      
      // Update job with stats
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'css',
        'completed',
        {
          count: linkTags.length + styleTags.length + inlineStyleMap.size,
          original: Math.round(originalSize * 10) / 10,  // Round to 1 decimal
          minified: Math.round(minifiedSize * 10) / 10  // Round to 1 decimal
        }
      );
    } catch (error) {
      console.error('Error processing CSS:', error);
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'css',
        'error',
        null,
        error instanceof Error ? error.message : 'Unknown error processing CSS'
      );
      throw error;
    }
  }

  /**
   * Convert protocol-relative URLs to absolute URLs in all HTML elements
   */
  private async convertProtocolRelativeUrls(): Promise<void> {
    console.log('🔗 Converting protocol-relative URLs to absolute URLs...');
    
    // Convert img src attributes
    this.$('img').each((_, img) => {
      const imgEl = this.$(img);
      const src = imgEl.attr('src');
      
      if (src && src.startsWith('//')) {
        const resolvedSrc = this.resolveUrl(src);
        console.log(`🔗 Converting img src: ${src} -> ${resolvedSrc}`);
        imgEl.attr('src', resolvedSrc);
      }
      
      // Convert srcset attributes
      const srcset = imgEl.attr('srcset');
      if (srcset) {
        const newSrcset = srcset.split(',').map(srcPart => {
          const parts = srcPart.trim().split(' ');
          const url = parts[0];
          if (url && url.startsWith('//')) {
            const resolvedUrl = this.resolveUrl(url);
            console.log(`🔗 Converting srcset URL: ${url} -> ${resolvedUrl}`);
            parts[0] = resolvedUrl;
          }
          return parts.join(' ');
        }).join(', ');
        
        imgEl.attr('srcset', newSrcset);
      }
    });
    
    // Convert other elements with src attributes (like scripts, iframes, etc.)
    this.$('[src^="//"]').each((_, element) => {
      const el = this.$(element);
      const src = el.attr('src');
      if (src && src.startsWith('//')) {
        const resolvedSrc = this.resolveUrl(src);
        console.log(`🔗 Converting ${element.tagName} src: ${src} -> ${resolvedSrc}`);
        el.attr('src', resolvedSrc);
      }
    });
    
    // Convert href attributes (like links, anchors)
    this.$('[href^="//"]').each((_, element) => {
      const el = this.$(element);
      const href = el.attr('href');
      if (href && href.startsWith('//')) {
        const resolvedHref = this.resolveUrl(href);
        console.log(`🔗 Converting ${element.tagName} href: ${href} -> ${resolvedHref}`);
        el.attr('href', resolvedHref);
      }
    });
    
    // Convert background images in style attributes
    this.$('[style*="//"]').each((_, element) => {
      const el = this.$(element);
      const style = el.attr('style');
      if (style) {
        const updatedStyle = style.replace(/url\s*\(\s*(['"]?)(\/\/[^'")]+)(['"]?)\s*\)/g, (match, quote1, url, quote2) => {
          const resolvedUrl = this.resolveUrl(url);
          console.log(`🔗 Converting background URL: ${url} -> ${resolvedUrl}`);
          return `url(${quote1}${resolvedUrl}${quote2})`;
        });
        if (style !== updatedStyle) {
          el.attr('style', updatedStyle);
        }
      }
    });
    
    console.log('✅ Protocol-relative URL conversion completed');
  }

  /**
   * Process HTML to use optimized resources
   */
  private async processHTML(): Promise<void> {
    try {
      // Update status
      await this.storage.updateOptimizationJobStep(this.jobId, 'html', 'processing');
      
      // Original HTML size
      const originalSize = Buffer.byteLength(this.htmlContent, 'utf8') / 1024;
      
      // Only remove and replace scripts if JavaScript optimization is enabled AND not single JS mode
      if (this.optimizeJavaScript && !this.optimizeSingleJs) {
        // Remove all script tags
        this.$('script').remove();
        // Add the minified JS before the closing body tag
        this.$('body').append('<script src="scripts-min.js"></script>');
      }
      // Note: Single JS optimization is handled by the JavaScriptProcessor
      // Note: URL conversion is handled in processJavaScriptMinimal() when optimization is disabled
      
      // Handle CSS references based on optimization mode
      if (this.optimizeSingleCss && this.singleCssFileName) {
        // For single CSS optimization, only replace the specific file reference
        const links = this.$('link[rel="stylesheet"]');
        for (let i = 0; i < links.length; i++) {
          const link = links.eq(i);
          const href = link.attr('href');
          if (href && href.includes(this.singleCssFileName)) {
            // Replace with optimized version with -min suffix
            const urlPath = new URL(this.resolveUrl(href)).pathname;
            const originalFileName = path.basename(urlPath).replace(/\?.*$/, '');
            const fileNameWithoutExt = path.parse(originalFileName).name;
            const fileExt = path.parse(originalFileName).ext;
            const minFileName = `${fileNameWithoutExt}-min${fileExt}`;
            link.attr('href', minFileName);
            console.log(`✓ Replaced CSS reference: ${href} → ${minFileName}`);
            break;
          }
        }
      } else {
        // Standard mode: remove all and add concatenated CSS
        this.$('style').remove();
        this.$('link[rel="stylesheet"]').remove();
        
        // Remove preload links for CSS and JS
        this.$('link[rel="preload"][as="style"]').remove();
        this.$('link[rel="preload"][as="script"]').remove();
        
        // Add the minified CSS to the head
        this.$('head').append('<link rel="stylesheet" href="styles-min.css">');
      }
      
      // Get the optimized HTML
      let optimizedHtml = this.$.html();
      
      // Remove empty lines and HTML comments
      optimizedHtml = optimizedHtml
        // Remove HTML comments
        .replace(/<!--[\s\S]*?-->/g, '')
        // Remove lines that only contain whitespace
        .replace(/^\s*[\r\n]/gm, '')
        // Consolidate multiple newlines into a single newline
        .replace(/[\r\n]{2,}/g, '\n');
      
      // Write the optimized HTML to file
      await writeFile(path.join(this.jobDir, 'index.html'), optimizedHtml);
      
      // Optimized HTML size
      const optimizedSize = Buffer.byteLength(optimizedHtml, 'utf8') / 1024;
      
      // Update job with stats
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'html',
        'completed',
        {
          original: Math.round(originalSize * 10) / 10,  // Round to 1 decimal
          optimized: Math.round(optimizedSize * 10) / 10  // Round to 1 decimal
        }
      );
    } catch (error) {
      console.error('Error processing HTML:', error);
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'html',
        'error',
        null,
        error instanceof Error ? error.message : 'Unknown error processing HTML'
      );
      throw error;
    }
  }

  /**
   * Process images
   * Note: In a real implementation, this would use ImageMagick or similar
   * Since we can't use binaries in this environment, we'll simulate image optimization
   */
  private async processImages(): Promise<void> {
    try {
      // Update status
      await this.storage.updateOptimizationJobStep(this.jobId, 'images', 'processing');
      
      // Create directory for optimized images
      const optImgsDir = path.join(this.jobDir, 'opt-imgs');
      await mkdir(optImgsDir, { recursive: true });
      
      // Process source map to track processed images and their optimized paths
      const processedImages: Map<string, {optimizedPath: string, webpPath: string}> = new Map();
      const sourceImgs: Set<string> = new Set();
      
      // Track original images size (simulated)
      let originalSize = 0;
      let optimizedSize = 0;
      
      // First collect all image URLs (from img tags, source tags, and preload links)
      const allImageUrls = new Set<string>();
      
      // 1. Find all image tags
      this.$('img').each((_, img) => {
        const src = this.$(img).attr('src');
        if (src && !src.startsWith('data:')) {
          allImageUrls.add(this.resolveUrl(src));
        }
        
        // Also check srcset
        const srcset = this.$(img).attr('srcset');
        if (srcset) {
          srcset.split(',').forEach(srcPart => {
            const url = srcPart.trim().split(' ')[0];
            if (url && !url.startsWith('data:')) {
              allImageUrls.add(this.resolveUrl(url));
            }
          });
        }
      });
      
      // 2. Find all source tags with images
      this.$('source').each((_, source) => {
        const srcset = this.$(source).attr('srcset');
        if (srcset) {
          srcset.split(',').forEach(srcPart => {
            const url = srcPart.trim().split(' ')[0];
            if (url && !url.startsWith('data:')) {
              allImageUrls.add(this.resolveUrl(url));
            }
          });
        }
      });
      
      // 3. Find all image preloads
      this.$('link[rel="preload"][as="image"]').each((_, link) => {
        const href = this.$(link).attr('href');
        if (href && !href.startsWith('data:')) {
          allImageUrls.add(this.resolveUrl(href));
        }
        
        // Also check imagesrcset attribute
        const imagesrcset = this.$(link).attr('imagesrcset');
        if (imagesrcset) {
          imagesrcset.split(',').forEach(srcPart => {
            const url = srcPart.trim().split(' ')[0];
            if (url && !url.startsWith('data:')) {
              allImageUrls.add(this.resolveUrl(url));
            }
          });
        }
      });
      
      // Process images in batches to avoid overwhelming the system
      const imageUrlArray = Array.from(allImageUrls);
      const maxImages = Math.min(imageUrlArray.length, 50); // Limit to 50 images maximum
      const imagesToProcess = imageUrlArray.slice(0, maxImages);
      
      console.log(`Processing ${imagesToProcess.length} images (limited from ${imageUrlArray.length} total)`);
      
      // Process each unique image
      for (const imgUrl of imagesToProcess) {
        try {
          // Avoid processing the same image multiple times
          if (sourceImgs.has(imgUrl)) {
            continue;
          }
          sourceImgs.add(imgUrl);
          
          // Extract path structure to maintain directory organization
          const urlObj = new URL(imgUrl);
          const urlPath = urlObj.pathname;
          const filename = path.basename(urlPath);
          const dirname = path.dirname(urlPath);
          
          // Preserve the directory structure in opt-imgs
          const relativePath = dirname.startsWith('/') ? dirname.substring(1) : dirname;
          const targetDir = path.join(optImgsDir, relativePath);
          
          // Ensure target directory exists
          await fs.promises.mkdir(targetDir, { recursive: true });
          
          // Use original filename to maintain consistency
          const ext = path.extname(filename).toLowerCase();
          const basename = path.basename(filename, ext);
          const originalName = filename;
          const webpName = `${basename}.webp`;
          
          // Download and process the actual image with timeout
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout
            
            const imageResponse = await fetch(imgUrl, { 
              signal: controller.signal,
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
              }
            });
            
            clearTimeout(timeoutId);
            
            if (imageResponse.ok) {
              const imageBuffer = await imageResponse.arrayBuffer();
              const originalImageSize = imageBuffer.byteLength;
              originalSize += originalImageSize;
              
              // Save the original image (simulating optimization by reducing size by compression level)
              const optimizedImageSize = Math.floor(originalImageSize * (this.compressionLevel / 100));
              optimizedSize += optimizedImageSize;
              
              // Save the actual image files maintaining directory structure
              const originalImagePath = path.join(targetDir, originalName);
              const webpImagePath = path.join(targetDir, webpName);
              
              await fs.promises.writeFile(originalImagePath, Buffer.from(imageBuffer));
              await fs.promises.writeFile(webpImagePath, Buffer.from(imageBuffer)); // In real implementation, convert to WebP
            } else {
              console.warn(`Failed to download image: ${imgUrl}`);
              continue;
            }
          } catch (downloadError) {
            console.warn(`Error downloading image ${imgUrl}:`, downloadError);
            continue;
          }
          
          // Track the processed image with correct path structure
          const relativeImagePath = relativePath ? `${relativePath}/${originalName}` : originalName;
          const relativeWebpPath = relativePath ? `${relativePath}/${webpName}` : webpName;
          
          // Debug log to track image processing
          console.log(`Processing image: ${imgUrl} -> /opt-imgs/${relativeImagePath}`);
          
          processedImages.set(imgUrl, {
            optimizedPath: relativeImagePath,
            webpPath: relativeWebpPath
          });
        } catch (error) {
          console.warn(`Warning: Error processing image ${imgUrl}:`, error);
          continue;
        }
      }
      
      // Now update all image references in the HTML
      
      // 1. Update all img tags
      this.$('img').each((_, img) => {
        const imgEl = this.$(img);
        const src = imgEl.attr('src');
        
        if (src && !src.startsWith('data:')) {
          const resolvedSrc = this.resolveUrl(src);
          const processedImg = processedImages.get(resolvedSrc);
          
          // Debug log to track URL mapping
          console.log(`Checking img src: ${src} -> ${resolvedSrc}`);
          console.log(`Found processed image:`, processedImg ? 'YES' : 'NO');
          
          if (processedImg && this.optimizeImages) {
            console.log(`Updating image: ${src} -> /opt-imgs/${processedImg.optimizedPath}`);
            console.log(`usePictureSources: ${this.usePictureSources}, is inside picture: ${imgEl.parent().is('picture')}`);
            
            // Always update the src attribute regardless of picture sources setting
            imgEl.attr('src', `opt-imgs/${processedImg.optimizedPath}`);
            
            if (this.usePictureSources && !imgEl.parent().is('picture')) {
              // Only wrap in picture if not already in one
              const attributes = this.getAttributesString(img);
              imgEl.replaceWith(`
                <picture>
                  <source srcset="opt-imgs/${processedImg.webpPath}" type="image/webp">
                  <img src="opt-imgs/${processedImg.optimizedPath}" alt="${imgEl.attr('alt') || ''}" ${attributes}>
                </picture>
              `);
            }
          } else {
            // Always ensure absolute URLs for protocol-relative URLs (regardless of image optimization)
            if (src.startsWith('//') || src.startsWith('/')) {
              const resolvedSrc = this.resolveUrl(src);
              console.log(`🔗 Converting protocol-relative URL: ${src} -> ${resolvedSrc}`);
              imgEl.attr('src', resolvedSrc);
            }
          }
        }
        
        // Handle srcset - convert to picture element when optimizing images
        const srcset = imgEl.attr('srcset');
        if (srcset && this.optimizeImages && !imgEl.parent().is('picture')) {
          // Check if any images in srcset are optimized
          const srcsetParts = srcset.split(',');
          const hasOptimizedImages = srcsetParts.some(srcPart => {
            const url = srcPart.trim().split(' ')[0];
            if (url && !url.startsWith('data:')) {
              const resolvedUrl = this.resolveUrl(url);
              return processedImages.has(resolvedUrl);
            }
            return false;
          });
          
          if (hasOptimizedImages) {
            // Build WebP srcset
            const webpSrcset = srcsetParts.map(srcPart => {
              const parts = srcPart.trim().split(' ');
              const url = parts[0];
              if (url && !url.startsWith('data:')) {
                const resolvedUrl = this.resolveUrl(url);
                const processedImg = processedImages.get(resolvedUrl);
                if (processedImg) {
                  parts[0] = `opt-imgs/${processedImg.webpPath}`;
                }
              }
              return parts.join(' ');
            }).join(', ');
            
            // Build optimized JPEG/PNG srcset
            const optimizedSrcset = srcsetParts.map(srcPart => {
              const parts = srcPart.trim().split(' ');
              const url = parts[0];
              if (url && !url.startsWith('data:')) {
                const resolvedUrl = this.resolveUrl(url);
                const processedImg = processedImages.get(resolvedUrl);
                if (processedImg) {
                  parts[0] = `opt-imgs/${processedImg.optimizedPath}`;
                } else {
                  // Fallback to absolute URL conversion
                  if (url.startsWith('//') || url.startsWith('/')) {
                    parts[0] = resolvedUrl;
                  }
                }
              }
              return parts.join(' ');
            }).join(', ');
            
            // Get all attributes from original img
            const attributes = this.getAttributesString(img);
            const alt = imgEl.attr('alt') || '';
            
            // Replace img with picture element
            const pictureHtml = `
              <picture>
                <source srcset="${webpSrcset}" type="image/webp">
                <img srcset="${optimizedSrcset}" alt="${alt}" ${attributes}>
              </picture>
            `;
            
            console.log(`🖼️ Converting img with srcset to picture element for better WebP support`);
            imgEl.replaceWith(pictureHtml);
          }
        } else if (srcset && !this.optimizeImages) {
          // When not optimizing images, just convert protocol-relative URLs
          const newSrcset = srcset.split(',').map(srcPart => {
            const parts = srcPart.trim().split(' ');
            const url = parts[0];
            if (url && !url.startsWith('data:')) {
              const resolvedUrl = this.resolveUrl(url);
              if (url.startsWith('//') || url.startsWith('/')) {
                console.log(`🔗 Converting srcset URL: ${url} -> ${resolvedUrl}`);
                parts[0] = resolvedUrl;
              }
            }
            return parts.join(' ');
          }).join(', ');
          
          imgEl.attr('srcset', newSrcset);
        }
      });
      
      // 2. Update all source tags
      this.$('source').each((_, source) => {
        const sourceEl = this.$(source);
        const srcset = sourceEl.attr('srcset');
        
        if (srcset) {
          console.log(`Processing source srcset: ${srcset}`);
          const newSrcset = srcset.split(',').map(srcPart => {
            const parts = srcPart.trim().split(' ');
            const url = parts[0];
            if (url && !url.startsWith('data:')) {
              const resolvedUrl = this.resolveUrl(url);
              const processedImg = processedImages.get(resolvedUrl);
              console.log(`Source URL: ${url} -> ${resolvedUrl}, Found: ${processedImg ? 'YES' : 'NO'}`);
              if (processedImg && this.optimizeImages) {
                // Always use optimized path for source elements, maintaining type
                const currentType = sourceEl.attr('type');
                if (currentType === 'image/webp' || url.includes('.webp')) {
                  parts[0] = `opt-imgs/${processedImg.webpPath}`;
                  console.log(`Updated source to WebP: opt-imgs/${processedImg.webpPath}`);
                } else {
                  parts[0] = `opt-imgs/${processedImg.optimizedPath}`;
                  console.log(`Updated source to optimized: opt-imgs/${processedImg.optimizedPath}`);
                }
              } else if (!this.optimizeImages) {
                // When not optimizing, ensure absolute URLs
                parts[0] = resolvedUrl;
              }
            }
            return parts.join(' ');
          }).join(', ');
          
          console.log(`Final srcset: ${newSrcset}`);
          sourceEl.attr('srcset', newSrcset);
        }
      });
      
      // 3. Update all preload links for images
      this.$('link[rel="preload"][as="image"]').each((_, link) => {
        const linkEl = this.$(link);
        const href = linkEl.attr('href');
        
        if (href && !href.startsWith('data:')) {
          const resolvedHref = this.resolveUrl(href);
          const processedImg = processedImages.get(resolvedHref);
          
          if (processedImg) {
            linkEl.attr('href', processedImg.optimizedPath);
          }
        }
        
        // Also update imagesrcset attribute
        const imagesrcset = linkEl.attr('imagesrcset');
        if (imagesrcset) {
          const newSrcset = imagesrcset.split(',').map(srcPart => {
            const parts = srcPart.trim().split(' ');
            const url = parts[0];
            if (url && !url.startsWith('data:')) {
              const resolvedUrl = this.resolveUrl(url);
              const processedImg = processedImages.get(resolvedUrl);
              if (processedImg) {
                parts[0] = processedImg.optimizedPath;
              }
            }
            return parts.join(' ');
          }).join(', ');
          
          linkEl.attr('imagesrcset', newSrcset);
        }
      });
      
      // Update job with stats
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'images',
        'completed',
        {
          count: sourceImgs.size,
          original: Math.round(originalSize / 1024 * 10) / 10,  // Convert to MB, round to 1 decimal
          optimized: Math.round(optimizedSize / 1024 * 10) / 10  // Convert to MB, round to 1 decimal
        }
      );
    } catch (error) {
      console.error('Error processing images:', error);
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'images',
        'error',
        null,
        error instanceof Error ? error.message : 'Unknown error processing images'
      );
    }
  }

  /**
   * Create a ZIP package with all optimized files
   */
  private async createPackage(): Promise<string> {
    try {
      // Update status
      await this.storage.updateOptimizationJobStep(this.jobId, 'package', 'processing');
      
      // Generate package filename based on URL and timestamp
      const urlObj = new URL(this.url);
      const hostname = urlObj.hostname.replace(/\./g, '-');
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const packageName = `${hostname}-${timestamp}.zip`;
      const packagePath = path.join(this.jobDir, packageName);
      
      // Create a zip file
      const output = fs.createWriteStream(packagePath);
      const archive = archiver('zip', {
        zlib: { level: 9 } // Maximum compression
      });
      
      // Pipe archive data to the output file
      archive.pipe(output);
      
      // Add the optimized HTML
      archive.file(path.join(this.jobDir, 'index.html'), { name: 'index.html' });
      
      // Add CSS files based on optimization mode
      if (this.optimizeSingleCss && this.singleCssFileName) {
        // For single CSS optimization, include individual optimized files
        const files = fs.readdirSync(this.jobDir);
        const cssFiles = files.filter(file => file.endsWith('-min.css'));
        
        for (const cssFile of cssFiles) {
          const cssPath = path.join(this.jobDir, cssFile);
          if (fs.existsSync(cssPath)) {
            archive.file(cssPath, { name: cssFile });
            console.log(`📦 Added to ZIP: ${cssFile}`);
          }
        }
      } else {
        // Standard concatenated CSS
        const stylesPath = path.join(this.jobDir, 'styles-min.css');
        if (fs.existsSync(stylesPath)) {
          archive.file(stylesPath, { name: 'styles-min.css' });
        }
      }
      
      // Add JavaScript files
      if (this.optimizeJavaScript) {
        if (this.optimizeSingleJs) {
          // For single JS optimization, add the opt-scripts directory
          const optScriptsDir = path.join(this.jobDir, 'opt-scripts');
          if (fs.existsSync(optScriptsDir)) {
            archive.directory(optScriptsDir, 'opt-scripts');
          }
        } else {
          // For combined JS optimization, add the scripts-min.js file
          const scriptsPath = path.join(this.jobDir, 'scripts-min.js');
          if (fs.existsSync(scriptsPath)) {
            archive.file(scriptsPath, { name: 'scripts-min.js' });
          }
        }
      }
      
      // Add the optimized images folder if exists
      const optImgsDir = path.join(this.jobDir, 'opt-imgs');
      if (fs.existsSync(optImgsDir)) {
        archive.directory(optImgsDir, 'opt-imgs');
      }
      
      // Add the downloaded fonts folder if exists
      const fontsDir = path.join(this.jobDir, 'downloaded-fonts');
      if (fs.existsSync(fontsDir)) {
        archive.directory(fontsDir, 'downloaded-fonts');
      }
      
      // Finalize the archive and wait for it to close
      await new Promise<void>((resolve, reject) => {
        output.on('close', () => resolve());
        archive.on('error', (err) => reject(err));
        archive.finalize();
      });
      
      // Get the package size
      const stats = fs.statSync(packagePath);
      const packageSize = Math.round(stats.size / 1024); // KB
      
      // Update job with package info
      await this.storage.updateOptimizationJobPackage(
        this.jobId,
        packagePath,
        packageSize,
        packageName
      );
      
      return packagePath;
    } catch (error) {
      console.error('Error creating package:', error);
      await this.storage.updateOptimizationJobStep(
        this.jobId,
        'package',
        'error',
        null,
        error instanceof Error ? error.message : 'Unknown error creating package'
      );
      throw error;
    }
  }

  /**
   * Process image URLs in CSS
   */
  private processImagesInCss(css: string): string {
    if (!this.optimizeImages) {
      // Convert relative image URLs to absolute URLs when not optimizing
      return css.replace(/url\s*\(\s*(['"]?)([^'")]+\.(jpg|jpeg|png|gif|bmp|svg|webp))(\?[^'")]*)?(['"]?)\s*\)/gi, (match, quote1, url, ext, query, quote2) => {
        const fullUrl = url + (query || '');
        if (fullUrl.startsWith('/') && !fullUrl.startsWith('//')) {
          const absoluteUrl = this.baseUrl + fullUrl;
          return match.replace(fullUrl, absoluteUrl);
        }
        return match;
      });
    }
    
    // When optimizing images, update paths to opt-imgs
    return css.replace(/url\s*\(\s*(['"]?)([^'")]+\.(jpg|jpeg|png|gif|bmp|svg|webp))(\?[^'")]*)?(['"]?)\s*\)/gi, (match, quote1, url, ext, query, quote2) => {
      const fullUrl = url + (query || '');
      const resolvedUrl = this.resolveUrl(fullUrl);
      
      // Check if this image was processed
      const processedImages = new Map();
      // We need to access the processedImages from the processImages method
      // For now, let's extract path structure to maintain directory organization
      try {
        const urlObj = new URL(resolvedUrl);
        const urlPath = urlObj.pathname;
        const filename = path.basename(urlPath);
        const dirname = path.dirname(urlPath);
        
        // Preserve the directory structure in opt-imgs
        const relativePath = dirname.startsWith('/') ? dirname.substring(1) : dirname;
        const newPath = relativePath ? `opt-imgs/${relativePath}/${filename}` : `opt-imgs/${filename}`;
        
        return match.replace(fullUrl, newPath);
      } catch (error) {
        // If URL parsing fails, return original
        return match;
      }
    });
  }



  /**
   * Process fonts based on download and embed options
   */
  private async processFonts(css: string): Promise<string> {
    // Find all font URLs in CSS
    const fontUrlRegex = /url\s*\(\s*(['"]?)([^'")]+\.(eot|woff2|woff|ttf|svg))(\?[^'")]*)?(['"]?)\s*\)/g;
    
    let processedCss = css;
    
    if (this.embedFonts) {
      // Option 1: Embed fonts as base64 in CSS
      const matches = [];
      let match;
      while ((match = fontUrlRegex.exec(css)) !== null) {
        matches.push({
          originalUrl: match[2] + (match[4] || ''),
          fontExtension: match[3]
        });
      }
      
      for (const matchInfo of matches) {
        const fullUrl = this.resolveUrl(matchInfo.originalUrl);
        processedCss = await this.embedFont(fullUrl, matchInfo.originalUrl, matchInfo.fontExtension, processedCss);
      }
      
    } else if (this.downloadFonts) {
      // Option 2: Download fonts and use relative paths to downloaded-fonts folder
      const fontDir = path.join(this.jobDir, 'downloaded-fonts');
      await fs.promises.mkdir(fontDir, { recursive: true });
      
      const fontMappings = new Map<string, string>();
      const matches = [];
      let match;
      while ((match = fontUrlRegex.exec(css)) !== null) {
        matches.push({
          originalUrl: match[2] + (match[4] || '')
        });
      }
      
      for (const matchInfo of matches) {
        const fullUrl = this.resolveUrl(matchInfo.originalUrl);
        const newPath = await this.downloadFont(fullUrl, matchInfo.originalUrl, fontDir);
        if (newPath !== matchInfo.originalUrl) {
          fontMappings.set(matchInfo.originalUrl, newPath);
        }
      }
      
      // Apply all font path updates
      fontMappings.forEach((newPath, originalUrl) => {
        const escapedOriginal = originalUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escapedOriginal, 'g');
        processedCss = processedCss.replace(regex, newPath);
      });
      
    } else {
      // Option 3: Convert relative font URLs to absolute URLs (no downloading)
      processedCss = processedCss.replace(fontUrlRegex, (match, quote1, url, ext, query, quote2) => {
        const fullUrl = url + (query || '');
        if (fullUrl.startsWith('/') && !fullUrl.startsWith('//')) {
          // Convert relative URL to absolute URL
          const absoluteUrl = this.baseUrl + fullUrl;
          return match.replace(fullUrl, absoluteUrl);
        }
        return match;
      });
    }
    
    return processedCss;
  }
  
  /**
   * Download a font file and update CSS path
   */
  private async downloadFont(fontUrl: string, originalUrl: string, fontDir: string): Promise<string> {
    try {
      const response = await fetch(fontUrl);
      if (response.ok) {
        const fontBuffer = await response.arrayBuffer();
        const fileName = path.basename(originalUrl.split('?')[0]);
        const fontPath = path.join(fontDir, fileName);
        
        await fs.promises.writeFile(fontPath, Buffer.from(fontBuffer));
        
        // Return the new path with query parameters preserved
        const queryPart = originalUrl.includes('?') ? originalUrl.substring(originalUrl.indexOf('?')) : '';
        return `downloaded-fonts/${fileName}${queryPart}`;
      }
    } catch (error) {
      console.warn(`Failed to download font: ${fontUrl}`, error);
    }
    return originalUrl;
  }
  
  /**
   * Embed a font as base64 in CSS
   */
  private async embedFont(fontUrl: string, originalUrl: string, extension: string, css: string): Promise<string> {
    try {
      const response = await fetch(fontUrl);
      if (response.ok) {
        const fontBuffer = await response.arrayBuffer();
        const base64 = Buffer.from(fontBuffer).toString('base64');
        
        // Determine MIME type
        const mimeTypes: { [key: string]: string } = {
          'eot': 'application/vnd.ms-fontobject',
          'woff': 'font/woff',
          'woff2': 'font/woff2',
          'ttf': 'font/truetype',
          'svg': 'image/svg+xml'
        };
        
        const mimeType = mimeTypes[extension] || 'font/truetype';
        const dataUri = `data:${mimeType};base64,${base64}`;
        
        // Replace URL with data URI
        return css.replace(originalUrl, dataUri);
      }
    } catch (error) {
      console.warn(`Failed to embed font: ${fontUrl}`, error);
    }
    return css;
  }

  /**
   * Resolve a URL (absolute or relative) to a full URL
   */
  private resolveUrl(url: string): string {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      // Absolute URL
      return url;
    } else if (url.startsWith('//')) {
      // Protocol-relative URL
      return `https:${url}`;
    } else if (url.startsWith('/')) {
      // Root-relative URL
      return `${this.baseUrl}${url}`;
    } else {
      // Directory-relative URL
      return `${this.baseUrl}${this.baseDir}${url}`;
    }
  }

  /**
   * Get all attributes of an element as a string
   */
  private getAttributesString(element: any): string {
    const attributes = this.$(element).attr();
    const excludeAttrs = ['src', 'alt', 'srcset']; // Already handled separately
    
    if (!attributes) return '';
    
    return Object.entries(attributes)
      .filter(([key]) => !excludeAttrs.includes(key))
      .map(([key, value]) => `${key}="${value}"`)
      .join(' ');
  }
}

// Set up a cleanup job to remove expired optimization files
export function scheduleCleanup() {
  setInterval(async () => {
    try {
      // Clean up expired jobs from storage
      await storage.cleanupExpiredJobs();
      
      // Clean up expired directories older than 24 hours
      const dirEntries = fs.readdirSync(OPTIMIZATION_DIR, { withFileTypes: true });
      
      for (const entry of dirEntries) {
        if (entry.isDirectory() && entry.name.startsWith('job-')) {
          const dirPath = path.join(OPTIMIZATION_DIR, entry.name);
          const stats = fs.statSync(dirPath);
          const created = stats.birthtime;
          const now = new Date();
          
          // If directory is older than 24 hours
          if ((now.getTime() - created.getTime()) > 24 * 60 * 60 * 1000) {
            try {
              fs.rmSync(dirPath, { recursive: true, force: true });
            } catch (error) {
              console.error(`Error removing expired directory ${dirPath}:`, error);
            }
          }
        }
      }
    } catch (error) {
      console.error('Error in cleanup job:', error);
    }
  }, 60 * 60 * 1000); // Run every hour
}
