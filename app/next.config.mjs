export default {
  // One public address: the page reaches Convex, websocket included, through the app.
  async rewrites() { return [{ source: '/convex/api/:version/sync', destination: 'http://convex:3210/api/:version/sync' }] },
  experimental: { proxyTimeout: 600_000, proxyClientMaxBodySize: '500mb' },
}
