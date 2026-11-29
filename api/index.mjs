let appPromise = null;

export default async function handler(req, res) {
  try {
    if (!appPromise) {
      appPromise = import('./_server.cjs').then((m) => {
        const mod = m.default || m;
        return mod.default || mod;
      });
    }
    const app = await appPromise;
    return app(req, res);
  } catch (err) {
    appPromise = null;
    console.error('Vercel API bootstrap error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: 'Server initialization failed.',
        detail: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}
