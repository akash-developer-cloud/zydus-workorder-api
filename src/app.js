import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import siteRoutes from './routes/siteRoutes.js';
import roleRoutes from './routes/roleRoutes.js';
import masterRoutes from './workorder/masterRoutes.js';
import workOrderRoutes from './workorder/workOrderRoutes.js';
import workOrderExtraRoutes from './workorder/workOrderExtraRoutes.js';
import grnRoutes from './grn/grnRoutes.js';
import grnExtraRoutes from './grn/grnExtraRoutes.js';
import reportRoutes from './grn/reportRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5017;
const BASE_PATH = (process.env.BASE_PATH || '/workorder-api').replace(/\/+$/, '');

app.use(cors({
  origin: process.env.CORS_ORIGIN || '*'
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Redact sensitive tokens or passwords in URL logs
app.use((req, res, next) => {
  if (req.url && (req.url.includes('token=') || req.url.includes('access_token=') || req.url.includes('password='))) {
    req.originalUrl = req.url.replace(/([?&](?:token|access_token|password)=)[^&]*/gi, '$1[REDACTED]');
  }
  next();
});

const uploadsDirectory = path.join(__dirname, '../uploads');
const publicImagesDirectory = path.join(__dirname, '../public/images');

app.use('/uploads', express.static(uploadsDirectory));
app.use(`${BASE_PATH}/uploads`, express.static(uploadsDirectory));
app.use(`${BASE_PATH}/api/uploads`, express.static(uploadsDirectory));

app.use('/images', express.static(publicImagesDirectory));
app.use(`${BASE_PATH}/images`, express.static(publicImagesDirectory));
app.use(`${BASE_PATH}/api/images`, express.static(publicImagesDirectory));

const mountRoutes = (prefix) => {
  app.get(`${prefix}/health`, (req, res) => {
    res.json({
      success: true,
      service: 'zydus-workorder-api',
      message: 'Zydus Work Order & GRN API Service is running',
      path: prefix
    });
  });

  app.use(`${prefix}/auth`, authRoutes);
  app.use(`${prefix}/v1/auth`, authRoutes);
  app.use(`${prefix}/users`, userRoutes);
  app.use(`${prefix}/v1/users`, userRoutes);
  app.use(`${prefix}/sites`, siteRoutes);
  app.use(`${prefix}/v1/sites`, siteRoutes);
  app.use(`${prefix}/roles`, roleRoutes);
  app.use(`${prefix}/v1/roles`, roleRoutes);
  app.use(`${prefix}/masters`, masterRoutes);
  app.use(`${prefix}/v1/masters`, masterRoutes);
  app.use(`${prefix}/work-orders`, workOrderRoutes);
  app.use(`${prefix}/v1/work-orders`, workOrderRoutes);
  app.use(`${prefix}/grns`, grnRoutes);
  app.use(`${prefix}/v1/grns`, grnRoutes);
  app.use(`${prefix}/reports`, reportRoutes);
  app.use(`${prefix}/v1/reports`, reportRoutes);
  app.use(`${prefix}/v1`, workOrderExtraRoutes);
  app.use(`${prefix}`, workOrderExtraRoutes);
  app.use(`${prefix}/v1`, grnExtraRoutes);
  app.use(`${prefix}`, grnExtraRoutes);
};

mountRoutes(`${BASE_PATH}/api`);
mountRoutes(BASE_PATH);
mountRoutes('/api');

app.use((err, req, res, next) => {
  const safeUrl = (req.originalUrl || req.url || '').replace(/([?&](?:token|access_token|password)=)[^&]*/gi, '$1[REDACTED]');
  console.error(`Unhandled Error [${req.method} ${safeUrl}]:`, err?.message || err);
  res.status(500).json({ success: false, message: err.message || 'Internal Server Error' });
});

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
const isTestEnv = process.env.NODE_ENV === 'test' || process.env.npm_lifecycle_event === 'test';

if (isDirectRun && !isTestEnv) {
  app.listen(PORT, () => {
    console.log(`zydus-workorder-api listening on port ${PORT} (base path: ${BASE_PATH})`);
  });
}

export default app;
