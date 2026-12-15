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

// What the parser reads: PDFs and phone photos (issues/494). The parser looks
// at the bytes itself; this only picks the right upload and labels it.
const KINDS = {
  pdf: { ext: /\.pdf$/, types: ['application/pdf'], filename: 'invoice.pdf', contentType: 'application/pdf' },
  jpeg: { ext: /\.jpe?g$/, types: ['image/jpeg', 'image/jpg', 'image/pjpeg'], filename: 'invoice.jpg', contentType: 'image/jpeg' },
  png: { ext: /\.png$/, types: ['image/png'], filename: 'invoice.png', contentType: 'image/png' },
};

function fileKind(file) {
  if (!file) return null;
  const name = (file.originalFilename || '').toLowerCase();
  const type = (file.mimetype || '').toLowerCase();
  return Object.keys(KINDS).find((k) => KINDS[k].types.includes(type) || KINDS[k].ext.test(name)) || null;
}

// koa-body 6 / formidable 2 file: filepath, originalFilename, mimetype (issues/406)
async function readUploadedFile(ctx) {
  const files = ctx.request && ctx.request.files;
  if (files) {
    const candidates = [];
    Object.keys(files).forEach((key) => {
      const value = files[key];
      if (Array.isArray(value)) candidates.push(...value);
      else candidates.push(value);
    });
    const file = candidates.find((f) => fileKind(f) === 'pdf') || candidates.find((f) => fileKind(f)) || candidates[0];
    if (file && file.filepath) {
      const buffer = fs.readFileSync(file.filepath);
      candidates.forEach((f) => cleanupTempFile(f && f.filepath));
      return { buffer, kind: fileKind(file) };
    }
  }
  if (ctx.request?.body && Buffer.isBuffer(ctx.request.body)) return { buffer: ctx.request.body, kind: null };
  if (ctx.req?.body && Buffer.isBuffer(ctx.req.body)) return { buffer: ctx.req.body, kind: null };
  return null;
}

function cleanupTempFile(filePath) {
  try {
    if (filePath && filePath.startsWith(os.tmpdir())) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}

/**
 * Sends one invoice file (PDF or photo) to the invoice-parser service configured
 * on `me` and returns its JSON. Throws when the parser is not configured or
 * fails. Used by the form upload below and by the e-mail inbox (issues/493).
 */
async function parseInvoiceFile(buffer, { filename = 'invoice.pdf', contentType = 'application/pdf', me } = {}) {
  const meSettings = me || (await getMe());
  // the tenant's own settings, else the server's (issues/493): a tenant made by
  // create-tenant.sh gets INVOICE_PARSER_API_URL/TOKEN from envs/_shared.env
  const ownUrl = meSettings?.invoice_parser_api_url;
  const ownToken = meSettings?.invoice_parser_api_token;
  const own = Boolean(ownUrl && ownToken);
  const apiUrl = own ? ownUrl : process.env.INVOICE_PARSER_API_URL;
  const apiToken = own ? decryptSecret(ownToken) : process.env.INVOICE_PARSER_API_TOKEN;
  if (!apiUrl || !apiToken) {
    const error = new Error('Invoice parser API is not configured');
    error.notConfigured = true;
    throw error;
  }

  // an admin-configured URL: https and public addresses only (issues/378)
  const baseUrl = checkBaseUrl(apiUrl);
  const form = new FormData();
  form.append('file', buffer, { filename, contentType });
  // the tenant is the customer: the parser must never return it as the vendor
  if (meSettings.name) form.append('customer_name', String(meSettings.name));
  if (meSettings.nif) form.append('customer_tax_id', String(meSettings.nif));

  const response = await axios.post(`${baseUrl}/api/parse`, form, {
    headers: { 'X-API-Key': apiToken, ...form.getHeaders() },
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    responseType: 'json',
    timeout: 120000,
    ...outboundAxiosOptions(),
  });
  return response.data;
}

/**
 * Forwards an uploaded PDF or photo to the Z.ai invoice-parser service configured on `me`.
 * @param {object} strapi
 * @param {object} ctx
 * @returns the parsed JSON from the parser service, or a ctx error response.
 */
async function proxyUpload(strapi, ctx) {
  try {
    const upload = await readUploadedFile(ctx);
    if (!upload || !upload.buffer || !upload.buffer.length) {
      return ctx.badRequest('No PDF or photo was provided.');
    }
    // unknown kinds go on as a PDF, as before: the parser tells them apart by their bytes
    const { filename, contentType } = KINDS[upload.kind] || KINDS.pdf;
    return await parseInvoiceFile(upload.buffer, { filename, contentType });
  } catch (error) {
    if (error.notConfigured) return ctx.badRequest(error.message);
    return upstreamError(ctx, error, 'invoice-parser upload', 'Failed to process the invoice file.');
  }
}

module.exports = { proxyUpload, parseInvoiceFile };
