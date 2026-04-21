// src/app.ts

import express from 'express';
import cors from 'cors';
import { pool } from './db/pool';
import { IdentityService } from './identity/services/identity.service';
import { IdentityController } from './identity/controllers/identity.controller';
import { buildIdentityRouter } from './identity/routes/identity.routes';
import { errorHandler } from './shared/middleware/error.middleware';

import { createAuthRouter }       from './auth/routes/auth.routes';
import { EmailSender }            from './config/email.sender';


const app = express();

app.use(cors())

app.use(express.json());
app.use(express.urlencoded({ extended: true }));


// dependency injection
const identityService     = new IdentityService(pool);
const identityController  = new IdentityController(identityService);

const emailSender =  new EmailSender();

app.use('/api/identities', buildIdentityRouter(identityController));

app.use('/api/auth',       createAuthRouter(pool, emailSender));


// health-check endpoint
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString()});
});

// 404 catch-all
app.use((_res, res) => {
  res.status(404).json({ status: 'ok', message: 'Route not found' });
});

// global error handler
app.use(errorHandler);

export default app;