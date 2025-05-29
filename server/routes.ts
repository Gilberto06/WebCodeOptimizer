import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { WebpageOptimizer, scheduleCleanup } from "./optimizer";
import * as fs from "fs";
import * as path from "path";
import { insertOptimizationJobSchema, type OptimizationProgress, type OptimizationResult } from "@shared/schema";
import { z } from "zod";
import { ZodError } from "zod";
import { fromZodError } from 'zod-validation-error';

// Setup validation schema for optimization request
const optimizeRequestSchema = z.object({
  url: z.string().url("Please enter a valid URL"),
  optimizeImages: z.boolean().default(false),
  compressionLevel: z.number().min(1).max(100).default(80),
  downloadFonts: z.boolean().default(false),
  embedFonts: z.boolean().default(false),
  usePictureSources: z.boolean().default(false),
  optimizeJavaScript: z.boolean().default(false),
  optimizeLocalCssOnly: z.boolean().default(false),
  optimizeSingleCss: z.boolean().default(false),
  singleCssFileName: z.string().optional(),
  optimizeSingleJs: z.boolean().default(false),
  singleJsFileName: z.string().optional()
});

export async function registerRoutes(app: Express): Promise<Server> {
  // Start the cleanup job
  scheduleCleanup();

  // API Routes
  // Create new optimization job
  app.post("/api/optimize", async (req: Request, res: Response) => {
    try {
      // Validate request body
      const validatedData = optimizeRequestSchema.parse(req.body);
      
      // Create optimization job
      const job = await storage.createOptimizationJob({
        url: validatedData.url,
        optimizeImages: validatedData.optimizeImages,
        compressionLevel: validatedData.compressionLevel,
        downloadFonts: validatedData.downloadFonts,
        embedFonts: validatedData.embedFonts,
        usePictureSources: validatedData.usePictureSources,
        optimizeJavaScript: validatedData.optimizeJavaScript,
        optimizeLocalCssOnly: validatedData.optimizeLocalCssOnly,
        optimizeSingleCss: validatedData.optimizeSingleCss,
        singleCssFileName: validatedData.singleCssFileName,
        optimizeSingleJs: validatedData.optimizeSingleJs,
        singleJsFileName: validatedData.singleJsFileName
      });
      
      // Start optimization process in the background
      processOptimizationJob(job.id, validatedData.url, validatedData.optimizeImages, validatedData.compressionLevel, validatedData.downloadFonts, validatedData.embedFonts, validatedData.usePictureSources, validatedData.optimizeJavaScript, validatedData.optimizeLocalCssOnly, validatedData.optimizeSingleCss, validatedData.singleCssFileName, validatedData.optimizeSingleJs, validatedData.singleJsFileName)
        .catch(err => console.error(`Error processing job ${job.id}:`, err));
      
      // Return job ID for status checking
      res.status(201).json({ jobId: job.id });
    } catch (error) {
      if (error instanceof ZodError) {
        const validationError = fromZodError(error);
        res.status(400).json({ error: validationError.message });
      } else {
        console.error("Error creating optimization job:", error);
        res.status(500).json({ error: "Failed to create optimization job" });
      }
    }
  });

  // Get optimization job status
  app.get("/api/optimize/:jobId", async (req: Request, res: Response) => {
    try {
      const jobId = parseInt(req.params.jobId);
      
      if (isNaN(jobId)) {
        return res.status(400).json({ error: "Invalid job ID" });
      }
      
      const job = await storage.getOptimizationJob(jobId);
      
      if (!job) {
        return res.status(404).json({ error: "Optimization job not found" });
      }
      
      // Format response for frontend
      const progress: OptimizationProgress = {
        jobId: job.id,
        status: job.status,
        steps: {
          ...(job.optimizeJavaScript ? {
            js: {
              status: getStepStatus(job, 'js')
            }
          } : {}),
          css: {
            status: getStepStatus(job, 'css')
          },
          html: {
            status: getStepStatus(job, 'html')
          },
          ...(job.optimizeImages ? {
            images: {
              status: getStepStatus(job, 'images')
            }
          } : {}),
          package: {
            status: getStepStatus(job, 'package')
          }
        }
      };
      
      // Include error message if job failed
      if (job.status === 'failed' && job.error) {
        progress.error = job.error;
      }
      
      // Add details for completed steps
      if (job.originalSizes?.js !== undefined && job.optimizedSizes?.js !== undefined) {
        progress.steps.js.details = {
          count: job.fileStats?.jsCount || 0,
          original: job.originalSizes.js,
          minified: job.optimizedSizes.js
        };
      }
      
      if (job.originalSizes?.css !== undefined && job.optimizedSizes?.css !== undefined) {
        progress.steps.css.details = {
          count: job.fileStats?.cssCount || 0,
          original: job.originalSizes.css,
          minified: job.optimizedSizes.css
        };
      }
      
      if (job.originalSizes?.html !== undefined && job.optimizedSizes?.html !== undefined) {
        progress.steps.html.details = {
          original: job.originalSizes.html,
          optimized: job.optimizedSizes.html
        };
      }
      
      // Add images step if image optimization was requested
      if (job.optimizeImages) {
        progress.steps.images = {
          status: getStepStatus(job, 'images')
        };
        
        if (job.originalSizes?.images !== undefined && job.optimizedSizes?.images !== undefined) {
          progress.steps.images.details = {
            count: job.fileStats?.imageCount || 0,
            original: job.originalSizes.images,
            optimized: job.optimizedSizes.images
          };
        }
      }
      
      // Add package details if completed
      if (job.packageName && job.packageSize) {
        progress.steps.package.details = {
          filename: job.packageName,
          size: job.packageSize
        };
      }
      
      res.json(progress);
    } catch (error) {
      console.error("Error getting optimization status:", error);
      res.status(500).json({ error: "Failed to get optimization status" });
    }
  });

  // Get optimization results
  app.get("/api/optimize/:jobId/results", async (req: Request, res: Response) => {
    try {
      const jobId = parseInt(req.params.jobId);
      
      if (isNaN(jobId)) {
        return res.status(400).json({ error: "Invalid job ID" });
      }
      
      const job = await storage.getOptimizationJob(jobId);
      
      if (!job) {
        return res.status(404).json({ error: "Optimization job not found" });
      }
      
      if (job.status !== 'completed') {
        return res.status(400).json({ error: "Optimization is not yet complete" });
      }
      
      // Calculate total reduction percentage
      let totalOriginalSize = 0;
      let totalOptimizedSize = 0;
      
      if (job.originalSizes && job.optimizedSizes) {
        if (job.originalSizes.js && job.optimizedSizes.js) {
          totalOriginalSize += job.originalSizes.js;
          totalOptimizedSize += job.optimizedSizes.js;
        }
        
        if (job.originalSizes.css && job.optimizedSizes.css) {
          totalOriginalSize += job.originalSizes.css;
          totalOptimizedSize += job.optimizedSizes.css;
        }
        
        if (job.originalSizes.html && job.optimizedSizes.html) {
          totalOriginalSize += job.originalSizes.html;
          totalOptimizedSize += job.optimizedSizes.html;
        }
        
        if (job.originalSizes.images && job.optimizedSizes.images) {
          totalOriginalSize += job.originalSizes.images;
          totalOptimizedSize += job.optimizedSizes.images;
        }
      }
      
      const totalReduction = totalOriginalSize > 0 
        ? Math.round((1 - (totalOptimizedSize / totalOriginalSize)) * 100) 
        : 0;
      
      // Prepare result object
      const result: OptimizationResult = {
        totalReduction,
        requestsSaved: job.fileStats?.requestsSaved || 0,
        // Simulate load time improvement based on size reduction
        loadTimeImprovement: Math.round(totalReduction / 30 * 10) / 10, // Rough estimate in seconds
        packageName: job.packageName || '',
        packageSize: job.packageSize || 0,
        downloadUrl: `/api/optimize/${jobId}/download`
      };
      
      res.json(result);
    } catch (error) {
      console.error("Error getting optimization results:", error);
      res.status(500).json({ error: "Failed to get optimization results" });
    }
  });

  // Download optimized package
  app.get("/api/optimize/:jobId/download", async (req: Request, res: Response) => {
    try {
      const jobId = parseInt(req.params.jobId);
      
      if (isNaN(jobId)) {
        return res.status(400).json({ error: "Invalid job ID" });
      }
      
      const job = await storage.getOptimizationJob(jobId);
      
      if (!job) {
        return res.status(404).json({ error: "Optimization job not found" });
      }
      
      if (job.status !== 'completed' || !job.packagePath) {
        return res.status(400).json({ error: "Package is not available" });
      }
      
      // Check if file exists
      if (!fs.existsSync(job.packagePath)) {
        return res.status(404).json({ error: "Package file not found" });
      }
      
      // Send the file for download
      if (job.packageName) {
        res.download(job.packagePath, job.packageName);
      } else {
        res.download(job.packagePath);
      }
    } catch (error) {
      console.error("Error downloading package:", error);
      res.status(500).json({ error: "Failed to download package" });
    }
  });

  // Create HTTP server
  const httpServer = createServer(app);
  return httpServer;
}

// Helper function to determine step status
function getStepStatus(job: any, step: string): "pending" | "processing" | "completed" | "error" {
  if (job.status === 'failed' && job.error) {
    return "error";
  }
  
  if (step === 'js') {
    if (job.originalSizes?.js !== undefined && job.optimizedSizes?.js !== undefined) {
      return "completed";
    }
  } else if (step === 'css') {
    if (job.originalSizes?.css !== undefined && job.optimizedSizes?.css !== undefined) {
      return "completed";
    }
  } else if (step === 'html') {
    if (job.originalSizes?.html !== undefined && job.optimizedSizes?.html !== undefined) {
      return "completed";
    }
  } else if (step === 'images') {
    if (job.optimizeImages) {
      if (job.originalSizes?.images !== undefined && job.optimizedSizes?.images !== undefined) {
        return "completed";
      }
      return job.status === 'processing' ? "processing" : "pending";
    }
  } else if (step === 'package') {
    if (job.packagePath && job.packageName) {
      return "completed";
    }
    return job.status === 'completed' ? "completed" : job.status === 'processing' ? "processing" : "pending";
  }
  
  return job.status === 'processing' ? "processing" : "pending";
}

// Process optimization job asynchronously
async function processOptimizationJob(
  jobId: number, 
  url: string, 
  optimizeImages: boolean, 
  compressionLevel: number,
  downloadFonts: boolean,
  embedFonts: boolean,
  usePictureSources: boolean,
  optimizeJavaScript: boolean,
  optimizeLocalCssOnly: boolean,
  optimizeSingleCss: boolean,
  singleCssFileName: string,
  optimizeSingleJs: boolean,
  singleJsFileName: string
): Promise<void> {
  try {
    const optimizer = new WebpageOptimizer(jobId, url, optimizeImages, compressionLevel, downloadFonts, embedFonts, usePictureSources, optimizeJavaScript, optimizeLocalCssOnly, optimizeSingleCss, singleCssFileName, optimizeSingleJs, singleJsFileName, storage);
    await optimizer.optimize();
  } catch (error) {
    console.error(`Error processing job ${jobId}:`, error);
    try {
      await storage.updateOptimizationJobStatus(jobId, 'failed');
    } catch (storageError) {
      console.error(`Error updating job status for ${jobId}:`, storageError);
    }
  }
}
