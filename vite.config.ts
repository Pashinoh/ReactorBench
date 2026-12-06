import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function localAnalyzeProxyPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'reactorbench-local-analyze-proxy',
    configureServer(server) {
      server.middlewares.use('/api/analyze', (req, res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let aborted = false;

        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 8192) {
            aborted = true;
            res.statusCode = 413;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Request body too large' }));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });

        req.on('end', () => {
          if (aborted) return;
          const body = Buffer.concat(chunks).toString('utf8');
          const forwarded = req.headers['x-forwarded-for'];
          const clientIp =
            typeof forwarded === 'string'
              ? forwarded.split(',')[0].trim()
              : req.socket.remoteAddress ?? 'local';

          const request = new Request('http://localhost/api/analyze', {
            method: req.method ?? 'POST',
            headers: {
              'Content-Type': req.headers['content-type'] ?? 'application/json',
              'x-forwarded-for': clientIp,
            },
            body: req.method === 'POST' ? body : undefined,
          });

          void server
            .ssrLoadModule('/api/analyze.ts')
            .then(async (mod) => {
              const handleAnalyzeRequest = mod.handleAnalyzeRequest as (
                req: Request,
                env: { GROQ_API_KEY?: string; GEMINI_API_KEY?: string },
              ) => Promise<Response>;
              const proxyRes = await handleAnalyzeRequest(request, {
                GROQ_API_KEY: env.GROQ_API_KEY,
                GEMINI_API_KEY: env.GEMINI_API_KEY,
              });
              res.statusCode = proxyRes.status;
              proxyRes.headers.forEach((value, key) => {
                res.setHeader(key, value);
              });
              res.end(await proxyRes.text());
            })
            .catch(() => {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Local proxy failure' }));
            });
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localAnalyzeProxyPlugin(env)],
  };
});
