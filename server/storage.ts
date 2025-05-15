import { optimizationJobs, type OptimizationJob, type InsertOptimizationJob, 
  type User, type InsertUser, users } from "@shared/schema";

// Interface for storage operations
export interface IStorage {
  // User operations
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  // Optimization job operations
  createOptimizationJob(job: InsertOptimizationJob): Promise<OptimizationJob>;
  getOptimizationJob(id: number): Promise<OptimizationJob | undefined>;
  updateOptimizationJobStatus(id: number, status: string): Promise<OptimizationJob | undefined>;
  updateOptimizationJobStep(
    id: number, 
    step: string, 
    status: string, 
    details?: any, 
    error?: string
  ): Promise<OptimizationJob | undefined>;
  updateOptimizationJobPackage(
    id: number, 
    packagePath: string, 
    packageSize: number, 
    packageName: string
  ): Promise<OptimizationJob | undefined>;
  cleanupExpiredJobs(): Promise<void>;
}

export class MemStorage implements IStorage {
  private users: Map<number, User>;
  private jobs: Map<number, OptimizationJob>;
  private currentUserId: number;
  private currentJobId: number;

  constructor() {
    this.users = new Map();
    this.jobs = new Map();
    this.currentUserId = 1;
    this.currentJobId = 1;
  }

  // User operations
  async getUser(id: number): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(
      (user) => user.username === username,
    );
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = this.currentUserId++;
    const user: User = { ...insertUser, id };
    this.users.set(id, user);
    return user;
  }

  // Optimization job operations
  async createOptimizationJob(insertJob: InsertOptimizationJob): Promise<OptimizationJob> {
    const id = this.currentJobId++;
    const now = new Date();
    
    // Set expiration to 24 hours from now
    const expiresAt = new Date(now);
    expiresAt.setHours(expiresAt.getHours() + 24);
    
    const job: OptimizationJob = {
      ...insertJob,
      id,
      status: "pending",
      error: null,
      originalSizes: {},
      optimizedSizes: {},
      fileStats: {},
      packagePath: null,
      packageSize: null,
      packageName: null,
      createdAt: now,
      expiresAt
    };
    
    this.jobs.set(id, job);
    return job;
  }

  async getOptimizationJob(id: number): Promise<OptimizationJob | undefined> {
    return this.jobs.get(id);
  }

  async updateOptimizationJobStatus(id: number, status: string): Promise<OptimizationJob | undefined> {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    
    job.status = status;
    this.jobs.set(id, job);
    return job;
  }

  async updateOptimizationJobStep(
    id: number, 
    step: string, 
    status: string, 
    details?: any, 
    error?: string
  ): Promise<OptimizationJob | undefined> {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    
    // Update original sizes or optimized sizes based on the details
    if (details) {
      if (step === "js" || step === "css" || step === "html" || step === "images") {
        if (details.original && !job.originalSizes) {
          job.originalSizes = {};
        }
        if (details.original) {
          job.originalSizes = {
            ...job.originalSizes,
            [step]: details.original
          };
        }
        
        if ((details.minified || details.optimized) && !job.optimizedSizes) {
          job.optimizedSizes = {};
        }
        if (details.minified) {
          job.optimizedSizes = {
            ...job.optimizedSizes,
            [step]: details.minified
          };
        } else if (details.optimized) {
          job.optimizedSizes = {
            ...job.optimizedSizes,
            [step]: details.optimized
          };
        }
        
        // Update file stats based on step and details
        if (!job.fileStats) {
          job.fileStats = {};
        }
        
        if (step === "js" && details.count) {
          job.fileStats = {
            ...job.fileStats,
            jsCount: details.count
          };
        } else if (step === "css" && details.count) {
          job.fileStats = {
            ...job.fileStats,
            cssCount: details.count
          };
        } else if (step === "images" && details.count) {
          job.fileStats = {
            ...job.fileStats,
            imageCount: details.count
          };
        }
      }
    }
    
    // Update error if provided
    if (error) {
      job.error = error;
    }
    
    // If any step failed, update overall job status
    if (status === "error") {
      job.status = "failed";
    }
    
    this.jobs.set(id, job);
    return job;
  }

  async updateOptimizationJobPackage(
    id: number, 
    packagePath: string, 
    packageSize: number, 
    packageName: string
  ): Promise<OptimizationJob | undefined> {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    
    job.packagePath = packagePath;
    job.packageSize = packageSize;
    job.packageName = packageName;
    job.status = "completed";
    
    // Calculate requests saved based on file stats
    if (job.fileStats) {
      const jsCount = job.fileStats.jsCount || 0;
      const cssCount = job.fileStats.cssCount || 0;
      const imageCount = job.fileStats.imageCount || 0;
      
      // Request saved formula: original number of resources - optimized (1 JS, 1 CSS, same images)
      const requestsSaved = (jsCount - 1) + (cssCount - 1);
      
      job.fileStats = {
        ...job.fileStats,
        requestsSaved
      };
    }
    
    this.jobs.set(id, job);
    return job;
  }

  async cleanupExpiredJobs(): Promise<void> {
    const now = new Date();
    
    for (const [id, job] of this.jobs.entries()) {
      if (job.expiresAt && job.expiresAt < now) {
        this.jobs.delete(id);
      }
    }
  }
}

export const storage = new MemStorage();
