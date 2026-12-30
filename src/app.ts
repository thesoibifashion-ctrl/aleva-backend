import express from 'express';
import { readFileSync } from 'node:fs';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import productRoutes from './routes/product.routes.js';
import collectionRoutes from './routes/collection.routes.js';
import materialRoutes from './routes/material.routes.js';
import colorRoutes from './routes/color.routes.js';
import quoteRoutes from './routes/quote.routes.js';
import adminQuoteRoutes from './routes/admin-quote.routes.js';
import contactRoutes from './routes/contact.routes.js';
import academyRoutes from './routes/academy.routes.js';
import adminProductRoutes from './routes/admin-product.routes.js';
import adminCollectionRoutes from './routes/admin-collection.routes.js';
import adminContactRoutes from './routes/admin-contact.routes.js';
import adminAcademyRoutes from './routes/admin-academy.routes.js';
import galleryRoutes from './routes/gallery.routes.js';
import adminGalleryRoutes from './routes/admin-gallery.routes.js';
import cartRoutes from './routes/cart.routes.js';
import favoriteRoutes from './routes/favorite.routes.js';
import homepageRoutes from './routes/homepage.routes.js';
import adminHomepageRoutes from './routes/admin-homepage.routes.js';
import customizationRoutes from './routes/customization.routes.js';
import adminCustomizationRoutes from './routes/admin-customization.routes.js';
import adminSettingsRoutes from './routes/admin-settings.routes.js';
import publicSettingsRoutes from './routes/public-settings.routes.js';
import adminCartRoutes from './routes/admin-cart.routes.js';
import trackingRoutes from './routes/tracking.routes.js';
import adminAnalyticsRoutes from './routes/admin-analytics.routes.js';
import adminMeasurementRoutes from './routes/admin-measurement.routes.js';
import currencyRoutes from './routes/currency.routes.js';
import adminCurrencyRoutes from './routes/admin-currency.routes.js';
import blogRoutes from './routes/blog.routes.js';
import adminBlogRoutes from './routes/admin-blog.routes.js';
import paystackRoutes from './routes/paystack.routes.js';
import mobileUploadSessionRoutes from './routes/mobile-upload-session.routes.js';
import studioRoutes from './routes/studio.routes.js';
import adminStudioRoutes from './routes/admin-studio.routes.js';
import makeupRoutes from './routes/makeup.routes.js';
import adminMakeupRoutes from './routes/admin-makeup.routes.js';
import sharedServiceRoutes from './routes/shared-service.routes.js';
import adminSharedServiceRoutes from './routes/admin-shared-service.routes.js';
import sharedServiceBookingRoutes from './routes/shared-service-booking.routes.js';
import adminSharedServiceBookingRoutes from './routes/admin-shared-service-booking.routes.js';
import { customerReferralRoutes, adminReferralRoutes } from './routes/referral-rewards.routes.js';
import adminBookkeepingRoutes from './routes/admin-bookkeeping.routes.js';
const openapi = JSON.parse(readFileSync(new URL('./config/openapi.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const app = express();

// ─── Security ─────────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors(corsOptions));
app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));
app.get("/", (req, res) => {
    res.json({ message: "server works" });
  });
// ─── Parsing ──────────────────────────────────────────────────────────────────
// Webhook route gets its own json parser that captures the raw body Buffer
// for Paystack HMAC-SHA512 signature verification.
app.use(
  '/api/payments/paystack/webhook',
  express.json({
    verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser(env.googleOAuthStateSecret));

// ─── Logging ──────────────────────────────────────────────────────────────────
app.use(requestLogger);

// Interactive API reference. The OpenAPI document is also available directly
// for clients and tooling at /api/docs.json.
app.get('/api/docs.json', (_req, res) => {
  res.json(openapi);
});
app.get('/api/docs', (_req, res) => {
  // Helmet's default CSP blocks Swagger UI's hosted assets; relax it only for
  // this documentation page while keeping the rest of the application policy.
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline' https://unpkg.com; script-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://unpkg.com; connect-src 'self'");
  res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aleva Backend API</title><link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="swagger-ui"></div><script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/api/docs.json',dom_id:'#swagger-ui',deepLinking:true,persistAuthorization:true});</script></body></html>`);
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/collections', collectionRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/colors', colorRoutes);
app.use('/api/currencies', currencyRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/admin/quotes', adminQuoteRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/academy', academyRoutes);
app.use('/api/admin/products', adminProductRoutes);
app.use('/api/admin/currencies', adminCurrencyRoutes);
app.use('/api/admin/measurements', adminMeasurementRoutes);
app.use('/api/admin/collections', adminCollectionRoutes);
app.use('/api/admin/contact', adminContactRoutes);
app.use('/api/admin/academy', adminAcademyRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/admin/gallery', adminGalleryRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/admin/blog', adminBlogRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/favorites', favoriteRoutes);
app.use('/api/home', homepageRoutes);
app.use('/api/admin/home', adminHomepageRoutes);
app.use('/api/customizations', customizationRoutes);
app.use('/api/admin/customizations', adminCustomizationRoutes);
app.use('/api/admin/settings', adminSettingsRoutes);
app.use('/api/settings', publicSettingsRoutes);
app.use('/api/admin/cart', adminCartRoutes);
app.use('/api/admin/analytics', adminAnalyticsRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/payments/paystack', paystackRoutes);
app.use('/api/checkout/mobile-sessions', mobileUploadSessionRoutes);
app.use('/api/studio', studioRoutes);
app.use('/api/admin/studio', adminStudioRoutes);
app.use('/api/makeup', makeupRoutes);
app.use('/api/admin/makeup', adminMakeupRoutes);
app.use('/api/services', sharedServiceRoutes);
app.use('/api/admin/services', adminSharedServiceRoutes);
app.use('/api/service-bookings', sharedServiceBookingRoutes);
app.use('/api/admin/service-bookings', adminSharedServiceBookingRoutes);
app.use('/api/referrals', customerReferralRoutes);
app.use('/api/admin/referrals', adminReferralRoutes);
app.use('/api/admin/bookkeeping', adminBookkeepingRoutes);

// ─── Error Handling ───────────────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

export default app;
