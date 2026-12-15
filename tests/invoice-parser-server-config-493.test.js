/**
 * issues/493 (2026-12-15): the invoice parser was configured tenant by tenant
 * (me.invoice_parser_api_url/token, set by a script on the sites of the
 * time), so a tenant made later with create-tenant.sh had none and its e-mail
 * inbox could not read any invoice. Without its own settings a tenant now uses
 * the server's INVOICE_PARSER_API_URL/TOKEN (copied from envs/_shared.env).
 */
jest.mock('axios', () => ({ post: jest.fn() }));
jest.mock('@/services/me-settings', () => ({ getMe: jest.fn() }));
jest.mock('@/services/secret-crypto', () => ({ decryptSecret: (v) => `decrypted-${v}` }));
jest.mock('@/services/outbound-url', () => ({
  checkBaseUrl: (v) => v,
  outboundAxiosOptions: () => ({}),
  upstreamError: () => {},
}));

const axios = require('axios');
const { parseInvoiceFile } = require('@/services/invoice-parser-proxy');

const KEYS = ['INVOICE_PARSER_API_URL', 'INVOICE_PARSER_API_TOKEN'];
const saved = {};
beforeEach(() => {
  KEYS.forEach((k) => (saved[k] = process.env[k]));
  axios.post.mockReset().mockResolvedValue({ data: { invoice_number: 'F-1' } });
});
afterEach(() => KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]))));

const buffer = Buffer.from('%PDF-1.4');

test("the tenant's own settings win", async () => {
  process.env.INVOICE_PARSER_API_URL = 'https://server.example.org';
  process.env.INVOICE_PARSER_API_TOKEN = 'server-key';
  await parseInvoiceFile(buffer, { me: { invoice_parser_api_url: 'https://own.example.org', invoice_parser_api_token: 'own' } });
  expect(axios.post.mock.calls[0][0]).toBe('https://own.example.org/api/parse');
  expect(axios.post.mock.calls[0][2].headers['X-API-Key']).toBe('decrypted-own');
});

test("without them, the server's", async () => {
  process.env.INVOICE_PARSER_API_URL = 'https://server.example.org';
  process.env.INVOICE_PARSER_API_TOKEN = 'server-key';
  const parsed = await parseInvoiceFile(buffer, { me: { invoice_parser_api_url: '', invoice_parser_api_token: null } });
  expect(parsed).toEqual({ invoice_number: 'F-1' });
  expect(axios.post.mock.calls[0][0]).toBe('https://server.example.org/api/parse');
  expect(axios.post.mock.calls[0][2].headers['X-API-Key']).toBe('server-key');
});

test('neither: not configured', async () => {
  delete process.env.INVOICE_PARSER_API_URL;
  delete process.env.INVOICE_PARSER_API_TOKEN;
  await expect(parseInvoiceFile(buffer, { me: {} })).rejects.toMatchObject({ notConfigured: true });
  expect(axios.post).not.toHaveBeenCalled();
});
