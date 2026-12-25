import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const queryMock = vi.fn();
vi.mock("../lib/db", () => ({ query: (...args: unknown[]) => queryMock(...args) }));

const originalFetch = global.fetch;

describe("getShopifyAccessToken", () => {
  beforeEach(() => {
    vi.resetModules();
    queryMock.mockReset();
    process.env.SHOPIFY_STORE_DOMAIN = "test-shop.myshopify.com";
    process.env.SHOPIFY_CLIENT_ID = "client-id";
    process.env.SHOPIFY_CLIENT_SECRET = "client-secret";
    delete process.env.SHOPIFY_APP_CLIENT_ID;
    delete process.env.SHOPIFY_APP_CLIENT_SECRET;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("reuses a still-valid token from the database without refreshing", async () => {
    queryMock.mockResolvedValueOnce([
      { access_token: "shpat_existing", expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() },
    ]);
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    const token = await getShopifyAccessToken();

    expect(token).toBe("shpat_existing");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refreshes via client_credentials when the stored token is expired", async () => {
    queryMock
      .mockResolvedValueOnce([{ access_token: "shpat_old", expires_at: new Date(Date.now() - 1000).toISOString() }])
      .mockResolvedValueOnce([]); // the UPDATE/INSERT call

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "shpat_fresh", expires_in: 86400 }),
    }) as unknown as typeof fetch;

    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    const token = await getShopifyAccessToken();

    expect(token).toBe("shpat_fresh");
    expect(global.fetch).toHaveBeenCalledWith(
      "https://test-shop.myshopify.com/admin/oauth/access_token",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("refreshes when no token row exists yet", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "shpat_new", expires_in: 86400 }),
    }) as unknown as typeof fetch;

    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    const token = await getShopifyAccessToken();

    expect(token).toBe("shpat_new");
  });

  it("throws a clear error when Shopify rejects the refresh", async () => {
    queryMock.mockResolvedValueOnce([]);
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => '{"error":"invalid_client"}',
    }) as unknown as typeof fetch;

    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    await expect(getShopifyAccessToken()).rejects.toThrow(/Shopify token refresh failed \(401\)/);
  });

  const stored = (access_token: string) => [{ access_token, expires_at: new Date(Date.now() + 3600000).toISOString() }];

  it("uses a newer database token after rejection without rotating it", async () => {
    queryMock.mockResolvedValueOnce(stored("old")).mockResolvedValueOnce(stored("new"));
    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    expect(await getShopifyAccessToken()).toBe("old");
    expect(await getShopifyAccessToken("old")).toBe("new");
    expect(await getShopifyAccessToken("old")).toBe("new");
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("shares a single refresh for concurrent 401 responses even before expiry", async () => {
    queryMock.mockResolvedValue(stored("old"));
    global.fetch = vi.fn().mockResolvedValue(Response.json({ access_token: "new", expires_in: 86400 }));
    const { getShopifyAccessToken } = await import("../lib/shopify/tokenService");
    await getShopifyAccessToken();
    expect(await Promise.all([getShopifyAccessToken("old"), getShopifyAccessToken("old")])).toEqual(["new","new"]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("retries REST once with the renewed token", async () => {
    queryMock.mockResolvedValue(stored("old"));
    const f = vi.fn().mockResolvedValueOnce(new Response("", {status:401}))
      .mockResolvedValueOnce(Response.json({access_token:"new",expires_in:86400}))
      .mockResolvedValueOnce(Response.json({shop:{plan_name:"test"}}));
    global.fetch = f;
    const { getShopPlan } = await import("../lib/shopify/client");
    expect((await getShopPlan()).planName).toBe("test");
    expect(f.mock.calls[2][1].headers["X-Shopify-Access-Token"]).toBe("new");
  });

  it.each([401,403])("bounds GraphQL auth retries for HTTP %i", async status => {
    queryMock.mockResolvedValue(stored("old"));
    const f = vi.fn().mockResolvedValueOnce(new Response("", {status}))
      .mockResolvedValueOnce(Response.json({access_token:"new",expires_in:86400}))
      .mockResolvedValueOnce(new Response("", {status}));
    global.fetch = f;
    const { getShopifyListingData } = await import("../lib/shopify/client");
    await expect(getShopifyListingData("123")).rejects.toThrow("Shopify GraphQL " + status);
    expect(f).toHaveBeenCalledTimes(status === 401 ? 3 : 1);
    if (status === 401) expect(f.mock.calls[2][1].headers["X-Shopify-Access-Token"]).toBe("new");
  });
});
