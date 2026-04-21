// src/middleware/error.middleware.ts
// catches any unhandled errors thrown from async route handlers.

import { Request, Response, NextFunction } from "express";

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  console.log(`💢 unhandled error: ${err.message}`);
  console.log(err.stack);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
  })
}

// wraps route handlers so errors are forwarded to error handler.
// fn: may be async or sync function 
// Promise.resolve ensures both are treated as async so .catch(next) work
// usage: router.get('/', asyncHandler(controller.method))
export function asyncHandler(fn: Function) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  }
}