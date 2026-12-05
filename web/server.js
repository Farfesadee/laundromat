const { createServer } = require('node:http');
const next = require('next');

const app = next({ dev: false });
const handle = app.getRequestHandler();
const port = Number.parseInt(process.env.PORT || '3000', 10);

app.prepare()
  .then(() => {
    createServer((request, response) => handle(request, response))
      .listen(port, '0.0.0.0', () => {
        console.log(`Next.js server listening on port ${port}`);
      });
  })
  .catch((error) => {
    console.error('Failed to start Next.js:', error);
    process.exit(1);
  });
