/**
 * Regression test for issues/406: uploading a PDF on a received invoice or
 * expense always answered «No PDF file was provided.». The proxy read
 * `file.path`, `file.name` and `file.type`, but koa-body 6 / formidable 2 give
 * `filepath`, `originalFilename` and `mimetype`. The upload goes through the
 * real koa-body here, so the test follows whatever shape it really gives.
 */
const fs = require('fs');
const os = require('os');
const Koa = require('koa');
const { koaBody } = require('koa-body');

jest.mock('axios', () => ({ post: jest.fn() }));
jest.mock('@/services/me-settings', () => ({ getMe: jest.fn() }));
jest.mock('@/services/secret-crypto', () => ({ decryptSecret: (v) => `decrypted-${v}` }));
jest.mock('@/services/outbound-url', () => ({
  checkBaseUrl: (v) => v,
  outboundAxiosOptions: () => ({}),
  upstreamError: (ctx, error) => {
    ctx.status = 502;
    ctx.body = { error: error.message };
  },
}));

const axios = require('axios');
const { getMe } = require('@/services/me-settings');
const { proxyUpload } = require('@/services/invoice-parser-proxy');

const PDF = Buffer.from('%PDF-1.4 test invoice');

describe('invoice parser upload (issues/406)', () => {
  let server;
  let url;
  let tempFiles;

  beforeEach(async () => {
    axios.post.mockReset().mockResolvedValue({ data: { invoice: 'parsed' } });
    getMe.mockReset().mockResolvedValue({
      invoice_parser_api_url: 'https://parser.example.org',
      invoice_parser_api_token: 'token',
    });
    tempFiles = [];

    const app = new Koa();
    // Strapi adds ctx.badRequest; plain Koa doesn't have it
    app.context.badRequest = function badRequest(message) {
      this.status = 400;
      this.body = { error: message };
    };
    app.use(koaBody({ multipart: true }));
    app.use(async (ctx) => {
      tempFiles = Object.values(ctx.request.files || {}).flat().map((f) => f.filepath);
      const result = await proxyUpload(null, ctx);
      if (result !== undefined) ctx.body = result;
    });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    url = `http://127.0.0.1:${server.address().port}/`;
  });

  afterEach(() => new Promise((resolve) => {
    server.close(resolve);
  }));

  const send = (form) => fetch(url, { method: 'POST', body: form });

  const pdfForm = () => {
    const form = new FormData();
    form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'factura.pdf');
    return form;
  };

  it('forwards the uploaded PDF to the parser and returns its answer', async () => {
    const res = await send(pdfForm());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ invoice: 'parsed' });
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [target, form, options] = axios.post.mock.calls[0];
    expect(target).toBe('https://parser.example.org/api/parse');
    expect(form.getBuffer().includes(PDF)).toBe(true);
    expect(options.headers['X-API-Key']).toBe('decrypted-token');
  });

  it('removes the temporary upload file', async () => {
    await send(pdfForm());

    expect(tempFiles).toHaveLength(1);
    expect(tempFiles[0].startsWith(os.tmpdir())).toBe(true);
    expect(fs.existsSync(tempFiles[0])).toBe(false);
  });

  it('picks the PDF when other files come with it', async () => {
    const form = new FormData();
    form.append('notes', new Blob(['not a pdf'], { type: 'text/plain' }), 'notes.txt');
    form.append('file', new Blob([PDF]), 'FACTURA.PDF');

    await send(form);

    expect(axios.post.mock.calls[0][1].getBuffer().includes(PDF)).toBe(true);
  });

  // 2026-11-06 benchmark: without knowing the customer, the model sometimes
  // returned the tenant's own NIF as the supplier's, so no contact matched.
  it('sends the tenant name and NIF as the customer', async () => {
    getMe.mockResolvedValue({
      invoice_parser_api_url: 'https://parser.example.org',
      invoice_parser_api_token: 'token',
      name: 'Arran de terra SCCL',
      nif: 'F67427690',
    });

    await send(pdfForm());

    const body = axios.post.mock.calls[0][1].getBuffer().toString();
    expect(body).toMatch(/name="customer_name"\r\n\r\nArran de terra SCCL\r\n/);
    expect(body).toMatch(/name="customer_tax_id"\r\n\r\nF67427690\r\n/);
  });

  it('leaves the customer fields out when me has no NIF', async () => {
    await send(pdfForm());

    expect(axios.post.mock.calls[0][1].getBuffer().toString()).not.toMatch(/customer_tax_id/);
  });

  it('still refuses a request without a file', async () => {
    const res = await send(new FormData());

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'No PDF or photo was provided.' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  // issues/494: a phone photo of an invoice was sent on as «invoice.pdf» /
  // application/pdf; the parser now reads JPG/PNG, so the proxy says what it is.
  describe('photos (issues/494)', () => {
    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const partHeader = () => {
      const body = axios.post.mock.calls[0][1].getBuffer().toString('latin1');
      return /name="file"; filename="([^"]+)"\r\nContent-Type: ([^\r]+)/.exec(body);
    };

    it('forwards a JPG photo as an image', async () => {
      const form = new FormData();
      form.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'IMG_2041.JPG');

      const res = await send(form);

      expect(res.status).toBe(200);
      const [, filename, type] = partHeader();
      expect(filename).toBe('invoice.jpg');
      expect(type).toBe('image/jpeg');
      expect(axios.post.mock.calls[0][1].getBuffer().includes(JPEG)).toBe(true);
    });

    it('forwards a PNG photo as an image, even without a mimetype', async () => {
      const form = new FormData();
      form.append('file', new Blob([PNG]), 'captura.png');

      await send(form);

      const [, filename, type] = partHeader();
      expect(filename).toBe('invoice.png');
      expect(type).toBe('image/png');
    });

    it('still sends a PDF as a PDF', async () => {
      await send(pdfForm());

      const [, filename, type] = partHeader();
      expect(filename).toBe('invoice.pdf');
      expect(type).toBe('application/pdf');
    });

    it('prefers the PDF or photo over other files', async () => {
      const form = new FormData();
      form.append('notes', new Blob(['not an invoice'], { type: 'text/plain' }), 'notes.txt');
      form.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'factura.jpeg');

      await send(form);

      expect(axios.post.mock.calls[0][1].getBuffer().includes(JPEG)).toBe(true);
    });
  });
});
