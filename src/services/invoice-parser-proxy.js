'use strict';

/**
 * Shared invoice-parser upload logic — used by both received-invoice and
 * received-expense controllers (same Z.ai pipeline for both document types).
 * Extracted to a service so neither controller depends on the other.
 */
const { decryptSecret } = require('./secret-crypto');
const fs = require('fs');
const os = require('os');
const axios = require('axios');
const { checkBaseUrl, outboundAxiosOptions, upstreamError } = require('./outbound-url');
const FormData = require('form-data');
const { getMe } = require('./me-settings');

// koa-body 6 / formidable 2 file: filepath, originalFilename, mimetype (issues/406)
async function readUploadedPdfBuffer(ctx) {
  const files = ctx.request && ctx.request.files;
  if (files) {
    const candidates = [];
    Object.keys(files).forEach((key) => {
      const value = files[key];
      if (Array.isArray(value)) candidates.push(...value);
      else candidates.push(value);
    });
    const file = candidates.find((f) => isPdf(f)) || candidates[0];
    if (file && file.filepath) {
      const buffer = fs.readFileSync(file.filepath);
      cleanupTempFile(file.filepath);
      return buffer;
    }
  }
  if (ctx.request?.body && Buffer.isBuffer(ctx.request.body)) return ctx.request.body;
  if (ctx.req?.body && Buffer.isBuffer(ctx.req.body)) return ctx.req.body;
  return null;
}

function isPdf(file) {
  if (!file) return false;
  const name = (file.originalFilename || '').toLowerCase();
  const type = (file.mimetype || '').toLowerCase();
  return name.endsWith('.pdf') || type === 'application/pdf';
}

function cleanupTempFile(filePath) {
  try {
    if (filePath && filePath.startsWith(os.tmpdir())) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}

/**
 * Sends one invoice file to the invoice-parser service configured on `me` and
 * returns its JSON. Throws when the parser is not configured or fails.
 * Used by the form upload below and by the e-mail inbox (issues/493).
 */
async function parseInvoiceFile(buffer, { filename = 'invoice.pdf', contentType = 'application/pdf', me } = {}) {
  const meSettings = me || (await getMe());
  if (!meSettings?.invoice_parser_api_url || !meSettings?.invoice_parser_api_token) {
    const error = new Error('Invoice parser API is not configured');
    error.notConfigured = true;
    throw error;
  }

  // an admin-configured URL: https and public addresses only (issues/378)
  const baseUrl = checkBaseUrl(meSettings.invoice_parser_api_url);
  const form = new FormData();
  form.append('file', buffer, { filename, contentType });
  // the tenant is the customer: the parser must never return it as the vendor
  if (meSettings.name) form.append('customer_name', String(meSettings.name));
  if (meSettings.nif) form.append('customer_tax_id', String(meSettings.nif));

  const response = await axios.post(`${baseUrl}/api/parse`, form, {
    headers: { 'X-API-Key': decryptSecret(meSettings.invoice_parser_api_token), ...form.getHeaders() },
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    responseType: 'json',
    timeout: 120000,
    ...outboundAxiosOptions(),
  });
  return response.data;
}

/**
 * Forwards an uploaded PDF to the Z.ai invoice-parser service configured on `me`.
 * @param {object} strapi
 * @param {object} ctx
 * @returns the parsed JSON from the parser service, or a ctx error response.
 */
async function proxyUpload(strapi, ctx) {
  try {
    const pdfBuffer = await readUploadedPdfBuffer(ctx);
    if (!pdfBuffer || !pdfBuffer.length) {
      return ctx.badRequest('No PDF file was provided.');
    }
    return await parseInvoiceFile(pdfBuffer);
  } catch (error) {
    if (error.notConfigured) return ctx.badRequest(error.message);
    return upstreamError(ctx, error, 'invoice-parser upload', 'Failed to process the invoice PDF.');
  }
}

module.exports = { proxyUpload, parseInvoiceFile };
